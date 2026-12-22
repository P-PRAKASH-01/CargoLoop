import OtpOutboxJob from "../models/OtpOutboxJob.js";
import Shipment from "../models/Shipment.js";
import { log, logError } from "./logger.js";
import {
  consumeRecipientOtpQuota,
  decryptOtpFromOutbox,
  encryptOtpForOutbox
} from "./otp.js";
import { sendDeliveryOtpSms } from "./sms.js";

const JOB_LEASE_MS = 30_000;
const BASE_RETRY_BACKOFF_MS = 10_000;

let workerTimer = null;
let workerRunning = false;

/**
 * Enqueues an idempotent OTP SMS delivery job inside the caller's DB transaction/session.
 */
export async function enqueueGeofenceOtpJob({ shipment, otpCode, idempotencyKey, session = null }) {
  const sessionOpts = session ? { session } : {};
  const otpEncrypted = encryptOtpForOutbox(otpCode);

  return OtpOutboxJob.findOneAndUpdate(
    { idempotencyKey },
    {
      $setOnInsert: {
        shipment: shipment._id,
        trackingNumber: shipment.trackingNumber,
        recipientPhone: shipment.recipientPhone,
        idempotencyKey,
        otpEncrypted,
        status: "pending",
        attempts: 0,
        maxAttempts: 5,
        nextRetryAt: new Date()
      }
    },
    { upsert: true, returnDocument: "after", ...sessionOpts }
  );
}

/**
 * Claims and processes due OTP outbox jobs (both pending and expired-lease processing jobs).
 * Returns the number of jobs processed.
 */
export async function processPendingOtpJobs({ sendSms = sendDeliveryOtpSms, limit = 10 } = {}) {
  let processedCount = 0;

  for (let i = 0; i < limit; i += 1) {
    const now = new Date();
    const leaseUntil = new Date(now.valueOf() + JOB_LEASE_MS);

    const job = await OtpOutboxJob.findOneAndUpdate(
      {
        $expr: { $lt: ["$attempts", "$maxAttempts"] },
        $or: [
          { status: "pending", nextRetryAt: { $lte: now } },
          { status: "processing", lockedUntil: { $lte: now } }
        ]
      },
      {
        $set: { status: "processing", lockedUntil: leaseUntil },
        $inc: { attempts: 1 }
      },
      { sort: { nextRetryAt: 1 }, returnDocument: "after" }
    );

    if (!job) break;
    processedCount += 1;

    try {
      const shipment = await Shipment.findById(job.shipment)
        .select("status deliveryOtp.verifiedAt deliveryOtp.status")
        .lean();

      if (!shipment || ["delivered", "cancelled"].includes(shipment.status) || shipment.deliveryOtp?.verifiedAt) {
        await OtpOutboxJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: "sent",
              otpEncrypted: null,
              lockedUntil: null,
              completedAt: new Date()
            }
          }
        );
        continue;
      }

      const quota = await consumeRecipientOtpQuota(job.recipientPhone);
      if (!quota.allowed) {
        const retryAt = new Date(Date.now() + quota.retryAfterSeconds * 1000);
        await rescheduleOrFailJob(job, "OTP_RECIPIENT_RATE_LIMITED", retryAt);
        continue;
      }

      const otpCode = decryptOtpFromOutbox(job.otpEncrypted);
      const smsResult = await sendSms({
        phone: job.recipientPhone,
        trackingNumber: job.trackingNumber,
        otp: otpCode
      });

      if (smsResult.delivered) {
        const sentAt = new Date();
        await Shipment.updateOne(
          { _id: job.shipment, "deliveryOtp.verifiedAt": null },
          {
            $set: {
              "deliveryOtp.status": "sent",
              "deliveryOtp.sentAt": sentAt,
              "deliveryOtp.lastErrorCode": null
            }
          }
        );
        await OtpOutboxJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: "sent",
              otpEncrypted: null,
              lockedUntil: null,
              lastErrorCode: null,
              completedAt: sentAt
            }
          }
        );
        log("info", "otp_outbox.sent", {
          trackingNumber: job.trackingNumber,
          attempts: job.attempts
        });
      } else {
        await rescheduleOrFailJob(job, smsResult.errorCode || "SMS_DELIVERY_FAILED");
      }
    } catch (error) {
      logError("otp_outbox.process_error", error, { jobId: String(job._id) });
      await rescheduleOrFailJob(job, "OTP_OUTBOX_ERROR");
    }
  }

  return processedCount;
}

async function rescheduleOrFailJob(job, errorCode, explicitNextRetryAt = null) {
  if (job.attempts >= job.maxAttempts) {
    await Promise.all([
      OtpOutboxJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "failed",
            otpEncrypted: null,
            lockedUntil: null,
            lastErrorCode: errorCode,
            completedAt: new Date()
          }
        }
      ),
      Shipment.updateOne(
        { _id: job.shipment, "deliveryOtp.verifiedAt": null },
        {
          $set: {
            "deliveryOtp.status": "send_failed",
            "deliveryOtp.codeHash": null,
            "deliveryOtp.lastErrorCode": errorCode
          }
        }
      )
    ]);
    return;
  }

  const backoffMs = BASE_RETRY_BACKOFF_MS * (2 ** Math.max(0, job.attempts - 1));
  const nextRetryAt = explicitNextRetryAt || new Date(Date.now() + backoffMs);
  await OtpOutboxJob.updateOne(
    { _id: job._id },
    {
      $set: {
        status: "pending",
        lockedUntil: null,
        lastErrorCode: errorCode,
        nextRetryAt
      }
    }
  );
}

export function startOtpOutboxWorker({ intervalMs = 5000 } = {}) {
  if (workerTimer) return;
  workerTimer = setInterval(async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      await processPendingOtpJobs();
    } catch (error) {
      logError("otp_outbox.worker_tick_failed", error);
    } finally {
      workerRunning = false;
    }
  }, intervalMs);
  workerTimer.unref();
}

export function stopOtpOutboxWorker() {
  if (!workerTimer) return;
  clearInterval(workerTimer);
  workerTimer = null;
}
