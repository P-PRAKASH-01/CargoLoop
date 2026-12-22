import express, { Router } from "express";
import {
  addMilestone,
  createShipment,
  getShipment,
  listShipments,
  updateShipment
} from "../controllers/shipmentController.js";
import {
  getProofOfDelivery,
  recordProofOfDelivery,
  sendShipmentOtp,
  uploadPodPhoto
} from "../controllers/podController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", listShipments);
router.post("/", authorize("admin"), createShipment);
router.get("/:id", getShipment);
router.patch("/:id", authorize("admin"), updateShipment);
router.post("/:id/milestones", authorize("admin", "agent"), addMilestone);
router.post("/:id/otp/send", authorize("admin", "agent"), sendShipmentOtp);
router.post(
  "/:id/pod/photo",
  authorize("admin", "agent"),
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }),
  uploadPodPhoto
);
router.get("/:id/pod", getProofOfDelivery);
router.post("/:id/pod", authorize("admin", "agent"), recordProofOfDelivery);

export default router;
