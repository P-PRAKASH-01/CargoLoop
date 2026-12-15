import Shipment from "../models/Shipment.js";
import ShipmentException from "../models/ShipmentException.js";
import { toCsvRow } from "../utils/csv.js";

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
      { $match: scope },
      { $unwind: "$statusHistory" },
      { $match: { "statusHistory.toStatus": "resolved" } },
      {
        $group: {
          _id: "$category",
          resolutions: { $sum: 1 },
          averageResolutionHours: {
            $avg: {
              $divide: [
                { $subtract: ["$statusHistory.occurredAt", "$createdAt"] },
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
  const [
    totalShipments,
    activeShipments,
    delayedShipments,
    openExceptions,
    resolvedExceptions
  ] = await Promise.all([
    Shipment.countDocuments(),
    Shipment.countDocuments({ status: { $nin: terminalShipmentStatuses } }),
    Shipment.countDocuments({ status: "delayed" }),
    ShipmentException.countDocuments({ ...scope, status: { $in: openExceptionStatuses } }),
    ShipmentException.countDocuments({ ...scope, status: { $in: resolvedExceptionStatuses } })
  ]);

  res.json({
    success: true,
    data: {
      totalShipments,
      activeShipments,
      delayedShipments,
      openExceptions,
      resolvedExceptions
    }
  });
}

export async function getReports(req, res) {
  const [shipmentStatusDistribution, exceptionReport] = await Promise.all([
    Shipment.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    getExceptionReport(exceptionScope(req.user))
  ]);

  res.json({
    success: true,
    data: {
      shipmentStatusDistribution,
      ...exceptionReport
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
  const resolution = [...(exception.statusHistory || [])]
    .reverse()
    .find((entry) => entry.toStatus === "resolved");
  return [
    exception.shipment?.trackingNumber,
    exception.category,
    exception.priority,
    exception.status,
    exception.description,
    exception.assignedTo?.name,
    exception.reportedBy?.name,
    exception.createdAt?.toISOString(),
    resolution?.occurredAt?.toISOString(),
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
    if (headersSent) {
      res.destroy(error);
    } else {
      throw error;
    }
  } finally {
    await cursor.close();
  }
}
