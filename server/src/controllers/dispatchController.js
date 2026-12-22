import Dispatch from "../models/Dispatch.js";
import Driver from "../models/Driver.js";
import Shipment from "../models/Shipment.js";
import Vehicle from "../models/Vehicle.js";
import { recordAudit } from "../utils/audit.js";
import { httpError } from "../utils/httpError.js";
import { escapeRegex, parseId, parsePagination } from "../utils/validation.js";
import {
  assertDispatchTransition,
  dispatchStatuses,
  parseDispatchCreateInput,
  parseDispatchUpdateInput
} from "../validation/dispatches.js";

const terminalShipmentStatuses = new Set(["delivered", "cancelled"]);

async function validateDispatchResources({ vehicleId, driverId, shipmentIds, excludeDispatchId = null }) {
  const [vehicle, driver, shipments] = await Promise.all([
    Vehicle.findById(vehicleId),
    Driver.findById(driverId),
    Shipment.find({ _id: { $in: shipmentIds } })
  ]);

  if (!vehicle) throw httpError(404, "VEHICLE_NOT_FOUND", "Vehicle not found");
  if (!driver) throw httpError(404, "DRIVER_NOT_FOUND", "Driver not found");
  if (vehicle.status !== "available") {
    throw httpError(409, "VEHICLE_UNAVAILABLE", `Vehicle ${vehicle.unitCode} is ${vehicle.status}`);
  }
  if (driver.status !== "available") {
    throw httpError(409, "DRIVER_UNAVAILABLE", `Driver ${driver.fullName} is ${driver.status}`);
  }
  if (shipments.length !== shipmentIds.length) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "One or more selected shipments were not found");
  }

  for (const shipment of shipments) {
    if (terminalShipmentStatuses.has(shipment.status)) {
      throw httpError(409, "SHIPMENT_TERMINAL", `Shipment ${shipment.trackingNumber} is already ${shipment.status}`);
    }
    if (shipment.dispatch && shipment.dispatch.toString() !== String(excludeDispatchId || "")) {
      throw httpError(409, "SHIPMENT_ALREADY_DISPATCHED", `Shipment ${shipment.trackingNumber} is already assigned to a dispatch`);
    }
  }

  return { vehicle, driver, shipments };
}

