import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorRole: { type: String, enum: ["admin", "agent"], required: true },
    action: { type: String, required: true, maxlength: 80, index: true },
    entityType: {
      type: String,
      enum: ["user", "customer", "order", "shipment", "vehicle", "driver", "dispatch", "exception", "pod"],
      required: true,
      index: true
    },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    summary: { type: String, required: true, maxlength: 300 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    requestId: { type: String, maxlength: 64 },
    occurredAt: { type: Date, required: true, default: Date.now, index: true }
  },
  { timestamps: false }
);

auditLogSchema.index({ occurredAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, occurredAt: -1 });
auditLogSchema.index({ actor: 1, occurredAt: -1 });

const AuditLog = mongoose.model("AuditLog", auditLogSchema);

export default AuditLog;
