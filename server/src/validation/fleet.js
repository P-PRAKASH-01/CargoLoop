import { httpError } from "../utils/httpError.js";
import { assertAllowedFields, requireObject, validateObjectIdField } from "../utils/validation.js";

export const vehicleTypes = new Set(["van", "box_truck", "semi_trailer", "reefer"]);
export const vehicleStatuses = new Set(["available", "on_route", "maintenance", "retired"]);
export const driverStatuses = new Set(["available", "on_duty", "off_duty", "inactive"]);

export function parseVehicleInput(body, { partial = false } = {}) {
  requireObject(body);
  assertAllowedFields(body, new Set(["unitCode", "licensePlate", "type", "capacityKg", "status", "homeHub", "gpsDeviceId"]));
  const result = {};

  if (!partial || Object.hasOwn(body, "unitCode")) {
    const unitCode = typeof body.unitCode === "string" ? body.unitCode.trim().toUpperCase() : "";
    if (!unitCode || unitCode.length > 24) {
      throw httpError(400, "INVALID_INPUT", "unitCode must be 1–24 characters");
    }
    result.unitCode = unitCode;
  }

  if (!partial || Object.hasOwn(body, "licensePlate")) {
    const licensePlate = typeof body.licensePlate === "string" ? body.licensePlate.trim().toUpperCase() : "";
    if (!licensePlate || licensePlate.length > 20) {
      throw httpError(400, "INVALID_INPUT", "licensePlate must be 1–20 characters");
    }
    result.licensePlate = licensePlate;
  }

  if (!partial || Object.hasOwn(body, "type")) {
    if (!vehicleTypes.has(body.type)) {
      throw httpError(400, "INVALID_INPUT", "Invalid vehicle type");
    }
    result.type = body.type;
  }

  if (!partial || Object.hasOwn(body, "capacityKg")) {
    const capacityKg = Number(body.capacityKg);
    if (!Number.isFinite(capacityKg) || capacityKg < 1 || capacityKg > 100000) {
      throw httpError(400, "INVALID_INPUT", "capacityKg must be between 1 and 100000");
    }
    result.capacityKg = capacityKg;
  }

  if (Object.hasOwn(body, "status")) {
    if (!vehicleStatuses.has(body.status)) {
      throw httpError(400, "INVALID_INPUT", "Invalid vehicle status");
    }
    result.status = body.status;
  }

  if (!partial || Object.hasOwn(body, "homeHub")) {
    const homeHub = typeof body.homeHub === "string" ? body.homeHub.trim() : "";
    if (!homeHub || homeHub.length > 100) {
      throw httpError(400, "INVALID_INPUT", "homeHub must be 1–100 characters");
    }
    result.homeHub = homeHub;
  }

  if (Object.hasOwn(body, "gpsDeviceId")) {
    if (body.gpsDeviceId === null || body.gpsDeviceId === "") {
      result.gpsDeviceId = undefined;
    } else if (typeof body.gpsDeviceId === "string") {
      const gpsDeviceId = body.gpsDeviceId.trim();
      if (!gpsDeviceId || gpsDeviceId.length > 64) {
        throw httpError(400, "INVALID_INPUT", "gpsDeviceId must be 1–64 characters");
      }
      result.gpsDeviceId = gpsDeviceId;
    } else {
      throw httpError(400, "INVALID_INPUT", "gpsDeviceId must be a string");
    }
  }

  if (partial && Object.keys(result).length === 0) {
    throw httpError(400, "INVALID_INPUT", "At least one vehicle field is required");
  }
  return result;
}

export function parseDriverInput(body, { partial = false } = {}) {
  requireObject(body);
  assertAllowedFields(body, new Set(["employeeCode", "fullName", "phone", "licenseNumber", "status", "assignedVehicle"]));
  const result = {};

  if (!partial || Object.hasOwn(body, "employeeCode")) {
    const employeeCode = typeof body.employeeCode === "string" ? body.employeeCode.trim().toUpperCase() : "";
    if (!employeeCode || employeeCode.length > 24) {
      throw httpError(400, "INVALID_INPUT", "employeeCode must be 1–24 characters");
    }
    result.employeeCode = employeeCode;
  }

  if (!partial || Object.hasOwn(body, "fullName")) {
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    if (fullName.length < 2 || fullName.length > 80) {
      throw httpError(400, "INVALID_INPUT", "fullName must be 2–80 characters");
    }
    result.fullName = fullName;
  }

  if (!partial || Object.hasOwn(body, "phone")) {
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    if (!phone || phone.length > 30) {
      throw httpError(400, "INVALID_INPUT", "phone must be 1–30 characters");
    }
    result.phone = phone;
  }

  if (!partial || Object.hasOwn(body, "licenseNumber")) {
    const licenseNumber = typeof body.licenseNumber === "string" ? body.licenseNumber.trim().toUpperCase() : "";
    if (!licenseNumber || licenseNumber.length > 40) {
      throw httpError(400, "INVALID_INPUT", "licenseNumber must be 1–40 characters");
    }
    result.licenseNumber = licenseNumber;
  }

  if (Object.hasOwn(body, "status")) {
    if (!driverStatuses.has(body.status)) {
      throw httpError(400, "INVALID_INPUT", "Invalid driver status");
    }
    result.status = body.status;
  }

  if (Object.hasOwn(body, "assignedVehicle")) {
    result.assignedVehicle = body.assignedVehicle === null || body.assignedVehicle === ""
      ? null
      : validateObjectIdField(body.assignedVehicle, "assignedVehicle");
  }

  if (partial && Object.keys(result).length === 0) {
    throw httpError(400, "INVALID_INPUT", "At least one driver field is required");
  }
  return result;
}
