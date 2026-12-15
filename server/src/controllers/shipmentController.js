import mongoose from "mongoose";
import Shipment from "../models/Shipment.js";
import { httpError } from "../utils/httpError.js";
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
  const shipment = new Shipment({ ...input, createdBy: req.user._id });
  shipment.milestones.push({
    status: "created",
    description: "Shipment registered",
    occurredAt: new Date(),
    recordedBy: req.user._id
  });
  recordActivity(shipment, req.user, "shipment.created");
  await shipment.save();
  res.status(201).json({ success: true, data: { shipment } });
}

export async function updateShipment(req, res) {
  const shipment = await findShipment(req.params.id);
  const input = parseShipmentUpdateInput(req.body);
  Object.assign(shipment, input);
  recordActivity(shipment, req.user, "shipment.updated", Object.keys(input).join(", "));
  await shipment.save();
  res.json({ success: true, data: { shipment } });
}

export async function addMilestone(req, res) {
  const shipment = await findShipment(req.params.id);
  const input = parseMilestoneInput(req.body);
  assertShipmentTransition(shipment.status, input.status);

  shipment.status = input.status;
  shipment.milestones.push({ ...input, recordedBy: req.user._id });
  recordActivity(shipment, req.user, "shipment.milestone_recorded", `${input.status}: ${input.description}`);
  await shipment.save();
  res.status(201).json({ success: true, data: { shipment } });
}
