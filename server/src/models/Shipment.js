import { randomBytes } from "node:crypto";
import mongoose from "mongoose";

const milestoneSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["created", "picked_up", "in_transit", "out_for_delivery", "delayed", "delivered", "cancelled"],
      required: true
    },
    description: { type: String, required: true, maxlength: 500 },
    location: { type: String, maxlength: 120 },
    occurredAt: { type: Date, required: true },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { _id: true, timestamps: true }
);

const activitySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, maxlength: 80 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    details: { type: String, maxlength: 500 },
    occurredAt: { type: Date, required: true, default: Date.now }
  },
  { _id: true }
);

const shipmentSchema = new mongoose.Schema(
  {
    trackingNumber: {
      type: String,
      required: true,
      unique: true,
      immutable: true
    },
    origin: { type: String, required: true, trim: true, maxlength: 100 },
    destination: { type: String, required: true, trim: true, maxlength: 100 },
    senderName: { type: String, required: true, trim: true, maxlength: 100 },
    recipientName: { type: String, required: true, trim: true, maxlength: 100 },
    expectedDelivery: { type: Date, default: null },
    status: {
      type: String,
      enum: ["created", "picked_up", "in_transit", "out_for_delivery", "delayed", "delivered", "cancelled"],
      required: true,
      default: "created"
    },
    milestones: { type: [milestoneSchema], default: [] },
    activityLog: { type: [activitySchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true, optimisticConcurrency: true }
);

shipmentSchema.pre("validate", function generateTrackingNumber() {
  if (!this.trackingNumber) {
    this.trackingNumber = `CL-${randomBytes(6).toString("hex").toUpperCase()}`;
  }
});

shipmentSchema.index({ status: 1, createdAt: -1 });
shipmentSchema.index({ createdAt: -1 });
shipmentSchema.index(
  {
    origin: "text",
    destination: "text",
    senderName: "text",
    recipientName: "text"
  },
  { name: "shipment_text_search" }
);

const Shipment = mongoose.model("Shipment", shipmentSchema);

export default Shipment;
