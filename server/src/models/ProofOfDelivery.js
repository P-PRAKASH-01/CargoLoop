import mongoose from "mongoose";

const proofOfDeliverySchema = new mongoose.Schema(
  {
    shipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shipment",
      required: true,
      unique: true
    },
    deliveredAt: { type: Date, required: true, default: Date.now, index: true },
    recipientName: { type: String, required: true, trim: true, maxlength: 100 },
    condition: {
      type: String,
      enum: ["intact", "damaged", "partial"],
      required: true,
      index: true
    },
    deliveryLocation: { type: String, trim: true, maxlength: 120, default: "" },
    signatureRef: { type: String, trim: true, maxlength: 120, default: "" },
    photoUrl: { type: String, trim: true, maxlength: 500, default: "" },
    otpVerified: { type: Boolean, default: false },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    recordedByRole: { type: String, enum: ["admin", "agent"], default: "agent" }
  },
  { timestamps: true }
);

const ProofOfDelivery = mongoose.model("ProofOfDelivery", proofOfDeliverySchema);

export default ProofOfDelivery;
