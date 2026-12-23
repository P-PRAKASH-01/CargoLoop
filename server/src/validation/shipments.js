import { httpError } from "../utils/httpError.js";
import { assertAllowedFields, validateObjectIdField } from "../utils/validation.js";

const PICKUP_LOCATION_FIELDS = new Set(["latitude", "longitude"]);
const DESTINATION_GEOFENCE_FIELDS = new Set(["latitude", "longitude", "radiusMeters"]);

function parseStrictFiniteNumber(value, field, { min, max }) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw httpError(400, "INVALID_INPUT", `${field} must be a finite number between ${min} and ${max}`);
  }
  return value;
}

const shipmentStatuses = new Set([
  "created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delayed",
  "delivered",
  "cancelled"
]);

const allowedTransitions = {
  created: new Set(["picked_up", "cancelled"]),
  picked_up: new Set(["in_transit", "delayed"]),
  in_transit: new Set(["out_for_delivery", "delayed"]),
  delayed: new Set(["in_transit", "out_for_delivery", "delivered"]),
  out_for_delivery: new Set(["delivered", "delayed"]),
  delivered: new Set(),
  cancelled: new Set()
};

const createFields = {
  origin: 100,
  destination: 100,
  senderName: 100,
  recipientName: 100
};

function requireObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw httpError(400, "INVALID_INPUT", "Request body must be an object");
  }
}

function parseIsoDate(value, field) {
  const isoPattern = /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d))?$/;
  const match = typeof value === "string" ? isoPattern.exec(value) : null;
  if (!match) {
    throw httpError(400, "INVALID_INPUT", `${field} must be a valid ISO date`);
  }
  const [, year, month, day] = match;
  const daysInMonth = new Date(Number(year), Number(month), 0).getDate();
  const date = new Date(value);
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > daysInMonth || Number.isNaN(date.valueOf())) {
    throw httpError(400, "INVALID_INPUT", `${field} must be a valid ISO date`);
  }
  return date;
}

const serviceLevels = new Set(["standard", "express", "priority"]);

