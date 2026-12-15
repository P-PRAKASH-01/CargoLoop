import mongoose from "mongoose";
import { httpError } from "../utils/httpError.js";

export const exceptionCategories = new Set([
  "delay",
  "damage",
  "failed_delivery",
  "incorrect_address",
  "customs_hold"
]);

export const exceptionPriorities = new Set(["low", "medium", "high", "critical"]);
const exceptionStatuses = new Set(["open", "investigating", "resolved", "closed"]);
const allowedTransitions = {
  open: new Set(["investigating"]),
  investigating: new Set(["resolved"]),
  resolved: new Set(["open", "closed"]),
  closed: new Set()
};

function requireObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw httpError(400, "INVALID_INPUT", "Request body must be an object");
  }
}

function validateId(value, field) {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) {
    throw httpError(400, "INVALID_INPUT", `${field} must be a valid ID`);
  }
  return value;
}

export function parseExceptionCreateInput(body) {
  requireObject(body);
  const allowedFields = new Set(["shipmentId", "category", "priority", "description", "assignedTo"]);
  const unknownField = Object.keys(body).find((field) => !allowedFields.has(field));
  if (unknownField) {
    throw httpError(400, "INVALID_INPUT", `Unsupported field: ${unknownField}`);
  }

  const shipmentId = validateId(body.shipmentId, "shipmentId");
  if (!exceptionCategories.has(body.category)) {
    throw httpError(400, "INVALID_INPUT", "A valid exception category is required");
  }
  if (!exceptionPriorities.has(body.priority)) {
    throw httpError(400, "INVALID_INPUT", "A valid exception priority is required");
  }

  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (!description || description.length > 2000) {
    throw httpError(400, "INVALID_INPUT", "Description must be between 1 and 2000 characters");
  }

  const assignedTo = body.assignedTo === undefined ? undefined : validateId(body.assignedTo, "assignedTo");
  return { shipmentId, category: body.category, priority: body.priority, description, assignedTo };
}

export function parseAssignmentInput(body) {
  requireObject(body);
  const unknownField = Object.keys(body).find((field) => field !== "assignedTo");
  if (unknownField) {
    throw httpError(400, "INVALID_INPUT", `Unsupported field: ${unknownField}`);
  }
  return { assignedTo: validateId(body.assignedTo, "assignedTo") };
}

export function parseInvestigationNoteInput(body) {
  requireObject(body);
  const unknownField = Object.keys(body).find((field) => field !== "note");
  if (unknownField) {
    throw httpError(400, "INVALID_INPUT", `Unsupported field: ${unknownField}`);
  }
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!note || note.length > 2000) {
    throw httpError(400, "INVALID_INPUT", "Investigation note must be between 1 and 2000 characters");
  }
  return { note };
}

export function parseResolutionInput(body) {
  requireObject(body);
  const allowedFields = new Set(["status", "note", "correctiveAction"]);
  const unknownField = Object.keys(body).find((field) => !allowedFields.has(field));
  if (unknownField) {
    throw httpError(400, "INVALID_INPUT", `Unsupported field: ${unknownField}`);
  }

  const status = typeof body.status === "string" ? body.status : "";
  if (!exceptionStatuses.has(status)) {
    throw httpError(400, "INVALID_INPUT", "A valid exception status is required");
  }
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!note || note.length > 2000) {
    throw httpError(400, "INVALID_INPUT", "Resolution note must be between 1 and 2000 characters");
  }

  let correctiveAction;
  if (body.correctiveAction !== undefined) {
    correctiveAction = typeof body.correctiveAction === "string" ? body.correctiveAction.trim() : "";
    if (!correctiveAction || correctiveAction.length > 2000) {
      throw httpError(400, "INVALID_INPUT", "Corrective action must be between 1 and 2000 characters");
    }
  }
  if (status === "resolved" && !correctiveAction) {
    throw httpError(400, "INVALID_INPUT", "A corrective action is required to resolve an exception");
  }
  return { status, note, correctiveAction };
}

export function assertExceptionTransition(currentStatus, nextStatus) {
  if (!exceptionStatuses.has(nextStatus)) {
    throw httpError(400, "INVALID_INPUT", "Unknown exception status");
  }
  if (!allowedTransitions[currentStatus]?.has(nextStatus)) {
    throw httpError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Exception cannot transition from ${currentStatus} to ${nextStatus}`
    );
  }
}