export async function listDispatches(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = {};

  if (req.query.status !== undefined) {
    if (typeof req.query.status !== "string" || !dispatchStatuses.has(req.query.status)) {
      throw httpError(400, "INVALID_FILTER", "Invalid dispatch status filter");
    }
    filter.status = req.query.status;
  }
  if (req.query.driverId !== undefined) {
    filter.driver = parseId(req.query.driverId, "Driver");
  }
  if (req.query.vehicleId !== undefined) {
    filter.vehicle = parseId(req.query.vehicleId, "Vehicle");
  }
  if (req.query.q !== undefined && typeof req.query.q === "string" && req.query.q.trim()) {
    const regex = new RegExp(escapeRegex(req.query.q.trim()), "i");
    filter.$or = [{ dispatchCode: regex }, { routeLabel: regex }];
  }

  const [dispatches, total] = await Promise.all([
    Dispatch.find(filter)
      .sort({ plannedDeparture: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("vehicle", "unitCode licensePlate type status")
      .populate("driver", "employeeCode fullName phone status")
      .populate("shipments", "trackingNumber status origin destination")
      .lean(),
    Dispatch.countDocuments(filter)
  ]);

  res.json({
    success: true,
    data: { dispatches, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}

export async function getDispatch(req, res) {
  const id = parseId(req.params.id, "Dispatch");
  const dispatch = await Dispatch.findById(id)
    .populate("vehicle", "unitCode licensePlate type capacityKg status homeHub")
    .populate("driver", "employeeCode fullName phone licenseNumber status")
    .populate("shipments", "trackingNumber status origin destination expectedDelivery weightKg")
    .populate("createdBy", "name email")
    .lean();
  if (!dispatch) {
    throw httpError(404, "DISPATCH_NOT_FOUND", "Dispatch not found");
  }
  res.json({ success: true, data: { dispatch } });
}

export async function createDispatch(req, res) {
  const input = parseDispatchCreateInput(req.body);
  await validateDispatchResources({
    vehicleId: input.vehicle,
    driverId: input.driver,
    shipmentIds: input.shipments
  });

  const dispatch = await Dispatch.create({
    ...input,
    status: "assigned",
    createdBy: req.user._id
  });

  await Shipment.updateMany(
    { _id: { $in: input.shipments } },
    { $set: { dispatch: dispatch._id } }
  );

  await dispatch.populate([
    { path: "vehicle", select: "unitCode licensePlate type status" },
    { path: "driver", select: "employeeCode fullName phone status" },
    { path: "shipments", select: "trackingNumber status origin destination" }
  ]);

  await recordAudit(req, {
    action: "dispatch.created",
    entityType: "dispatch",
    entityId: dispatch._id,
    summary: `Created dispatch ${dispatch.dispatchCode} (${dispatch.routeLabel}) with ${input.shipments.length} shipment(s)`
  });

  res.status(201).json({ success: true, data: { dispatch } });
}

export async function updateDispatch(req, res) {
  const id = parseId(req.params.id, "Dispatch");
  const dispatch = await Dispatch.findById(id);
  if (!dispatch) {
    throw httpError(404, "DISPATCH_NOT_FOUND", "Dispatch not found");
  }
  if (dispatch.status === "completed" || dispatch.status === "cancelled") {
    throw httpError(409, "DISPATCH_LOCKED", `Cannot edit a ${dispatch.status} dispatch`);
  }

  const input = parseDispatchUpdateInput(req.body);
  if (dispatch.status === "in_progress" && (input.vehicle || input.driver || input.shipments)) {
    throw httpError(
      409,
      "DISPATCH_IN_PROGRESS",
      "Cannot reassign vehicle, driver, or shipments while dispatch is in progress"
    );
  }
  const nextVehicle = input.vehicle || dispatch.vehicle.toString();
  const nextDriver = input.driver || dispatch.driver.toString();
  const nextShipments = input.shipments || dispatch.shipments.map((s) => s.toString());

  if (dispatch.status === "planned" || dispatch.status === "assigned") {
    await validateDispatchResources({
      vehicleId: nextVehicle,
      driverId: nextDriver,
      shipmentIds: nextShipments,
      excludeDispatchId: dispatch._id
    });
  }

  if (input.shipments) {
    const previousIds = dispatch.shipments.map((s) => s.toString());
    const removed = previousIds.filter((s) => !nextShipments.includes(s));
    if (removed.length) {
      await Shipment.updateMany({ _id: { $in: removed }, dispatch: dispatch._id }, { $set: { dispatch: null } });
    }
    await Shipment.updateMany({ _id: { $in: nextShipments } }, { $set: { dispatch: dispatch._id } });
  }

  Object.assign(dispatch, input);
  await dispatch.save();
  await dispatch.populate([
    { path: "vehicle", select: "unitCode licensePlate type status" },
    { path: "driver", select: "employeeCode fullName phone status" },
    { path: "shipments", select: "trackingNumber status origin destination" }
  ]);

  await recordAudit(req, {
    action: "dispatch.updated",
    entityType: "dispatch",
    entityId: dispatch._id,
    summary: `Updated dispatch ${dispatch.dispatchCode}`
  });
  res.json({ success: true, data: { dispatch } });
}

export async function updateDispatchStatus(req, res) {
  const id = parseId(req.params.id, "Dispatch");
  const nextStatus = typeof req.body?.status === "string" ? req.body.status : "";
  const dispatch = await Dispatch.findById(id);
  if (!dispatch) {
    throw httpError(404, "DISPATCH_NOT_FOUND", "Dispatch not found");
  }

  assertDispatchTransition(dispatch.status, nextStatus);

  if (nextStatus === "in_progress") {
    const [vehicle, driver] = await Promise.all([
      Vehicle.findById(dispatch.vehicle),
      Driver.findById(dispatch.driver)
    ]);
    if (!vehicle || vehicle.status !== "available") {
      throw httpError(409, "VEHICLE_UNAVAILABLE", "Assigned vehicle is no longer available");
    }
    if (!driver || driver.status !== "available") {
      throw httpError(409, "DRIVER_UNAVAILABLE", "Assigned driver is no longer available");
    }
    vehicle.status = "on_route";
    driver.status = "on_duty";
    await Promise.all([vehicle.save(), driver.save()]);
    dispatch.actualDeparture = new Date();
  } else if (nextStatus === "completed" || nextStatus === "cancelled") {
    await Promise.all([
      Vehicle.updateOne({ _id: dispatch.vehicle, status: "on_route" }, { $set: { status: "available" } }),
      Driver.updateOne({ _id: dispatch.driver, status: "on_duty" }, { $set: { status: "available" } })
    ]);
    if (nextStatus === "completed") {
      dispatch.completedAt = new Date();
    } else {
      await Shipment.updateMany({ dispatch: dispatch._id }, { $set: { dispatch: null } });
    }
  }

  dispatch.status = nextStatus;
  await dispatch.save();
  await dispatch.populate([
    { path: "vehicle", select: "unitCode licensePlate type status" },
    { path: "driver", select: "employeeCode fullName phone status" },
    { path: "shipments", select: "trackingNumber status origin destination" }
  ]);

  await recordAudit(req, {
    action: `dispatch.${nextStatus}`,
    entityType: "dispatch",
    entityId: dispatch._id,
    summary: `Dispatch ${dispatch.dispatchCode} transitioned to ${nextStatus}`
  });
  res.json({ success: true, data: { dispatch } });
}
