import mongoose from "mongoose";
import { exceptionCategories, exceptionPriorities } from "../validation/exceptions.js";

const investigationNoteSchema = new mongoose.Schema(
  {
    note: { type: String, required: true, maxlength: 2000 },
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    occurredAt: { type: Date, required: true, default: Date.now }
  },
  { _id: true }
);

const assignmentSchema = new mongoose.Schema(
  {
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    assignedAt: { type: Date, required: true, default: Date.now }
  },
  { _id: true }
);

const statusHistorySchema = new mongoose.Schema(
  {
    fromStatus: { type: String, enum: ["open", "investigating", "resolved", "closed"], required: true },
    toStatus: { type: String, enum: ["open", "investigating", "resolved", "closed"], required: true },
    note: { type: String, required: true, maxlength: 2000 },
    correctiveAction: { type: String, maxlength: 2000 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    occurredAt: { type: Date, required: true, default: Date.now }
  },
  { _id: true }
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

const shipmentExceptionSchema = new mongoose.Schema(
  {
    shipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shipment",
      required: true,
      index: true
    },
    category: {
      type: String,
      enum: [...exceptionCategories],
      required: true
    },
    priority: {
      type: String,
      enum: [...exceptionPriorities],
      required: true
    },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ["open", "investigating", "resolved", "closed"],
      default: "open",
      required: true,
      index: true
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    investigationNotes: { type: [investigationNoteSchema], default: [] },
    assignmentHistory: { type: [assignmentSchema], default: [] },
    statusHistory: { type: [statusHistorySchema], default: [] },
    activityLog: { type: [activitySchema], default: [] },
    resolvedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null }
  },
  { timestamps: true, optimisticConcurrency: true }
);

shipmentExceptionSchema.index({ assignedTo: 1, status: 1, createdAt: -1 });
shipmentExceptionSchema.index({ reportedBy: 1, createdAt: -1 });
shipmentExceptionSchema.index({ category: 1, priority: 1 });

const ShipmentException = mongoose.model("ShipmentException", shipmentExceptionSchema);

export default ShipmentException;
