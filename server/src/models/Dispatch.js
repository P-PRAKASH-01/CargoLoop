import { randomBytes } from "node:crypto";
import mongoose from "mongoose";

const dispatchSchema = new mongoose.Schema(
  {
    dispatchCode: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      uppercase: true,
      trim: true
    },
    vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: "Driver", required: true, index: true },
    shipments: [{ type: mongoose.Schema.Types.ObjectId, ref: "Shipment" }],
    routeLabel: { type: String, required: true, trim: true, maxlength: 120 },
    plannedDeparture: { type: Date, required: true },
    actualDeparture: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["planned", "assigned", "in_progress", "completed", "cancelled"],
      default: "planned",
      required: true,
      index: true
    },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true, optimisticConcurrency: true }
);

dispatchSchema.pre("validate", function generateDispatchCode() {
  if (!this.dispatchCode) {
    this.dispatchCode = `DSP-${randomBytes(4).toString("hex").toUpperCase()}`;
  }
});

dispatchSchema.index({ status: 1, plannedDeparture: 1 });
dispatchSchema.index({ driver: 1, status: 1 });
dispatchSchema.index({ vehicle: 1, status: 1 });

const Dispatch = mongoose.model("Dispatch", dispatchSchema);

export default Dispatch;
