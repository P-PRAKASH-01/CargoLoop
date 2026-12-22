import mongoose from "mongoose";

const otpOutboxJobSchema = new mongoose.Schema(
  {
    shipment: { type: mongoose.Schema.Types.ObjectId, ref: "Shipment", required: true, index: true },
    trackingNumber: { type: String, required: true, trim: true },
    recipientPhone: { type: String, required: true, trim: true },
    idempotencyKey: { type: String, required: true, unique: true, trim: true },
    otpEncrypted: { type: String, default: null },
    status: {
      type: String,
      enum: ["pending", "processing", "sent", "failed"],
      default: "pending",
      required: true,
      index: true
    },
    attempts: { type: Number, min: 0, default: 0 },
    maxAttempts: { type: Number, min: 1, default: 5 },
    nextRetryAt: { type: Date, default: Date.now, index: true },
    lockedUntil: { type: Date, default: null },
    lastErrorCode: { type: String, default: null },
    completedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

otpOutboxJobSchema.index({ status: 1, nextRetryAt: 1 });
otpOutboxJobSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

const OtpOutboxJob = mongoose.model("OtpOutboxJob", otpOutboxJobSchema);

export default OtpOutboxJob;
