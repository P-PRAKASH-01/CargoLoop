import AuditLog from "../models/AuditLog.js";
import Dispatch from "../models/Dispatch.js";
import Driver from "../models/Driver.js";
import Shipment from "../models/Shipment.js";
import ShipmentException from "../models/ShipmentException.js";
import Vehicle from "../models/Vehicle.js";
import { toCsvRow } from "../utils/csv.js";
import { logError } from "../utils/logger.js";
import { parseIsoDate } from "../utils/validation.js";

const terminalShipmentStatuses = ["delivered", "cancelled"];
const openExceptionStatuses = ["open", "investigating"];
const resolvedExceptionStatuses = ["resolved", "closed"];
const csvHeader = [
  "Tracking number",
  "Category",
  "Priority",
  "Status",
  "Description",
  "Assigned agent",
  "Reported by",
  "Created at",
  "Resolved at",
  "Resolution note",
  "Corrective action"
];

function exceptionScope(user) {
  if (user.role === "admin") {
    return {};
  }
  return { $or: [{ assignedTo: user._id }, { reportedBy: user._id }] };
}

async function getExceptionReport(scope) {
  const [categoryBreakdown, statusDistribution, resolutionPerformance] = await Promise.all([
    ShipmentException.aggregate([
      { $match: scope },
      { $group: { _id: "$category", count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    ShipmentException.aggregate([
      { $match: scope },
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    ShipmentException.aggregate([
      {
        $match: {
          ...scope,
          status: { $in: resolvedExceptionStatuses },
          resolvedAt: { $type: "date" }
        }
      },
      {
        $group: {
          _id: "$category",
          resolutions: { $sum: 1 },
          averageResolutionHours: {
            $avg: {
              $divide: [
                { $subtract: ["$resolvedAt", "$createdAt"] },
                3600000
              ]
            }
          }
        }
      },
      {
        $project: {
          _id: 0,
          category: "$_id",
          resolutions: 1,
          averageResolutionHours: { $round: ["$averageResolutionHours", 2] }
        }
      },
      { $sort: { category: 1 } }
    ])
  ]);
  return { categoryBreakdown, statusDistribution, resolutionPerformance };
}

export async function getDashboard(req, res) {
  const scope = exceptionScope(req.user);
  const now = new Date();
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const [
    totalShipments,
    activeShipments,
    delayedShipments,
    openExceptions,
    resolvedExceptions,
    overdueShipments,
    unassignedShipments,
    activeDispatches,
    availableVehicles,
    totalVehicles,
    availableDrivers,
    deliveredToday,
    atRiskQueue,
    recentAudit
  ] = await Promise.all([
    Shipment.countDocuments(),
    Shipment.countDocuments({ status: { $nin: terminalShipmentStatuses } }),
    Shipment.countDocuments({ status: "delayed" }),
    ShipmentException.countDocuments({ ...scope, status: { $in: openExceptionStatuses } }),
    ShipmentException.countDocuments({ ...scope, status: { $in: resolvedExceptionStatuses } }),
    Shipment.countDocuments({
      status: { $nin: terminalShipmentStatuses },
      expectedDelivery: { $ne: null, $lt: now }
    }),
    Shipment.countDocuments({
      status: { $nin: terminalShipmentStatuses },
      dispatch: null
    }),
    Dispatch.countDocuments({ status: { $in: ["assigned", "in_progress"] } }),
    Vehicle.countDocuments({ status: "available" }),
    Vehicle.countDocuments({ status: { $ne: "retired" } }),
    Driver.countDocuments({ status: "available" }),
    Shipment.countDocuments({ status: "delivered", deliveredAt: { $gte: startOfDay } }),
    Shipment.find({
      status: { $nin: terminalShipmentStatuses },
      $or: [{ status: "delayed" }, { expectedDelivery: { $ne: null, $lt: now } }]
    })
      .sort({ expectedDelivery: 1, createdAt: -1 })
      .limit(8)
      .select("trackingNumber origin destination status expectedDelivery serviceLevel")
      .lean(),
    req.user.role === "admin"
      ? AuditLog.find().sort({ occurredAt: -1 }).limit(8).populate("actor", "name role").lean()
      : AuditLog.find({ actor: req.user._id }).sort({ occurredAt: -1 }).limit(8).populate("actor", "name role").lean()
  ]);

  res.json({
    success: true,
    data: {
      totalShipments,
      activeShipments,
      delayedShipments,
      openExceptions,
      resolvedExceptions,
      controlTower: {
        overdueShipments,
        unassignedShipments,
        activeDispatches,
        availableVehicles,
        totalVehicles,
        availableDrivers,
        deliveredToday,
        atRiskQueue,
        recentActivity: recentAudit
      }
    }
  });
}

export async function getReports(req, res) {
  const dateFilter = {};
  if (req.query.from !== undefined || req.query.to !== undefined) {
    dateFilter.createdAt = {};
    if (req.query.from !== undefined) dateFilter.createdAt.$gte = parseIsoDate(req.query.from, "from");
    if (req.query.to !== undefined) dateFilter.createdAt.$lte = parseIsoDate(req.query.to, "to");
  }

  const [shipmentStatusDistribution, exceptionReport, deliveredStats, dispatchByStatus] = await Promise.all([
    Shipment.aggregate([
      { $match: dateFilter },
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    getExceptionReport({ ...exceptionScope(req.user), ...dateFilter }),
    Shipment.aggregate([
      { $match: { ...dateFilter, status: "delivered" } },
      {
        $project: {
          onTime: {
            $cond: [
              { $and: [{ $ne: ["$expectedDelivery", null] }, { $ne: ["$deliveredAt", null] }] },
              { $lte: ["$deliveredAt", "$expectedDelivery"] },
              true
            ]
          }
        }
      },
      {
        $group: {
          _id: null,
          totalDelivered: { $sum: 1 },
          onTimeDelivered: { $sum: { $cond: ["$onTime", 1, 0] } }
        }
      }
    ]),
    Dispatch.aggregate([
      { $match: dateFilter },
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ])
  ]);

  const deliveryTotals = deliveredStats[0] || { totalDelivered: 0, onTimeDelivered: 0 };
  const onTimeRate = deliveryTotals.totalDelivered > 0
    ? Number(((deliveryTotals.onTimeDelivered / deliveryTotals.totalDelivered) * 100).toFixed(1))
    : 0;

  res.json({
    success: true,
    data: {
      shipmentStatusDistribution,
      ...exceptionReport,
      deliveryPerformance: {
        totalDelivered: deliveryTotals.totalDelivered,
        onTimeDelivered: deliveryTotals.onTimeDelivered,
        onTimeRate
      },
      dispatchSummary: dispatchByStatus
    }
  });
}

function writeChunk(res, chunk) {
  if (res.write(chunk)) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      res.off("drain", onDrain);
      res.off("close", onClose);
      res.off("error", onError);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error("CSV response closed before export completed"));
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    res.once("drain", onDrain);
    res.once("close", onClose);
    res.once("error", onError);
  });
}

function csvValues(exception) {
  const isResolved = resolvedExceptionStatuses.includes(exception.status) && exception.resolvedAt;
  const resolution = isResolved
    ? [...(exception.statusHistory || [])].reverse().find((entry) => entry.toStatus === "resolved")
    : undefined;
  return [
    exception.shipment?.trackingNumber,
    exception.category,
    exception.priority,
    exception.status,
    exception.description,
    exception.assignedTo?.name,
    exception.reportedBy?.name,
    exception.createdAt?.toISOString(),
    isResolved ? exception.resolvedAt.toISOString() : undefined,
    resolution?.note,
    resolution?.correctiveAction
  ];
}

export async function exportExceptionsCsv(req, res) {
  const cursor = ShipmentException.find(exceptionScope(req.user))
    .sort({ createdAt: -1, _id: -1 })
    .populate("shipment", "trackingNumber")
    .populate("assignedTo", "name")
    .populate("reportedBy", "name")
    .lean()
    .cursor({ batchSize: 250 });
  let headersSent = false;

  try {
    const first = await cursor.next();
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="cargoloop-exceptions-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    headersSent = true;
    await writeChunk(res, `${csvHeader.map((value) => `"${value}"`).join(",")}\r\n`);
    if (first) {
      await writeChunk(res, toCsvRow(csvValues(first)));
      for await (const exception of cursor) {
        await writeChunk(res, toCsvRow(csvValues(exception)));
      }
    }
    res.end();
  } catch (error) {
    logError("reports.csv_export_failed", error, { requestId: req.requestId });
    if (headersSent) {
      res.destroy(error);
    } else {
      throw error;
    }
  } finally {
    await cursor.close();
  }
}

const shipmentCsvHeader = [
  "Tracking number",
  "Status",
  "Service level",
  "Origin",
  "Destination",
  "Sender",
  "Recipient",
  "Weight (kg)",
  "Expected delivery",
  "Delivered at",
  "Created at"
];

export async function exportShipmentsCsv(req, res) {
  const cursor = Shipment.find()
    .sort({ createdAt: -1, _id: -1 })
    .lean()
    .cursor({ batchSize: 250 });
  let headersSent = false;

  try {
    const first = await cursor.next();
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="cargoloop-shipments-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    headersSent = true;
    await writeChunk(res, toCsvRow(shipmentCsvHeader));
    const toRow = (s) => toCsvRow([
      s.trackingNumber,
      s.status,
      s.serviceLevel || "standard",
      s.origin,
      s.destination,
      s.senderName,
      s.recipientName,
      s.weightKg ?? "",
      s.expectedDelivery ? new Date(s.expectedDelivery).toISOString() : "",
      s.deliveredAt ? new Date(s.deliveredAt).toISOString() : "",
      s.createdAt ? new Date(s.createdAt).toISOString() : ""
    ]);
    if (first) {
      await writeChunk(res, toRow(first));
      for await (const shipment of cursor) {
        await writeChunk(res, toRow(shipment));
      }
    }
    res.end();
  } catch (error) {
    logError("reports.shipments_csv_failed", error, { requestId: req.requestId });
    if (headersSent) {
      res.destroy(error);
    } else {
      throw error;
    }
  } finally {
    await cursor.close();
  }
}
