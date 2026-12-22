import { httpError } from "../utils/httpError.js";
import {
  assertAllowedFields,
  parseIsoDate,
  requireObject,
  validateObjectIdField
} from "../utils/validation.js";

export const orderPriorities = new Set(["low", "normal", "high", "urgent"]);
export const orderStatuses = new Set(["draft", "confirmed", "in_fulfillment", "completed", "cancelled"]);

function parseItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length > 50) {
    throw httpError(400, "INVALID_INPUT", "items must be an array of at most 50 entries");
  }
  return rawItems.map((item, idx) => {
    requireObject(item);
    assertAllowedFields(item, new Set(["sku", "description", "quantity", "weightKg"]));
    const sku = typeof item.sku === "string" ? item.sku.trim() : "";
    const description = typeof item.description === "string" ? item.description.trim() : "";
    const quantity = Number(item.quantity);
    const weightKg = Number(item.weightKg);
    if (!sku || sku.length > 40) {
      throw httpError(400, "INVALID_INPUT", `items[${idx}].sku must be 1–40 characters`);
    }
    if (!description || description.length > 160) {
      throw httpError(400, "INVALID_INPUT", `items[${idx}].description must be 1–160 characters`);
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
      throw httpError(400, "INVALID_INPUT", `items[${idx}].quantity must be an integer between 1 and 100000`);
    }
    if (!Number.isFinite(weightKg) || weightKg < 0 || weightKg > 100000) {
      throw httpError(400, "INVALID_INPUT", `items[${idx}].weightKg must be between 0 and 100000`);
    }
    return { sku, description, quantity, weightKg };
  });
}

export function parseOrderInput(body, { partial = false } = {}) {
  requireObject(body);
  const allowed = new Set([
    "customerId",
    "origin",
    "destination",
    "priority",
    "requestedDeliveryDate",
    "status",
    "items",
    "notes"
  ]);
  assertAllowedFields(body, allowed);

  const result = {};
  if (!partial) {
    result.customer = validateObjectIdField(body.customerId, "customerId");
  } else if (Object.hasOwn(body, "customerId")) {
    throw httpError(400, "INVALID_INPUT", "Order customer cannot be changed after creation");
  }

  for (const field of ["origin", "destination"]) {
    if (!partial || Object.hasOwn(body, field)) {
      const value = typeof body[field] === "string" ? body[field].trim() : "";
      if (!value || value.length > 100) {
        throw httpError(400, "INVALID_INPUT", `${field} must be between 1 and 100 characters`);
      }
      result[field] = value;
    }
  }

  if (Object.hasOwn(body, "priority")) {
    if (!orderPriorities.has(body.priority)) {
      throw httpError(400, "INVALID_INPUT", "Invalid order priority");
    }
    result.priority = body.priority;
  }

  if (Object.hasOwn(body, "status")) {
    if (!orderStatuses.has(body.status)) {
      throw httpError(400, "INVALID_INPUT", "Invalid order status");
    }
    result.status = body.status;
  }

  if (Object.hasOwn(body, "requestedDeliveryDate")) {
    if (body.requestedDeliveryDate === null || body.requestedDeliveryDate === "") {
      result.requestedDeliveryDate = null;
    } else {
      result.requestedDeliveryDate = parseIsoDate(body.requestedDeliveryDate, "requestedDeliveryDate");
    }
  }

  if (Object.hasOwn(body, "items")) {
    result.items = parseItems(body.items);
  }

  if (Object.hasOwn(body, "notes")) {
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (notes.length > 1000) {
      throw httpError(400, "INVALID_INPUT", "notes must be no more than 1000 characters");
    }
    result.notes = notes;
  }

  if (partial && Object.keys(result).length === 0) {
    throw httpError(400, "INVALID_INPUT", "At least one order field is required");
  }
  return result;
}
