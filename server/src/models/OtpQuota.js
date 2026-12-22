import mongoose from "mongoose";

const otpQuotaSchema = new mongoose.Schema(
  {
    phoneKey: { type: String, required: true, unique: true, trim: true },
    count: { type: Number, required: true, min: 0, default: 0 },
    windowExpiresAt: { type: Date, required: true }
  },
  { timestamps: false }
);

otpQuotaSchema.index({ windowExpiresAt: 1 }, { expireAfterSeconds: 0 });

const OtpQuota = mongoose.model("OtpQuota", otpQuotaSchema);

export default OtpQuota;
