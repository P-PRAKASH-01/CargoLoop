import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  addMilestone,
  createShipment,
  getShipment,
  listShipments,
  updateShipment
} from "../controllers/shipmentController.js";
import {
  getPodPhoto,
  getProofOfDelivery,
  recordProofOfDelivery,
  sendShipmentOtp,
  uploadPodPhoto
} from "../controllers/podController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

function createActionLimiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler(_req, res) {
      res.status(429).json({
        success: false,
        error: { code: "RATE_LIMITED", message }
      });
    }
  });
}

const otpSendLimiter = createActionLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: "Too many OTP send requests. Try again later."
});

const podSubmitLimiter = createActionLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: "Too many POD submission attempts. Try again later."
});

router.use(authenticate);
router.get("/", listShipments);
router.post("/", authorize("admin"), createShipment);
router.get("/:id", getShipment);
router.patch("/:id", authorize("admin"), updateShipment);
router.post("/:id/milestones", authorize("admin", "agent"), addMilestone);
router.post("/:id/otp/send", authorize("admin", "agent"), otpSendLimiter, sendShipmentOtp);
router.post(
  "/:id/pod/photo",
  authorize("admin", "agent"),
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }),
  uploadPodPhoto
);
router.get("/:id/pod/photo", getPodPhoto);
router.get("/:id/pod", getProofOfDelivery);
router.post("/:id/pod", authorize("admin", "agent"), podSubmitLimiter, recordProofOfDelivery);

export default router;
