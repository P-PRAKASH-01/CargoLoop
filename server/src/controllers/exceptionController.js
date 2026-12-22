import mongoose from "mongoose";
import Shipment from "../models/Shipment.js";
import ShipmentException from "../models/ShipmentException.js";
import User from "../models/User.js";
import { recordAudit } from "../utils/audit.js";
import { httpError } from "../utils/httpError.js";
import {
  assertExceptionTransition,
  parseAssignmentInput,
  parseExceptionCreateInput,
  parseInvestigationNoteInput,
  parseResolutionInput
} from "../validation/exceptions.js";

const validCategories = new Set(["delay", "damage", "failed_delivery", "incorrect_address", "customs_hold"]);
const validPriorities = new Set(["low", "medium", "high", "critical"]);
const validStatuses = new Set(["open", "investigating", "resolved", "closed"]);

function parseId(id, label) {
  if (!mongoose.isValidObjectId(id)) {
    throw httpError(400, "INVALID_ID", `${label} ID is invalid`);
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

function recordActivity(exception, actor, action, details) {
  exception.activityLog.push({ actor: actor._id, action, details, occurredAt: new Date() });
}

async function findException(id, user, { write = false } = {}) {
  parseId(id, "Exception");
  const exception = await ShipmentException.findById(id)
    .populate("shipment", "trackingNumber origin destination status")
    .populate("assignedTo", "name email role")
    .populate("reportedBy", "name email role")
    .populate("assignedBy", "name email")
    .populate("investigationNotes.author", "name email")
    .populate("assignmentHistory.assignedTo", "name email role")
    .populate("assignmentHistory.assignedBy", "name email")
    .populate("statusHistory.actor", "name email")
    .populate("activityLog.actor", "name email");
  if (!exception) {
    throw httpError(404, "EXCEPTION_NOT_FOUND", "Exception not found");
  }

  const isAdmin = user.role === "admin";
  const isAssigned = exception.assignedTo?._id.toString() === user.id;
  const isReporter = exception.reportedBy?._id.toString() === user.id;
  if (!isAdmin && !(write ? isAssigned : isAssigned || isReporter)) {
    throw httpError(404, "EXCEPTION_NOT_FOUND", "Exception not found");
  }
  return exception;
}

async function validateAgent(userId) {
  const user = await User.findById(parseId(userId, "Agent")).select("_id role");
  if (!user || user.role !== "agent") {
    throw httpError(400, "INVALID_ASSIGNEE", "Assignment must reference an existing operations agent");
  }
  return user;
}

export async function listExceptions(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = {};

  const filters = [
    ["category", validCategories],
    ["priority", validPriorities],
    ["status", validStatuses]
  ];
  for (const [field, values] of filters) {
    if (req.query[field] === undefined) {
      continue;
    }
    if (typeof req.query[field] !== "string" || !values.has(req.query[field])) {
      throw httpError(400, "INVALID_FILTER", `Invalid ${field} filter`);
    }
    filter[field] = req.query[field];
  }

  if (req.query.assignedTo !== undefined) {
    filter.assignedTo = parseId(req.query.assignedTo, "Agent");
  }
  if (req.user.role !== "admin") {
    filter.$or = [{ assignedTo: req.user._id }, { reportedBy: req.user._id }];
  }

  const [exceptions, total] = await Promise.all([
    ShipmentException.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("shipment", "trackingNumber origin destination status")
      .populate("assignedTo", "name email")
      .populate("reportedBy", "name email"),
    ShipmentException.countDocuments(filter)
  ]);
  res.json({
    success: true,
    data: { exceptions, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}

export async function getException(req, res) {
  const exception = await findException(req.params.id, req.user);
  res.json({ success: true, data: { exception } });
}

export async function createException(req, res) {
  const input = parseExceptionCreateInput(req.body);
  const shipment = await Shipment.findById(input.shipmentId).select("_id trackingNumber");
  if (!shipment) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "Shipment not found");
  }

  let assignedTo = null;
  let assignedBy = null;
  if (req.user.role === "agent") {
    if (input.assignedTo && input.assignedTo !== req.user.id) {
      throw httpError(403, "FORBIDDEN", "Operations agents cannot assign exceptions to another user");
    }
    assignedTo = req.user._id;
    assignedBy = req.user._id;
  } else if (input.assignedTo) {
    const agent = await validateAgent(input.assignedTo);
    assignedTo = agent._id;
    assignedBy = req.user._id;
  }

  const exception = new ShipmentException({
    shipment: shipment._id,
    category: input.category,
    priority: input.priority,
    description: input.description,
    assignedTo,
    assignedBy,
    reportedBy: req.user._id
  });
  if (assignedTo) {
    exception.assignmentHistory.push({ assignedTo, assignedBy });
  }
  recordActivity(exception, req.user, "exception.created", `${input.category} (${input.priority})`);
  await exception.save();
  await recordAudit(req, {
    action: "exception.created",
    entityType: "exception",
    entityId: exception._id,
    summary: `Reported ${input.category} (${input.priority}) on ${shipment.trackingNumber}`
  });
  await exception.populate([
    { path: "shipment", select: "trackingNumber origin destination status" },
    { path: "assignedTo", select: "name email role" },
    { path: "reportedBy", select: "name email role" }
  ]);
  res.status(201).json({ success: true, data: { exception } });
}

export async function assignException(req, res) {
  const exception = await findException(req.params.id, req.user, { write: true });
  const { assignedTo } = parseAssignmentInput(req.body);
  const agent = await validateAgent(assignedTo);
  exception.assignedTo = agent._id;
  exception.assignedBy = req.user._id;
  exception.assignmentHistory.push({ assignedTo: agent._id, assignedBy: req.user._id });
  recordActivity(exception, req.user, "exception.assigned", `Assigned to ${agent._id}`);
  await exception.save();
  await recordAudit(req, {
    action: "exception.assigned",
    entityType: "exception",
    entityId: exception._id,
    summary: `Assigned exception to agent ${agent._id}`
  });
  await exception.populate([
    { path: "shipment", select: "trackingNumber origin destination status" },
    { path: "assignedTo", select: "name email role" },
    { path: "reportedBy", select: "name email role" },
    { path: "assignmentHistory.assignedTo", select: "name email role" },
    { path: "assignmentHistory.assignedBy", select: "name email" }
  ]);
  res.json({ success: true, data: { exception } });
}

export async function addInvestigationNote(req, res) {
  const exception = await findException(req.params.id, req.user, { write: true });
  if (exception.status === "closed" || exception.status === "resolved") {
    throw httpError(409, "INVALID_EXCEPTION_STATUS", "Reopen the exception before adding investigation notes");
  }
  const { note } = parseInvestigationNoteInput(req.body);
  exception.investigationNotes.push({ note, author: req.user._id, occurredAt: new Date() });
  recordActivity(exception, req.user, "exception.note_added");
  await exception.save();
  await recordAudit(req, {
    action: "exception.note_added",
    entityType: "exception",
    entityId: exception._id,
    summary: "Added investigation note to exception"
  });
  await exception.populate([
    { path: "investigationNotes.author", select: "name email" },
    { path: "statusHistory.actor", select: "name email" }
  ]);
  res.status(201).json({ success: true, data: { exception } });
}

export async function updateExceptionStatus(req, res) {
  const exception = await findException(req.params.id, req.user, { write: true });
  const input = parseResolutionInput(req.body);
  assertExceptionTransition(exception.status, input.status);

  const previousStatus = exception.status;
  exception.status = input.status;
  exception.statusHistory.push({
    fromStatus: previousStatus,
    toStatus: input.status,
    note: input.note,
    correctiveAction: input.correctiveAction,
    actor: req.user._id,
    occurredAt: new Date()
  });
  if (input.status === "resolved") {
    exception.resolvedAt = new Date();
  } else if (input.status === "open") {
    exception.resolvedAt = null;
  } else if (input.status === "closed") {
    exception.closedAt = new Date();
  }
  recordActivity(exception, req.user, `exception.${input.status}`, input.note);
  await exception.save();
  await recordAudit(req, {
    action: `exception.${input.status}`,
    entityType: "exception",
    entityId: exception._id,
    summary: `Exception transitioned from ${previousStatus} to ${input.status}`
  });
  await exception.populate([
    { path: "statusHistory.actor", select: "name email" },
    { path: "assignedTo", select: "name email role" },
    { path: "shipment", select: "trackingNumber origin destination status" }
  ]);
  res.json({ success: true, data: { exception } });
}
