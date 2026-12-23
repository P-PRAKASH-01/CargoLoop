import mongoose from "mongoose";
import Customer from "../models/Customer.js";
import Order from "../models/Order.js";
import Shipment from "../models/Shipment.js";
import { recordAudit } from "../utils/audit.js";
import { resolveHubLocation } from "../utils/hubCoordinates.js";
import { httpError } from "../utils/httpError.js";
import { issueShipmentOtp } from "../utils/otp.js";
import {
  assertShipmentTransition,
  parseMilestoneInput,
  parseShipmentCreateInput,
  parseShipmentUpdateInput
} from "../validation/shipments.js";

const validShipmentStatuses = new Set([
  "created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delayed",
  "delivered",
  "cancelled"
]);

function parseId(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, "INVALID_ID", "Shipment ID is invalid");
  }
  return id;
}

function parsePagination(query) {
  if (
    (query.page !== undefined && typeof query.page !== "string")
    || (query.limit !== undefined && typeof query.limit !== "string")
  ) {
    throw httpError(400, "INVALID_PAGINATION", "Page and limit must be single integer values");
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw httpError(400, "INVALID_PAGINATION", "Page must be positive and limit must be between 1 and 100");
  }
  if ((page - 1) * limit > 10000) {
    throw httpError(400, "INVALID_PAGINATION", "Requested offset is too large; use a smaller page or limit");
  }
  return { page, limit };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildShipmentFilter(query) {
  const filter = {};

  if (query.status !== undefined) {
    if (typeof query.status !== "string") {
      throw httpError(400, "INVALID_FILTER", "Status filter must be a comma-separated string");
    }
    const statuses = query.status.split(",").map((status) => status.trim());
    if (!statuses.length || statuses.some((status) => !validShipmentStatuses.has(status))) {
      throw httpError(400, "INVALID_FILTER", "One or more shipment statuses are invalid");
    }
    filter.status = { $in: statuses };
  }

  if (query.q !== undefined) {
    if (typeof query.q !== "string") {
      throw httpError(400, "INVALID_FILTER", "Search query must be a string");
    }
    const search = query.q.trim();
    if (search.length > 100) {
      throw httpError(400, "INVALID_FILTER", "Search query must be no more than 100 characters");
    }
    if (search) {
      if (/^CL-/i.test(search)) {
        filter.trackingNumber = new RegExp(`^${escapeRegex(search.toUpperCase())}`);
      } else {
        const terms = search.replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
        if (terms) {
          filter.$text = { $search: terms };
        } else {
          filter._id = { $exists: false };
        }
      }
    }
  }

  return filter;
}

function recordActivity(shipment, actor, action, details) {
  shipment.activityLog.push({ actor: actor._id, action, details, occurredAt: new Date() });
}

async function findShipment(id) {
  const shipment = await Shipment.findById(parseId(id))
    .populate("createdBy", "name email")
    .populate("customer", "customerCode companyName slaTier")
    .populate("order", "orderNumber status priority")
    .populate({
      path: "dispatch",
      select: "dispatchCode status routeLabel vehicle",
      populate: {
        path: "vehicle",
        select: "unitCode licensePlate type status gpsDeviceId lastLocation lastSpeedKmh lastHeading ignition lastTelemetryAt"
      }
    })
    .populate("milestones.recordedBy", "name email")
    .populate("activityLog.actor", "name email");
  if (!shipment) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "Shipment not found");
  }
  return shipment;
}

export async function listShipments(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = buildShipmentFilter(req.query);

  const [shipments, total] = await Promise.all([
    Shipment.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Shipment.countDocuments(filter)
  ]);
  res.json({
    success: true,
    data: { shipments, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}

export async function getShipment(req, res) {
  const shipment = await findShipment(req.params.id);
  res.json({ success: true, data: { shipment } });
}

export async function createShipment(req, res) {
  const input = parseShipmentCreateInput(req.body);
  if (input.customer) {
    const exists = await Customer.exists({ _id: input.customer });
    if (!exists) throw httpError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }
  if (input.order) {
    const exists = await Order.exists({ _id: input.order });
    if (!exists) throw httpError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  if (!input.pickupLocation) {
    const resolvedOrigin = resolveHubLocation(input.origin);
    if (resolvedOrigin.exact) {
      input.pickupLocation = {
        type: "Point",
        coordinates: [resolvedOrigin.lng, resolvedOrigin.lat]
      };
    }
  }
  if (!input.destinationGeofence) {
    const resolved = resolveHubLocation(input.destination);
    if (resolved.exact) {
      input.destinationGeofence = {
        center: { type: "Point", coordinates: [resolved.lng, resolved.lat] },
        radiusMeters: 500,
        enteredAt: null
      };
    }
  }
  const shipment = new Shipment({ ...input, createdBy: req.user._id });
  shipment.milestones.push({
    status: "created",
    description: "Shipment registered",
    occurredAt: new Date(),
    recordedBy: req.user._id
  });
  recordActivity(shipment, req.user, "shipment.created");
  await shipment.save();
  await recordAudit(req, {
    action: "shipment.created",
    entityType: "shipment",
    entityId: shipment._id,
    summary: `Registered shipment ${shipment.trackingNumber}`
  });
  res.status(201).json({ success: true, data: { shipment } });
}

export async function updateShipment(req, res) {
  const shipment = await findShipment(req.params.id);
  const input = parseShipmentUpdateInput(req.body);
  if (input.customer) {
    const exists = await Customer.exists({ _id: input.customer });
    if (!exists) throw httpError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }
  if (input.order) {
    const exists = await Order.exists({ _id: input.order });
    if (!exists) throw httpError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  Object.assign(shipment, input);
  recordActivity(shipment, req.user, "shipment.updated", Object.keys(input).join(", "));
  await shipment.save();
  await recordAudit(req, {
    action: "shipment.updated",
    entityType: "shipment",
    entityId: shipment._id,
    summary: `Updated shipment ${shipment.trackingNumber}`
  });
  res.json({ success: true, data: { shipment } });
}

export async function addMilestone(req, res) {
  const shipment = await findShipment(req.params.id);
  const input = parseMilestoneInput(req.body);
  assertShipmentTransition(shipment.status, input.status);

  shipment.status = input.status;
  if (input.status === "out_for_delivery" && !shipment.deliveryOtp?.sentAt) {
    await issueShipmentOtp(shipment);
  }
  if (input.status === "delivered" && !shipment.deliveredAt) {
    shipment.deliveredAt = input.occurredAt || new Date();
  }
  shipment.milestones.push({ ...input, recordedBy: req.user._id });
  recordActivity(shipment, req.user, "shipment.milestone_recorded", `${input.status}: ${input.description}`);
  await shipment.save();
  await recordAudit(req, {
    action: "shipment.milestone_recorded",
    entityType: "shipment",
    entityId: shipment._id,
    summary: `Shipment ${shipment.trackingNumber} -> ${input.status}`
  });
  res.status(201).json({ success: true, data: { shipment } });
}
