import Vehicle from "../models/Vehicle.js";
import VehicleTelemetry from "../models/VehicleTelemetry.js";
import { emitVehicleLocation } from "../realtime/socket.js";
import { evaluateVehicleGeofences } from "../utils/geofence.js";
import { httpError } from "../utils/httpError.js";
import { parseId } from "../utils/validation.js";
import { parseTraccarPayload } from "../validation/telemetry.js";

export const STALE_TELEMETRY_MS = 15 * 60 * 1000;
export const OFFLINE_TELEMETRY_MS = 60 * 60 * 1000;

function hasValidCoordinates(location) {
  const coords = location?.coordinates;
  return (
    Array.isArray(coords)
    && coords.length === 2
    && typeof coords[0] === "number"
    && typeof coords[1] === "number"
    && Number.isFinite(coords[0])
    && Number.isFinite(coords[1])
    && coords[0] >= -180
    && coords[0] <= 180
    && coords[1] >= -90
    && coords[1] <= 90
  );
}

/**
 * Ingests a decoded GPS position from Traccar with duplicate and out-of-order protection.
 * Stale pings are retained in telemetry history without overwriting the latest vehicle snapshot
 * or triggering geofence arrivals.
 */
export async function ingestTraccarTelemetry(req, res) {
  const telemetry = parseTraccarPayload(req.body);

  const vehicle = await Vehicle.findOne({ gpsDeviceId: telemetry.gpsDeviceId }).select("_id unitCode licensePlate status").lean();
  if (!vehicle) {
    return res.status(200).json({
      success: true,
      data: { ignored: true, reason: "UNREGISTERED_DEVICE", gpsDeviceId: telemetry.gpsDeviceId }
    });
  }

  const location = {
    type: "Point",
    coordinates: [telemetry.longitude, telemetry.latitude]
  };

  let telemetryDoc;
  try {
    telemetryDoc = await VehicleTelemetry.create({
      vehicle: vehicle._id,
      gpsDeviceId: telemetry.gpsDeviceId,
      location,
      speedKmh: telemetry.speedKmh,
      heading: telemetry.heading,
      ignition: telemetry.ignition,
      accuracyMeters: telemetry.accuracyMeters,
      recordedAt: telemetry.recordedAt
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(200).json({
        success: true,
        data: { ignored: true, duplicate: true, reason: "DUPLICATE_TELEMETRY", gpsDeviceId: telemetry.gpsDeviceId }
      });
    }
    throw error;
  }

  const updateFields = {
    lastLocation: location,
    lastSpeedKmh: telemetry.speedKmh,
    lastTelemetryAt: telemetry.recordedAt
  };
  if (telemetry.heading !== undefined) {
    updateFields.lastHeading = telemetry.heading;
  }
  if (telemetry.ignition !== undefined) {
    updateFields.ignition = telemetry.ignition;
  }

  const updatedVehicle = await Vehicle.findOneAndUpdate(
    {
      _id: vehicle._id,
      $or: [
        { lastTelemetryAt: null },
        { lastTelemetryAt: { $exists: false } },
        { lastTelemetryAt: { $lt: telemetry.recordedAt } }
      ]
    },
    { $set: updateFields },
    { returnDocument: "after" }
  );

  if (!updatedVehicle) {
    await VehicleTelemetry.updateOne({ _id: telemetryDoc._id }, { $set: { isStale: true } });
    return res.status(200).json({
      success: true,
      data: {
        ignored: false,
        stale: true,
        reason: "STALE_TELEMETRY",
        geofenceEvents: []
      }
    });
  }

  const liveUpdate = {
    vehicleId: String(updatedVehicle._id),
    unitCode: updatedVehicle.unitCode,
    licensePlate: updatedVehicle.licensePlate,
    status: updatedVehicle.status,
    gpsDeviceId: telemetry.gpsDeviceId,
    latitude: telemetry.latitude,
    longitude: telemetry.longitude,
    speedKmh: telemetry.speedKmh,
    heading: telemetry.heading ?? null,
    ignition: telemetry.ignition ?? null,
    positionSource: "live_gps",
    isStale: false,
    recordedAt: telemetry.recordedAt.toISOString()
  };

  emitVehicleLocation(liveUpdate);

  const geofenceEvents = await evaluateVehicleGeofences({
    vehicle: updatedVehicle,
    latitude: telemetry.latitude,
    longitude: telemetry.longitude,
    recordedAt: telemetry.recordedAt,
    accuracyMeters: telemetry.accuracyMeters
  });

  return res.status(200).json({
    success: true,
    data: { ignored: false, stale: false, telemetry: liveUpdate, geofenceEvents }
  });
}

export async function listLiveVehicles(req, res) {
  const nowMs = Date.now();
  const rawVehicles = await Vehicle.find({ lastLocation: { $exists: true } })
    .select("unitCode licensePlate type status homeHub gpsDeviceId lastLocation lastSpeedKmh lastHeading ignition lastTelemetryAt")
    .sort({ lastTelemetryAt: -1 })
    .lean();

  const vehicles = rawVehicles
    .filter((v) => hasValidCoordinates(v.lastLocation))
    .map((v) => {
      const lastMs = v.lastTelemetryAt ? new Date(v.lastTelemetryAt).valueOf() : 0;
      const ageMs = lastMs ? nowMs - lastMs : Infinity;
      const isStale = !lastMs || ageMs > STALE_TELEMETRY_MS;
      const connectionState = !lastMs || ageMs > OFFLINE_TELEMETRY_MS
        ? "offline"
        : isStale
          ? "stale"
          : "live";
      return {
        ...v,
        isStale,
        connectionState,
        positionSource: isStale ? "last_known_gps" : "live_gps"
      };
    });

  res.json({ success: true, data: { vehicles } });
}

export async function getVehicleTelemetryHistory(req, res) {
  const vehicleId = parseId(req.params.id, "Vehicle");
  const vehicle = await Vehicle.findById(vehicleId).select("_id unitCode gpsDeviceId").lean();
  if (!vehicle) {
    throw httpError(404, "VEHICLE_NOT_FOUND", "Vehicle not found");
  }

  const rawLimit = Number(req.query.limit ?? 100);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 500 ? rawLimit : 100;

  const points = await VehicleTelemetry.find({ vehicle: vehicleId })
    .sort({ recordedAt: -1 })
    .limit(limit)
    .lean();

  res.json({ success: true, data: { vehicle, points } });
}

export async function listGeofenceEvents(req, res) {
  const { default: GeofenceEvent } = await import("../models/GeofenceEvent.js");
  const rawLimit = Number(req.query.limit ?? 50);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 200 ? rawLimit : 50;

  const events = await GeofenceEvent.find()
    .sort({ occurredAt: -1 })
    .limit(limit)
    .populate("vehicle", "unitCode licensePlate")
    .populate("dispatch", "dispatchCode status")
    .populate("shipment", "trackingNumber destination status")
    .lean();

  res.json({ success: true, data: { events } });
}
