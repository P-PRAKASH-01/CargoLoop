import { httpError } from "../utils/httpError.js";
import { assertAllowedFields, requireObject } from "../utils/validation.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const customerSlaTiers = new Set(["standard", "silver", "gold", "enterprise"]);
export const customerStatuses = new Set(["active", "inactive"]);

function parseAddress(raw) {
  if (raw === undefined) return undefined;
  requireObject(raw);
  const fields = ["street", "city", "state", "postalCode", "country"];
  assertAllowedFields(raw, new Set(fields));
  const address = {};
  for (const field of fields) {
    if (Object.hasOwn(raw, field)) {
      const limit = field === "street" ? 120 : field === "postalCode" ? 20 : 80;
      const val = typeof raw[field] === "string" ? raw[field].trim() : "";
      if (val.length > limit) {
        throw httpError(400, "INVALID_INPUT", `address.${field} must be no more than ${limit} characters`);
      }
      address[field] = val;
    }
  }
  return address;
}

export function parseCustomerInput(body, { partial = false } = {}) {
  requireObject(body);
  const allowed = new Set(["companyName", "contactName", "email", "phone", "address", "slaTier", "status"]);
  assertAllowedFields(body, allowed);

  const result = {};
  if (!partial || Object.hasOwn(body, "companyName")) {
    const companyName = typeof body.companyName === "string" ? body.companyName.trim() : "";
    if (!companyName || companyName.length > 120) {
      throw httpError(400, "INVALID_INPUT", "companyName must be between 1 and 120 characters");
    }
    result.companyName = companyName;
  }

  if (!partial || Object.hasOwn(body, "contactName")) {
    const contactName = typeof body.contactName === "string" ? body.contactName.trim() : "";
    if (!contactName || contactName.length > 80) {
      throw httpError(400, "INVALID_INPUT", "contactName must be between 1 and 80 characters");
    }
    result.contactName = contactName;
  }

  if (!partial || Object.hasOwn(body, "email")) {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !emailPattern.test(email)) {
      throw httpError(400, "INVALID_INPUT", "A valid email address is required");
    }
    result.email = email;
  }

  if (Object.hasOwn(body, "phone")) {
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    if (phone.length > 30) {
      throw httpError(400, "INVALID_INPUT", "phone must be no more than 30 characters");
    }
    result.phone = phone;
  }

  if (Object.hasOwn(body, "address")) {
    result.address = parseAddress(body.address);
  }

  if (Object.hasOwn(body, "slaTier")) {
    if (!customerSlaTiers.has(body.slaTier)) {
      throw httpError(400, "INVALID_INPUT", "Invalid SLA tier");
    }
    result.slaTier = body.slaTier;
  }

  if (Object.hasOwn(body, "status")) {
    if (!customerStatuses.has(body.status)) {
      throw httpError(400, "INVALID_INPUT", "Invalid customer status");
    }
    result.status = body.status;
  }

  if (partial && Object.keys(result).length === 0) {
    throw httpError(400, "INVALID_INPUT", "At least one customer field is required");
  }
  return result;
}
