import AuditLog from "../models/AuditLog.js";
import { httpError } from "../utils/httpError.js";
import { parseId, parseIsoDate, parsePagination } from "../utils/validation.js";

const validEntityTypes = new Set([
  "user",
  "customer",
  "order",
  "shipment",
  "vehicle",
  "driver",
  "dispatch",
  "exception",
  "pod"
]);

export async function listAuditLogs(req, res) {
  const { page, limit } = parsePagination(req.query);
  const filter = {};

  if (req.query.entityType !== undefined) {
    if (typeof req.query.entityType !== "string" || !validEntityTypes.has(req.query.entityType)) {
      throw httpError(400, "INVALID_FILTER", "Invalid entityType filter");
    }
    filter.entityType = req.query.entityType;
  }
  if (req.query.entityId !== undefined) {
    filter.entityId = parseId(req.query.entityId, "Entity");
  }
  if (req.query.actorId !== undefined) {
    filter.actor = parseId(req.query.actorId, "Actor");
  }
  if (req.query.action !== undefined) {
    if (typeof req.query.action !== "string" || !req.query.action.trim()) {
      throw httpError(400, "INVALID_FILTER", "Invalid action filter");
    }
    filter.action = req.query.action.trim();
  }
  if (req.query.from !== undefined || req.query.to !== undefined) {
    filter.occurredAt = {};
    if (req.query.from !== undefined) {
      filter.occurredAt.$gte = parseIsoDate(req.query.from, "from");
    }
    if (req.query.to !== undefined) {
      filter.occurredAt.$lte = parseIsoDate(req.query.to, "to");
    }
  }

  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ occurredAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("actor", "name email role")
      .lean(),
    AuditLog.countDocuments(filter)
  ]);

  res.json({
    success: true,
    data: { logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }
  });
}
