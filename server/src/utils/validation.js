import mongoose from "mongoose";
import { httpError } from "./httpError.js";

export function requireObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw httpError(400, "INVALID_INPUT", "Request body must be an object");
  }
}

export function parseId(id, label = "Record") {
  if (typeof id !== "string" || !mongoose.isValidObjectId(id)) {
    throw httpError(400, "INVALID_ID", `${label} ID is invalid`);
  }
  return id;
}

export function validateObjectIdField(value, field) {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) {
    throw httpError(400, "INVALID_INPUT", `${field} must be a valid ID`);
  }
  return value;
}

export function parsePagination(query) {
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

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseIsoDate(value, field) {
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

export function assertAllowedFields(body, allowedSet) {
  const unknown = Object.keys(body).find((key) => !allowedSet.has(key));
  if (unknown) {
    throw httpError(400, "INVALID_INPUT", `Unsupported field: ${unknown}`);
  }
}
