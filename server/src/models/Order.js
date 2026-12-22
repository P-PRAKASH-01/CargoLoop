import { randomBytes } from "node:crypto";
import mongoose from "mongoose";

const orderItemSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, trim: true, maxlength: 40 },
    description: { type: String, required: true, trim: true, maxlength: 160 },
    quantity: { type: Number, required: true, min: 1, max: 100000 },
    weightKg: { type: Number, required: true, min: 0, max: 100000 }
  },
  { _id: true }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      uppercase: true,
      trim: true
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      index: true
    },
    origin: { type: String, required: true, trim: true, maxlength: 100 },
    destination: { type: String, required: true, trim: true, maxlength: 100 },
    priority: {
      type: String,
      enum: ["low", "normal", "high", "urgent"],
      default: "normal",
      required: true
    },
    requestedDeliveryDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ["draft", "confirmed", "in_fulfillment", "completed", "cancelled"],
      default: "confirmed",
      required: true,
      index: true
    },
    items: { type: [orderItemSchema], default: [] },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true, optimisticConcurrency: true }
);

orderSchema.pre("validate", function generateOrderNumber() {
  if (!this.orderNumber) {
    this.orderNumber = `ORD-${randomBytes(4).toString("hex").toUpperCase()}`;
  }
});

orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ status: 1, priority: 1, createdAt: -1 });

const Order = mongoose.model("Order", orderSchema);

export default Order;
