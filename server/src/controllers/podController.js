import ProofOfDelivery from "../models/ProofOfDelivery.js";
import Shipment from "../models/Shipment.js";
import { recordAudit } from "../utils/audit.js";
import { httpError } from "../utils/httpError.js";
import { issueShipmentOtp, MAX_OTP_ATTEMPTS, verifyDeliveryOtpCode } from "../utils/otp.js";
import { savePodPhoto } from "../utils/storage.js";
import { parseId } from "../utils/validation.js";
import { parsePodInput } from "../validation/pod.js";

const podEligibleStatuses = new Set(["in_transit", "out_for_delivery", "delayed", "delivered"]);

export async function getProofOfDelivery(req, res) {
  const shipmentId = parseId(req.params.id, "Shipment");
  const shipmentExists = await Shipment.exists({ _id: shipmentId });
  if (!shipmentExists) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "Shipment not found");
  }
  const pod = await ProofOfDelivery.findOne({ shipment: shipmentId })
    .populate("recordedBy", "name email")
    .lean();
  res.json({ success: true, data: { pod: pod || null } });
}

export async function sendShipmentOtp(req, res) {
  const shipmentId = parseId(req.params.id, "Shipment");
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "Shipment not found");
  }
  if (["delivered", "cancelled"].includes(shipment.status)) {
    throw httpError(409, "INVALID_SHIPMENT_STATUS", `Cannot send delivery OTP when shipment is ${shipment.status}`);
  }
  if (!shipment.recipientPhone) {
    throw httpError(400, "MISSING_RECIPIENT_PHONE", "Shipment has no recipientPhone configured for SMS OTP");
  }

  const result = await issueShipmentOtp(shipment);
  shipment.activityLog.push({
    actor: req.user._id,
    action: "shipment.otp_sent",
    details: `Delivery OTP dispatched via ${result.provider}`,
    occurredAt: new Date()
  });
  await shipment.save();

  await recordAudit(req, {
    action: "shipment.otp_sent",
    entityType: "shipment",
    entityId: shipment._id,
    summary: `Dispatched delivery OTP for ${shipment.trackingNumber}`
  });

  res.status(200).json({
    success: true,
    data: {
      sent: result.sent,
      provider: result.provider,
      expiresAt: result.expiresAt
    }
  });
}

export async function uploadPodPhoto(req, res) {
  const shipmentId = parseId(req.params.id, "Shipment");
  const shipment = await Shipment.findById(shipmentId).select("_id trackingNumber status").lean();
  if (!shipment) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "Shipment not found");
  }
  if (!podEligibleStatuses.has(shipment.status)) {
    throw httpError(409, "INVALID_SHIPMENT_STATUS", `Cannot upload POD photo while shipment status is ${shipment.status}`);
  }

  const { photoUrl } = await savePodPhoto({
    buffer: req.body,
    mimeType: req.get("content-type"),
    trackingNumber: shipment.trackingNumber
  });

  res.status(201).json({ success: true, data: { photoUrl } });
}

export async function recordProofOfDelivery(req, res) {
  const shipmentId = parseId(req.params.id, "Shipment");
  const shipment = await Shipment.findById(shipmentId).select("+deliveryOtp.codeHash");
  if (!shipment) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "Shipment not found");
  }
  if (!podEligibleStatuses.has(shipment.status)) {
    throw httpError(
      409,
      "INVALID_SHIPMENT_STATUS",
      `Cannot record Proof of Delivery while shipment status is ${shipment.status}`
    );
  }

  const existingPod = await ProofOfDelivery.findOne({ shipment: shipmentId });
  if (existingPod) {
    throw httpError(409, "POD_ALREADY_EXISTS", "Proof of Delivery has already been recorded for this shipment");
  }

  const { otp, ...podInput } = parsePodInput(req.body);
  let otpVerified = false;

  if (shipment.deliveryOtp?.codeHash && !shipment.deliveryOtp.verifiedAt) {
    if (!otp) {
      throw httpError(400, "OTP_REQUIRED", "Delivery OTP is required to complete this Proof of Delivery");
    }
    if (shipment.deliveryOtp.expiresAt && shipment.deliveryOtp.expiresAt.valueOf() < Date.now()) {
      throw httpError(400, "OTP_EXPIRED", "Delivery OTP has expired; request a new OTP");
    }
    if ((shipment.deliveryOtp.attempts || 0) >= MAX_OTP_ATTEMPTS) {
      throw httpError(429, "OTP_LOCKED", "Maximum OTP verification attempts exceeded; resend OTP");
    }
    if (!verifyDeliveryOtpCode(otp, shipment.deliveryOtp.codeHash)) {
      shipment.deliveryOtp.attempts = (shipment.deliveryOtp.attempts || 0) + 1;
      await shipment.save();
      throw httpError(400, "INVALID_OTP", "Invalid delivery OTP");
    }
    shipment.deliveryOtp.verifiedAt = new Date();
    otpVerified = true;
  } else if (shipment.deliveryOtp?.verifiedAt) {
    otpVerified = true;
  }

  const pod = await ProofOfDelivery.create({
    shipment: shipment._id,
    ...podInput,
    otpVerified,
    recordedBy: req.user._id
  });

  if (shipment.status !== "delivered") {
    shipment.status = "delivered";
    shipment.deliveredAt = podInput.deliveredAt;
    shipment.milestones.push({
      status: "delivered",
      description: `Delivered to ${podInput.recipientName} (${podInput.condition})`,
      location: podInput.deliveryLocation || undefined,
      occurredAt: podInput.deliveredAt,
      recordedBy: req.user._id
    });
  } else if (!shipment.deliveredAt) {
    shipment.deliveredAt = podInput.deliveredAt;
  }

  shipment.activityLog.push({
    actor: req.user._id,
    action: "shipment.pod_recorded",
    details: `${podInput.recipientName} (${podInput.condition})${otpVerified ? " [OTP verified]" : ""}`,
    occurredAt: new Date()
  });
  await shipment.save();

  await pod.populate("recordedBy", "name email");
  await recordAudit(req, {
    action: "pod.recorded",
    entityType: "pod",
    entityId: pod._id,
    summary: `Recorded Proof of Delivery for ${shipment.trackingNumber} (${podInput.condition})`,
    metadata: { shipmentId: shipment._id, condition: podInput.condition, otpVerified }
  });

  res.status(201).json({ success: true, data: { pod, shipment } });
}
