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
    recipientPhone: { type: String, trim: true, maxlength: 30, default: "" },
    expectedDelivery: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null, index: true },
    dispatch: { type: mongoose.Schema.Types.ObjectId, ref: "Dispatch", default: null, index: true },
    serviceLevel: {
      type: String,
      enum: ["standard", "express", "priority"],
      default: "standard",
      required: true
    },
    weightKg: { type: Number, min: 0, max: 100000, default: null },
    status: {
      type: String,
      enum: ["created", "picked_up", "in_transit", "out_for_delivery", "delayed", "delivered", "cancelled"],
      required: true,
      default: "created"
    },
    milestones: { type: [milestoneSchema], default: [] },
    activityLog: { type: [activitySchema], default: [] },
    pickupLocation: {
      type: new mongoose.Schema(
        {
          type: {
            type: String,
            enum: ["Point"],
            required: true
          },
          coordinates: {
            type: [Number],
            required: true
          },
          source: {
            type: String,
            enum: ["explicit", "verified_facility", "city_centroid_fallback"],
            default: undefined
          }
        },
        { _id: false }
      ),
      default: undefined
    },
    destinationGeofence: {
      type: new mongoose.Schema(
        {
          center: {
            type: {
              type: String,
              enum: ["Point"],
              required: true
            },
            coordinates: {
              type: [Number],
              required: true
            }
          },
          radiusMeters: { type: Number, min: 50, max: 50000, default: 500 },
          enteredAt: { type: Date, default: null },
          source: {
            type: String,
            enum: ["explicit", "verified_facility", "city_centroid_fallback"],
            default: undefined
          }
        },
        { _id: false }
      ),
      default: undefined
    },
    deliveryOtp: {
      type: new mongoose.Schema(
        {
          required: { type: Boolean, default: false },
          status: {
            type: String,
            enum: ["not_required", "pending_send", "sent", "send_failed", "verified"],
            default: "not_required"
          },
          codeHash: { type: String, select: false },
          expiresAt: { type: Date, default: null },
          attempts: { type: Number, min: 0, default: 0 },
          verifiedAt: { type: Date, default: null },
          sentAt: { type: Date, default: null },
          lastErrorCode: { type: String, default: null }
        },
        { _id: false }
      ),
      default: undefined
    },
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
shipmentSchema.index({ expectedDelivery: 1, status: 1 });
shipmentSchema.index({ customer: 1, createdAt: -1 });
shipmentSchema.index({ dispatch: 1, status: 1 });
shipmentSchema.index({ pickupLocation: "2dsphere" }, { sparse: true });
shipmentSchema.index({ "destinationGeofence.center": "2dsphere" }, { sparse: true });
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
