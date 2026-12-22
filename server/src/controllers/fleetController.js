import Dispatch from "../models/Dispatch.js";
import Driver from "../models/Driver.js";
import Shipment from "../models/Shipment.js";
import Vehicle from "../models/Vehicle.js";
import { recordAudit } from "../utils/audit.js";
import { estimateMilestoneProgress, resolveHubLocation } from "../utils/hubCoordinates.js";
import { httpError } from "../utils/httpError.js";
import { escapeRegex, parseId, parsePagination } from "../utils/validation.js";
import {
  driverStatuses,
  parseDriverInput,
  parseVehicleInput,
  vehicleStatuses,
  vehicleTypes
} from "../validation/fleet.js";

export async function listVehicles(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = {};

  if (req.query.status !== undefined) {
    if (typeof req.query.status !== "string" || !vehicleStatuses.has(req.query.status)) {
      throw httpError(400, "INVALID_FILTER", "Invalid vehicle status filter");
    }
    filter.status = req.query.status;
  }
  if (req.query.type !== undefined) {
    if (typeof req.query.type !== "string" || !vehicleTypes.has(req.query.type)) {
      throw httpError(400, "INVALID_FILTER", "Invalid vehicle type filter");
    }
    filter.type = req.query.type;
  }
  if (req.query.q !== undefined && typeof req.query.q === "string" && req.query.q.trim()) {
    const regex = new RegExp(escapeRegex(req.query.q.trim()), "i");
    filter.$or = [{ unitCode: regex }, { licensePlate: regex }, { homeHub: regex }];
  }

  const [vehicles, total] = await Promise.all([
    Vehicle.find(filter).sort({ unitCode: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Vehicle.countDocuments(filter)
  ]);

  res.json({
    success: true,
    data: { vehicles, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}

export async function createVehicle(req, res) {
  const input = parseVehicleInput(req.body);
  const vehicle = await Vehicle.create(input);
  await recordAudit(req, {
    action: "vehicle.created",
    entityType: "vehicle",
    entityId: vehicle._id,
    summary: `Registered vehicle ${vehicle.unitCode} (${vehicle.type})`
  });
  res.status(201).json({ success: true, data: { vehicle } });
}

export async function updateVehicle(req, res) {
  const id = parseId(req.params.id, "Vehicle");
  const vehicle = await Vehicle.findById(id);
  if (!vehicle) {
    throw httpError(404, "VEHICLE_NOT_FOUND", "Vehicle not found");
  }
  const input = parseVehicleInput(req.body, { partial: true });
  Object.assign(vehicle, input);
  await vehicle.save();
  await recordAudit(req, {
    action: "vehicle.updated",
    entityType: "vehicle",
    entityId: vehicle._id,
    summary: `Updated vehicle ${vehicle.unitCode} (${Object.keys(input).join(", ")})`
  });
  res.json({ success: true, data: { vehicle } });
}

export async function listDrivers(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = {};

  if (req.query.status !== undefined) {
    if (typeof req.query.status !== "string" || !driverStatuses.has(req.query.status)) {
      throw httpError(400, "INVALID_FILTER", "Invalid driver status filter");
    }
    filter.status = req.query.status;
  }
  if (req.query.q !== undefined && typeof req.query.q === "string" && req.query.q.trim()) {
    const regex = new RegExp(escapeRegex(req.query.q.trim()), "i");
    filter.$or = [{ employeeCode: regex }, { fullName: regex }, { licenseNumber: regex }];
  }

  const [drivers, total] = await Promise.all([
    Driver.find(filter)
      .sort({ employeeCode: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("assignedVehicle", "unitCode licensePlate type status")
      .lean(),
    Driver.countDocuments(filter)
  ]);

  res.json({
    success: true,
    data: { drivers, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}

export async function createDriver(req, res) {
  const input = parseDriverInput(req.body);
  if (input.assignedVehicle) {
    const vehicleExists = await Vehicle.exists({ _id: input.assignedVehicle });
    if (!vehicleExists) {
      throw httpError(404, "VEHICLE_NOT_FOUND", "Assigned vehicle not found");
    }
  }
  const driver = await Driver.create(input);
  await driver.populate("assignedVehicle", "unitCode licensePlate type status");
  await recordAudit(req, {
    action: "driver.created",
    entityType: "driver",
    entityId: driver._id,
    summary: `Registered driver ${driver.fullName} (${driver.employeeCode})`
  });
  res.status(201).json({ success: true, data: { driver } });
}

export async function updateDriver(req, res) {
  const id = parseId(req.params.id, "Driver");
  const driver = await Driver.findById(id);
  if (!driver) {
    throw httpError(404, "DRIVER_NOT_FOUND", "Driver not found");
  }
  const input = parseDriverInput(req.body, { partial: true });
  if (input.assignedVehicle) {
    const vehicleExists = await Vehicle.exists({ _id: input.assignedVehicle });
    if (!vehicleExists) {
      throw httpError(404, "VEHICLE_NOT_FOUND", "Assigned vehicle not found");
    }
  }
  Object.assign(driver, input);
  await driver.save();
  await driver.populate("assignedVehicle", "unitCode licensePlate type status");
  await recordAudit(req, {
    action: "driver.updated",
    entityType: "driver",
    entityId: driver._id,
    summary: `Updated driver ${driver.fullName} (${Object.keys(input).join(", ")})`
  });
  res.json({ success: true, data: { driver } });
}

export async function getFleetMap(req, res) {
  const now = new Date();
  const [dispatches, standaloneShipments] = await Promise.all([
    Dispatch.find({ status: { $in: ["planned", "assigned", "in_progress", "completed"] } })
      .sort({ plannedDeparture: -1 })
      .limit(40)
      .populate("vehicle", "unitCode licensePlate type status homeHub")
      .populate("driver", "employeeCode fullName phone status")
      .populate("shipments", "trackingNumber origin destination status expectedDelivery serviceLevel milestones")
      .lean(),
    Shipment.find({
      dispatch: null,
      status: { $in: ["picked_up", "in_transit", "out_for_delivery", "delayed"] }
    })
      .sort({ expectedDelivery: 1, createdAt: -1 })
      .limit(20)
      .select("trackingNumber origin destination status expectedDelivery serviceLevel milestones")
      .lean()
  ]);

  const trucks = dispatches.map((dispatch) => {
    const primaryShipment = dispatch.shipments?.[0] || null;
    const originName = primaryShipment?.origin || dispatch.vehicle?.homeHub || "Origin Hub";
    const destinationName = primaryShipment?.destination || dispatch.routeLabel || "Destination Hub";
    const originPoint = resolveHubLocation(originName);
    const destinationPoint = resolveHubLocation(destinationName);

    const hasDelayedShipment = (dispatch.shipments || []).some(
      (s) => s.status === "delayed" || (s.expectedDelivery && new Date(s.expectedDelivery) < now && s.status !== "delivered")
    );
    const progress = dispatch.status === "completed"
      ? 1
      : dispatch.status === "planned" || dispatch.status === "assigned"
        ? 0.05
        : primaryShipment
          ? estimateMilestoneProgress(primaryShipment.status)
          : 0.5;

    const latestMilestone = primaryShipment?.milestones?.length
      ? primaryShipment.milestones[primaryShipment.milestones.length - 1]
      : null;

    return {
      id: dispatch._id,
      kind: "dispatch",
      code: dispatch.dispatchCode,
      routeLabel: dispatch.routeLabel,
      status: dispatch.status,
      isLate: hasDelayedShipment,
      progress,
      vehicle: dispatch.vehicle
        ? {
          unitCode: dispatch.vehicle.unitCode,
          type: dispatch.vehicle.type,
          licensePlate: dispatch.vehicle.licensePlate,
          status: dispatch.vehicle.status
        }
        : null,
      driver: dispatch.driver
        ? { fullName: dispatch.driver.fullName, phone: dispatch.driver.phone }
        : null,
      origin: originPoint,
      destination: destinationPoint,
      lastCheckpoint: latestMilestone?.location || originPoint.name,
      shipments: (dispatch.shipments || []).map((s) => ({
        id: s._id,
        trackingNumber: s.trackingNumber,
        status: s.status,
        origin: s.origin,
        destination: s.destination,
        expectedDelivery: s.expectedDelivery
      }))
    };
  });

  const activeTransitShipments = standaloneShipments.map((s) => {
    const originPoint = resolveHubLocation(s.origin);
    const destinationPoint = resolveHubLocation(s.destination);
    const isLate = s.status === "delayed" || (s.expectedDelivery && new Date(s.expectedDelivery) < now);
    const latestMilestone = s.milestones?.length ? s.milestones[s.milestones.length - 1] : null;
    return {
      id: s._id,
      kind: "shipment",
      code: s.trackingNumber,
      routeLabel: `${s.origin} → ${s.destination}`,
      status: s.status,
      isLate,
      progress: estimateMilestoneProgress(s.status),
      vehicle: null,
      driver: null,
      origin: originPoint,
      destination: destinationPoint,
      lastCheckpoint: latestMilestone?.location || originPoint.name,
      shipments: [{
        id: s._id,
        trackingNumber: s.trackingNumber,
        status: s.status,
        origin: s.origin,
        destination: s.destination,
        expectedDelivery: s.expectedDelivery
      }]
    };
  });

  res.json({
    success: true,
    data: {
      positionSource: "milestone_corridor_estimate",
      routes: [...trucks, ...activeTransitShipments]
    }
  });
}