function parseMetadata(body, { partial = false } = {}) {
  requireObject(body);
  const allowedFields = new Set([
    ...Object.keys(createFields),
    "recipientPhone",
    "expectedDelivery",
    "customerId",
    "orderId",
    "serviceLevel",
    "weightKg",
    "pickupLocation",
    "destinationGeofence"
  ]);
  const unknownFields = Object.keys(body).filter((key) => !allowedFields.has(key));
  if (unknownFields.length) {
    throw httpError(400, "INVALID_INPUT", `Unsupported field: ${unknownFields[0]}`);
  }

  const result = {};
  for (const [field, maxLength] of Object.entries(createFields)) {
    if (!Object.hasOwn(body, field)) {
      if (!partial) {
        throw httpError(400, "INVALID_INPUT", `${field} is required`);
      }
      continue;
    }

    const value = typeof body[field] === "string" ? body[field].trim() : "";
    if (!value || value.length > maxLength) {
      throw httpError(400, "INVALID_INPUT", `${field} must be between 1 and ${maxLength} characters`);
    }
    result[field] = value;
  }

  if (Object.hasOwn(body, "recipientPhone")) {
    if (body.recipientPhone === null || body.recipientPhone === "") {
      result.recipientPhone = "";
    } else if (typeof body.recipientPhone === "string") {
      const phone = body.recipientPhone.trim();
      if (phone.length > 30) {
        throw httpError(400, "INVALID_INPUT", "recipientPhone must be no more than 30 characters");
      }
      result.recipientPhone = phone;
    } else {
      throw httpError(400, "INVALID_INPUT", "recipientPhone must be a string");
    }
  }

  if (Object.hasOwn(body, "expectedDelivery")) {
    if (partial && body.expectedDelivery === null) {
      result.expectedDelivery = null;
    } else {
      result.expectedDelivery = parseIsoDate(body.expectedDelivery, "expectedDelivery");
    }
  } else if (!partial) {
    result.expectedDelivery = undefined;
  }

  if (Object.hasOwn(body, "serviceLevel")) {
    if (!serviceLevels.has(body.serviceLevel)) {
      throw httpError(400, "INVALID_INPUT", "Invalid serviceLevel");
    }
    result.serviceLevel = body.serviceLevel;
  }

  if (Object.hasOwn(body, "weightKg")) {
    if (body.weightKg === null) {
      result.weightKg = null;
    } else {
      const weight = Number(body.weightKg);
      if (!Number.isFinite(weight) || weight < 0 || weight > 100000) {
        throw httpError(400, "INVALID_INPUT", "weightKg must be between 0 and 100000");
      }
      result.weightKg = weight;
    }
  }

  if (Object.hasOwn(body, "customerId") && body.customerId !== null && body.customerId !== "") {
    result.customer = validateObjectIdField(body.customerId, "customerId");
  } else if (partial && body.customerId === null) {
    result.customer = null;
  }

  if (Object.hasOwn(body, "orderId") && body.orderId !== null && body.orderId !== "") {
    result.order = validateObjectIdField(body.orderId, "orderId");
  } else if (partial && body.orderId === null) {
    result.order = null;
  }

  if (Object.hasOwn(body, "pickupLocation")) {
    if (body.pickupLocation === null) {
      result.pickupLocation = undefined;
    } else {
      requireObject(body.pickupLocation);
      assertAllowedFields(body.pickupLocation, PICKUP_LOCATION_FIELDS);
      const lat = parseStrictFiniteNumber(body.pickupLocation.latitude, "pickupLocation.latitude", { min: -90, max: 90 });
      const lng = parseStrictFiniteNumber(body.pickupLocation.longitude, "pickupLocation.longitude", { min: -180, max: 180 });
      result.pickupLocation = {
        type: "Point",
        coordinates: [lng, lat],
        source: "explicit"
      };
    }
  }

  if (Object.hasOwn(body, "destinationGeofence")) {
    if (body.destinationGeofence === null) {
      result.destinationGeofence = undefined;
    } else {
      requireObject(body.destinationGeofence);
      assertAllowedFields(body.destinationGeofence, DESTINATION_GEOFENCE_FIELDS);
      const lat = parseStrictFiniteNumber(body.destinationGeofence.latitude, "destinationGeofence.latitude", { min: -90, max: 90 });
      const lng = parseStrictFiniteNumber(body.destinationGeofence.longitude, "destinationGeofence.longitude", { min: -180, max: 180 });
      const radius = body.destinationGeofence.radiusMeters === undefined
        ? 500
        : parseStrictFiniteNumber(body.destinationGeofence.radiusMeters, "destinationGeofence.radiusMeters", { min: 50, max: 50000 });
      result.destinationGeofence = {
        center: { type: "Point", coordinates: [lng, lat] },
        radiusMeters: Math.round(radius),
        enteredAt: null,
        source: "explicit"
      };
    }
  }

  if (partial && Object.keys(result).length === 0) {
    throw httpError(400, "INVALID_INPUT", "At least one shipment field is required");
  }
  return result;
}

export function parseShipmentCreateInput(body) {
  return parseMetadata(body);
}

export function parseShipmentUpdateInput(body) {
  return parseMetadata(body, { partial: true });
}

export function assertShipmentTransition(currentStatus, nextStatus) {
  if (!shipmentStatuses.has(nextStatus)) {
    throw httpError(400, "INVALID_INPUT", "Unknown shipment status");
  }
  if (!allowedTransitions[currentStatus]?.has(nextStatus)) {
    throw httpError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Shipment cannot transition from ${currentStatus} to ${nextStatus}`
    );
  }
}

export function parseMilestoneInput(body) {
  requireObject(body);
  const allowedFields = new Set(["status", "description", "location", "occurredAt"]);
  const unknownFields = Object.keys(body).find((key) => !allowedFields.has(key));
  if (unknownFields) {
    throw httpError(400, "INVALID_INPUT", `Unsupported field: ${unknownFields}`);
  }

  const status = typeof body.status === "string" ? body.status : "";
  if (!shipmentStatuses.has(status)) {
    throw httpError(400, "INVALID_INPUT", "A valid shipment status is required");
  }

  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (!description || description.length > 500) {
    throw httpError(400, "INVALID_INPUT", "Description must be between 1 and 500 characters");
  }

  let location;
  if (body.location !== undefined) {
    location = typeof body.location === "string" ? body.location.trim() : "";
    if (!location || location.length > 120) {
      throw httpError(400, "INVALID_INPUT", "Location must be between 1 and 120 characters");
    }
  }

  const occurredAt = body.occurredAt === undefined ? new Date() : parseIsoDate(body.occurredAt, "occurredAt");
  if (occurredAt.valueOf() > Date.now()) {
    throw httpError(400, "INVALID_INPUT", "occurredAt must be no later than now");
  }

  return { status, description, location, occurredAt };
}
