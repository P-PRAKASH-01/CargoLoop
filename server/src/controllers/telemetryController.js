import GeofenceEvent from "../models/GeofenceEvent.js";
import Vehicle from "../models/Vehicle.js";
import VehicleTelemetry from "../models/VehicleTelemetry.js";
import { emitVehicleLocation } from "../realtime/socket.js";
import { evaluateVehicleGeofences } from "../utils/geofence.js";
import { httpError } from "../utils/httpError.js";
import { parseId } from "../utils/validation.js";
import { parseTraccarPayload } from "../validation/telemetry.js";

/**
 * Ingests a decoded GPS position from Traccar, updates the vehicle's latest
 * coordinates, records telemetry history, and broadcasts via Socket.IO.
 */
export async function ingestTraccarTelemetry(req, res) {
  const telemetry = parseTraccarPayload(req.body);

  const vehicle = await Vehicle.findOne({ gpsDeviceId: telemetry.gpsDeviceId });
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

  vehicle.lastLocation = location;
  vehicle.lastSpeedKmh = telemetry.speedKmh;
  if (telemetry.heading !== undefined) {
    vehicle.lastHeading = telemetry.heading;
  }
  if (telemetry.ignition !== undefined) {
    vehicle.ignition = telemetry.ignition;
  }
  vehicle.lastTelemetryAt = telemetry.recordedAt;

  await Promise.all([
    vehicle.save(),
    VehicleTelemetry.create({
      vehicle: vehicle._id,
      gpsDeviceId: telemetry.gpsDeviceId,
      location,
      speedKmh: telemetry.speedKmh,
      heading: telemetry.heading,
      ignition: telemetry.ignition,
      recordedAt: telemetry.recordedAt
    })
  ]);

  const liveUpdate = {
    vehicleId: String(vehicle._id),
    unitCode: vehicle.unitCode,
    licensePlate: vehicle.licensePlate,
    status: vehicle.status,
    gpsDeviceId: telemetry.gpsDeviceId,
    latitude: telemetry.latitude,
    longitude: telemetry.longitude,
    speedKmh: telemetry.speedKmh,
    heading: telemetry.heading ?? null,
    ignition: telemetry.ignition ?? null,
    recordedAt: telemetry.recordedAt.toISOString()
  };

  emitVehicleLocation(liveUpdate);

  const geofenceEvents = await evaluateVehicleGeofences({
    vehicle,
    latitude: telemetry.latitude,
    longitude: telemetry.longitude,
    recordedAt: telemetry.recordedAt
  });

  return res.status(200).json({
    success: true,
    data: { ignored: false, telemetry: liveUpdate, geofenceEvents }
  });
}

export async function listGeofenceEvents(req, res) {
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

export async function listLiveVehicles(req, res) {
  const vehicles = await Vehicle.find({ lastLocation: { $exists: true } })
    .select("unitCode licensePlate type status homeHub gpsDeviceId lastLocation lastSpeedKmh lastHeading ignition lastTelemetryAt")
    .sort({ lastTelemetryAt: -1 })
    .lean();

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
