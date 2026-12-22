import AuditLog from "../models/AuditLog.js";
import { logError } from "./logger.js";

export async function recordAudit(req, { action, entityType, entityId, summary, metadata = {} }) {
  if (!req?.user?._id) return;
  try {
    await AuditLog.create({
      actor: req.user._id,
      actorRole: req.user.role,
      action,
      entityType,
      entityId,
      summary: String(summary).slice(0, 300),
      metadata,
      requestId: req.requestId
    });
  } catch (error) {
    logError("audit.write_failed", error, { requestId: req.requestId, action, entityType });
  }
}
