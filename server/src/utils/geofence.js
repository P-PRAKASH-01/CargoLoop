import Dispatch from "../models/Dispatch.js";
import GeofenceEvent from "../models/GeofenceEvent.js";
import Shipment from "../models/Shipment.js";
import { emitGeofenceEntered } from "../realtime/socket.js";
import { logError } from "./logger.js";
import { generateDeliveryOtp } from "./otp.js";
import { enqueueGeofenceOtpJob, processPendingOtpJobs } from "./otpOutboxWorker.js";
import { sendDeliveryOtpSms } from "./sms.js";
import { withAcidTransaction } from "./transaction.js";

const EARTH_RADIUS_METERS = 6_371_000;
const AUTO_TRANSITION_FROM = new Set(["in_transit", "delayed"]);

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes great-circle distance in meters between two WGS84 coordinates.
 */
export function distanceMetersBetween(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * (Math.sin(dLng / 2) ** 2);
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Evaluates active in-progress dispatches for a vehicle against shipment destination
 * geofences using a durable transactional outbox:
 * 1. Persist GeofenceEvent + Shipment transition + OtpOutboxJob atomically.
 * 2. Kick the outbox worker after commit to dispatch SMS with retry & lease recovery.
 */
export async function evaluateVehicleGeofences({
  vehicle,
  latitude,
  longitude,
  recordedAt,
  accuracyMeters,
  sendSms = sendDeliveryOtpSms
}) {
  const dispatches = await Dispatch.find({ vehicle: vehicle._id, status: "in_progress" })
    .select("_id dispatchCode shipments createdBy")
    .lean();

  if (!dispatches.length) {
    return [];
  }

  const dispatchByShipment = new Map();
  for (const dispatch of dispatches) {
    for (const shipmentId of dispatch.shipments || []) {
      dispatchByShipment.set(String(shipmentId), dispatch);
    }
  }

  if (!dispatchByShipment.size) {
    return [];
  }

  const shipments = await Shipment.find({
    _id: { $in: [...dispatchByShipment.keys()] },
    "destinationGeofence.center.coordinates.0": { $exists: true },
    "destinationGeofence.enteredAt": null
  });

  const triggeredEvents = [];

  for (const shipment of shipments) {
    const coords = shipment.destinationGeofence?.center?.coordinates;
    if (!Array.isArray(coords) || coords.length !== 2) continue;

    const [destLng, destLat] = coords;
    const radiusMeters = shipment.destinationGeofence.radiusMeters ?? 500;
    if (Number.isFinite(accuracyMeters) && accuracyMeters > radiusMeters) {
      continue;
    }
    const distanceMeters = Math.round(distanceMetersBetween(latitude, longitude, destLat, destLng));

    if (distanceMeters > radiusMeters) {
      continue;
    }

    const dispatch = dispatchByShipment.get(String(shipment._id));
    if (!dispatch) continue;

    let statusTransitioned = false;
    let pendingOtpCode = null;

    if (AUTO_TRANSITION_FROM.has(shipment.status)) {
      const actorId = dispatch.createdBy || shipment.createdBy;
      shipment.status = "out_for_delivery";
      shipment.milestones.push({
        status: "out_for_delivery",
        description: `Vehicle ${vehicle.unitCode} entered destination geofence (${distanceMeters}m)`,
        location: shipment.destination,
        occurredAt: recordedAt,
        recordedBy: actorId
      });
      shipment.activityLog.push({
        actor: actorId,
        action: "shipment.geofence_entered",
        details: `Auto-transitioned to out_for_delivery (${distanceMeters}m from destination)`,
        occurredAt: recordedAt
      });

      if (shipment.recipientPhone) {
        const generated = generateDeliveryOtp();
        pendingOtpCode = generated.code;
        shipment.deliveryOtp = {
          required: true,
          status: "pending_send",
          codeHash: generated.codeHash,
          expiresAt: generated.expiresAt,
          attempts: 0,
          verifiedAt: null,
          sentAt: null,
          lastErrorCode: null
        };
      }
      statusTransitioned = true;
    }

    shipment.destinationGeofence.enteredAt = recordedAt;

    try {
      await withAcidTransaction(async (session) => {
        const sessionOpts = session ? { session } : {};
        await GeofenceEvent.findOneAndUpdate(
          { shipment: shipment._id, eventType: "entered" },
          {
            $setOnInsert: {
              vehicle: vehicle._id,
              dispatch: dispatch._id,
              shipment: shipment._id,
              eventType: "entered",
              location: { type: "Point", coordinates: [longitude, latitude] },
              distanceMeters,
              occurredAt: recordedAt
            }
          },
          { upsert: true, returnDocument: "after", ...sessionOpts }
        );
        await shipment.save(sessionOpts);

        if (pendingOtpCode && shipment.recipientPhone) {
          await enqueueGeofenceOtpJob({
            shipment,
            otpCode: pendingOtpCode,
            idempotencyKey: `geofence:${shipment._id}`,
            session
          });
        }
      });
    } catch (error) {
      logError("geofence.arrival_persist_failed", error, { shipmentId: String(shipment._id) });
      continue;
    }

    let otpStatus = shipment.deliveryOtp?.status || "not_required";
    if (pendingOtpCode && shipment.recipientPhone) {
      await processPendingOtpJobs({ sendSms, limit: 5 });
      const refreshed = await Shipment.findById(shipment._id).select("deliveryOtp.status").lean();
      otpStatus = refreshed?.deliveryOtp?.status || otpStatus;
    }

    const payload = {
      shipmentId: String(shipment._id),
      trackingNumber: shipment.trackingNumber,
      dispatchId: String(dispatch._id),
      dispatchCode: dispatch.dispatchCode,
      vehicleId: String(vehicle._id),
      unitCode: vehicle.unitCode,
      eventType: "entered",
      distanceMeters,
      status: shipment.status,
      statusTransitioned,
      otpStatus,
      occurredAt: recordedAt.toISOString()
    };

    emitGeofenceEntered(payload);
    triggeredEvents.push(payload);
  }

  return triggeredEvents;
}
