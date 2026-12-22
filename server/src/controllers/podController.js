import ProofOfDelivery from "../models/ProofOfDelivery.js";
import Shipment from "../models/Shipment.js";
import { recordAudit } from "../utils/audit.js";
import { httpError } from "../utils/httpError.js";
import {
  consumeRecipientOtpQuota,
  generateDeliveryOtp,
  MAX_OTP_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  verifyDeliveryOtpCode
} from "../utils/otp.js";
import { sendDeliveryOtpSms } from "../utils/sms.js";
import { readPodPhoto, savePodPhoto } from "../utils/storage.js";
import { withOptionalTransaction } from "../utils/transaction.js";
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
    .populate("recordedBy", "name email role")
    .lean();
  res.json({ success: true, data: { pod: pod || null } });
}

export async function sendShipmentOtp(req, res) {
  const shipmentId = parseId(req.params.id, "Shipment");
  const existing = await Shipment.findById(shipmentId).select("status recipientPhone deliveryOtp.sentAt").lean();
  if (!existing) {
    throw httpError(404, "SHIPMENT_NOT_FOUND", "Shipment not found");
  }
  if (["delivered", "cancelled"].includes(existing.status)) {
    throw httpError(409, "INVALID_SHIPMENT_STATUS", `Cannot send delivery OTP when shipment is ${existing.status}`);
  }
  if (!existing.recipientPhone) {
    throw httpError(400, "MISSING_RECIPIENT_PHONE", "Shipment has no recipientPhone configured for SMS OTP");
  }

  const quota = consumeRecipientOtpQuota(existing.recipientPhone);
  if (!quota.allowed) {
    throw httpError(
      429,
      "OTP_RECIPIENT_RATE_LIMITED",
      `Too many OTP requests for this recipient. Try again in ${quota.retryAfterSeconds}s`
    );
  }

  const now = new Date();
  const cooldownCutoff = new Date(now.valueOf() - OTP_RESEND_COOLDOWN_MS);
  const locked = await Shipment.findOneAndUpdate(
    {
      _id: shipmentId,
      status: { $nin: ["delivered", "cancelled"] },
      recipientPhone: { $ne: "" },
      $or: [
        { "deliveryOtp.sentAt": null },
        { "deliveryOtp.sentAt": { $exists: false } },
        { "deliveryOtp.sentAt": { $lte: cooldownCutoff } }
      ]
    },
    {
      $set: {
        "deliveryOtp.required": true,
        "deliveryOtp.status": "pending_send",
        "deliveryOtp.sentAt": now
      }
    },
    { returnDocument: "after" }
  );

  if (!locked) {
    throw httpError(429, "OTP_COOLDOWN", "Please wait 60s before requesting another delivery OTP");
  }

  const { code, codeHash, expiresAt } = generateDeliveryOtp();
  const smsResult = await sendDeliveryOtpSms({
    phone: locked.recipientPhone,
    trackingNumber: locked.trackingNumber,
    otp: code
  });

  if (!smsResult.delivered) {
    await Shipment.updateOne(
      { _id: shipmentId },
      {
        $set: {
          "deliveryOtp.required": true,
          "deliveryOtp.status": "send_failed",
          "deliveryOtp.codeHash": null,
          "deliveryOtp.lastErrorCode": smsResult.errorCode || "SMS_DELIVERY_FAILED"
        }
      }
    );
    const status = smsResult.errorCode === "SMS_PROVIDER_UNCONFIGURED" ? 503 : 502;
    throw httpError(
      status,
      smsResult.errorCode || "SMS_DELIVERY_FAILED",
      "Unable to dispatch delivery OTP via SMS provider"
    );
  }

  locked.deliveryOtp = {
    required: true,
    status: "sent",
    codeHash,
    expiresAt,
    attempts: 0,
    verifiedAt: null,
    sentAt: now,
    lastErrorCode: null
  };
  locked.activityLog.push({
    actor: req.user._id,
    action: "shipment.otp_sent",
    details: `Delivery OTP dispatched via ${smsResult.provider} (${req.user.role})`,
    occurredAt: now
  });
  await locked.save();

  await recordAudit(req, {
    action: "shipment.otp_sent",
    entityType: "shipment",
    entityId: locked._id,
    summary: `Dispatched delivery OTP for ${locked.trackingNumber}`,
    metadata: { provider: smsResult.provider, isMock: Boolean(smsResult.isMock), actorRole: req.user.role }
  });

  res.status(200).json({
    success: true,
    data: {
      sent: true,
      provider: smsResult.provider,
      isMock: Boolean(smsResult.isMock),
      expiresAt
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

export async function getPodPhoto(req, res) {
  const shipmentId = parseId(req.params.id, "Shipment");
  const pod = await ProofOfDelivery.findOne({ shipment: shipmentId }).select("photoUrl").lean();
  if (!pod || !pod.photoUrl) {
    throw httpError(404, "POD_PHOTO_NOT_FOUND", "POD photo not found");
  }

  const { buffer, mimeType } = await readPodPhoto(pod.photoUrl);
  res.setHeader("Content-Type", mimeType);
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.send(buffer);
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
  const otpRequired = Boolean(shipment.deliveryOtp?.required || shipment.deliveryOtp?.codeHash);
  const alreadyVerified = Boolean(shipment.deliveryOtp?.verifiedAt || shipment.deliveryOtp?.status === "verified");
  let otpVerified = alreadyVerified;

  if (otpRequired && !alreadyVerified) {
    if (!shipment.deliveryOtp?.codeHash || shipment.deliveryOtp?.status === "send_failed" || shipment.deliveryOtp?.status === "pending_send") {
      throw httpError(
        409,
        "OTP_DELIVERY_PENDING",
        "Delivery OTP is required for this shipment but has not been delivered; resend OTP before confirming POD"
      );
    }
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
      await Shipment.updateOne(
        { _id: shipment._id, "deliveryOtp.attempts": { $lt: MAX_OTP_ATTEMPTS } },
        { $inc: { "deliveryOtp.attempts": 1 } }
      );
      throw httpError(400, "INVALID_OTP", "Invalid delivery OTP");
    }
    otpVerified = true;
  }

  const { pod, updatedShipment } = await withOptionalTransaction(async (session) => {
    const sessionOpts = session ? { session } : {};
    let targetShipment = shipment;

    if (otpRequired && !alreadyVerified) {
      const claimed = await Shipment.findOneAndUpdate(
        {
          _id: shipment._id,
          "deliveryOtp.verifiedAt": null,
          "deliveryOtp.codeHash": shipment.deliveryOtp.codeHash
        },
        {
          $set: {
            "deliveryOtp.status": "verified",
            "deliveryOtp.verifiedAt": new Date(),
            "deliveryOtp.codeHash": null
          }
        },
        { returnDocument: "after", ...sessionOpts }
      );
      if (!claimed) {
        throw httpError(409, "OTP_ALREADY_USED", "Delivery OTP has already been verified or replaced");
      }
      targetShipment = claimed;
    }

    const [createdPod] = await ProofOfDelivery.create(
      [
        {
          shipment: targetShipment._id,
          ...podInput,
          otpVerified,
          recordedBy: req.user._id,
          recordedByRole: req.user.role
        }
      ],
      sessionOpts
    );

    if (targetShipment.status !== "delivered") {
      targetShipment.status = "delivered";
      targetShipment.deliveredAt = podInput.deliveredAt;
      targetShipment.milestones.push({
        status: "delivered",
        description: `Delivered to ${podInput.recipientName} (${podInput.condition})`,
        location: podInput.deliveryLocation || undefined,
        occurredAt: podInput.deliveredAt,
        recordedBy: req.user._id
      });
    } else if (!targetShipment.deliveredAt) {
      targetShipment.deliveredAt = podInput.deliveredAt;
    }

    targetShipment.activityLog.push({
      actor: req.user._id,
      action: "shipment.pod_recorded",
      details: `${podInput.recipientName} (${podInput.condition}) by ${req.user.role}${otpVerified ? " [OTP verified]" : ""}`,
      occurredAt: new Date()
    });
    await targetShipment.save(sessionOpts);

    return { pod: createdPod, updatedShipment: targetShipment };
  });

  await pod.populate("recordedBy", "name email role");
  await recordAudit(req, {
    action: "pod.recorded",
    entityType: "pod",
    entityId: pod._id,
    summary: `Recorded Proof of Delivery for ${updatedShipment.trackingNumber} (${podInput.condition})`,
    metadata: {
      shipmentId: updatedShipment._id,
      condition: podInput.condition,
      otpVerified,
      actorRole: req.user.role
    }
  });

  res.status(201).json({ success: true, data: { pod, shipment: updatedShipment } });
}
