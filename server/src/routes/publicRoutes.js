import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import Shipment from "../models/Shipment.js";
import { httpError } from "../utils/httpError.js";

const router = Router();

const trackingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler(_req, res) {
    res.status(429).json({
      success: false,
      error: { code: "RATE_LIMITED", message: "Too many tracking requests. Try again later." }
    });
  }
});

router.get("/track/:trackingNumber", trackingLimiter, async (req, res) => {
  const raw = typeof req.params.trackingNumber === "string" ? req.params.trackingNumber.trim().toUpperCase() : "";
  if (!/^CL-[A-F0-9]{6,16}$/.test(raw)) {
    throw httpError(400, "INVALID_TRACKING_NUMBER", "Enter a valid CargoLoop tracking number (e.g. CL-DEMO000001)");
  }

  const shipment = await Shipment.findOne({ trackingNumber: raw })
    .select("trackingNumber origin destination status serviceLevel expectedDelivery deliveredAt milestones.status milestones.description milestones.location milestones.occurredAt createdAt")
    .lean();

  if (!shipment) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "No shipment found with that tracking number");
  }

  const milestones = [...(shipment.milestones || [])]
    .sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt))
    .map(({ status, description, location, occurredAt }) => ({
      status,
      description,
      location: location || null,
      occurredAt
    }));

  res.json({
    success: true,
    data: {
      tracking: {
        trackingNumber: shipment.trackingNumber,
        origin: shipment.origin,
        destination: shipment.destination,
        status: shipment.status,
        serviceLevel: shipment.serviceLevel || "standard",
        expectedDelivery: shipment.expectedDelivery,
        deliveredAt: shipment.deliveredAt,
        createdAt: shipment.createdAt,
        milestones
      }
    }
  });
});

export default router;
