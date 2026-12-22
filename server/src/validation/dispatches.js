import { httpError } from "../utils/httpError.js";
import {
  assertAllowedFields,
  parseIsoDate,
  requireObject,
  validateObjectIdField
} from "../utils/validation.js";

export const dispatchStatuses = new Set(["planned", "assigned", "in_progress", "completed", "cancelled"]);
const allowedTransitions = {
  planned: new Set(["assigned", "in_progress", "cancelled"]),
  assigned: new Set(["in_progress", "cancelled"]),
  in_progress: new Set(["completed", "cancelled"]),
  completed: new Set(),
  cancelled: new Set()
};

function parseShipmentIds(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
    throw httpError(400, "INVALID_INPUT", "shipmentIds must be a non-empty array of at most 50 shipment IDs");
  }
  const unique = new Set();
  for (const id of raw) {
    unique.add(validateObjectIdField(id, "shipmentIds"));
  }
  return [...unique];
}

export function parseDispatchCreateInput(body) {
  requireObject(body);
  assertAllowedFields(body, new Set(["vehicleId", "driverId", "shipmentIds", "routeLabel", "plannedDeparture", "notes"]));

  const vehicle = validateObjectIdField(body.vehicleId, "vehicleId");
  const driver = validateObjectIdField(body.driverId, "driverId");
  const shipments = parseShipmentIds(body.shipmentIds);

  const routeLabel = typeof body.routeLabel === "string" ? body.routeLabel.trim() : "";
  if (!routeLabel || routeLabel.length > 120) {
    throw httpError(400, "INVALID_INPUT", "routeLabel must be 1–120 characters");
  }

  const plannedDeparture = parseIsoDate(body.plannedDeparture, "plannedDeparture");
  let notes = "";
  if (body.notes !== undefined) {
    notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (notes.length > 1000) {
      throw httpError(400, "INVALID_INPUT", "notes must be no more than 1000 characters");
    }
  }

  return { vehicle, driver, shipments, routeLabel, plannedDeparture, notes };
}

export function parseDispatchUpdateInput(body) {
  requireObject(body);
  assertAllowedFields(body, new Set(["vehicleId", "driverId", "shipmentIds", "routeLabel", "plannedDeparture", "notes"]));
  const result = {};

  if (Object.hasOwn(body, "vehicleId")) {
    result.vehicle = validateObjectIdField(body.vehicleId, "vehicleId");
  }
  if (Object.hasOwn(body, "driverId")) {
    result.driver = validateObjectIdField(body.driverId, "driverId");
  }
  if (Object.hasOwn(body, "shipmentIds")) {
    result.shipments = parseShipmentIds(body.shipmentIds);
  }
  if (Object.hasOwn(body, "routeLabel")) {
    const routeLabel = typeof body.routeLabel === "string" ? body.routeLabel.trim() : "";
    if (!routeLabel || routeLabel.length > 120) {
      throw httpError(400, "INVALID_INPUT", "routeLabel must be 1–120 characters");
    }
    result.routeLabel = routeLabel;
  }
  if (Object.hasOwn(body, "plannedDeparture")) {
    result.plannedDeparture = parseIsoDate(body.plannedDeparture, "plannedDeparture");
  }
  if (Object.hasOwn(body, "notes")) {
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (notes.length > 1000) {
      throw httpError(400, "INVALID_INPUT", "notes must be no more than 1000 characters");
    }
    result.notes = notes;
  }

  if (Object.keys(result).length === 0) {
    throw httpError(400, "INVALID_INPUT", "At least one dispatch field is required");
  }
  return result;
}

export function assertDispatchTransition(currentStatus, nextStatus) {
  if (!dispatchStatuses.has(nextStatus)) {
    throw httpError(400, "INVALID_INPUT", "Unknown dispatch status");
  }
  if (!allowedTransitions[currentStatus]?.has(nextStatus)) {
    throw httpError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Dispatch cannot transition from ${currentStatus} to ${nextStatus}`
    );
  }
}
