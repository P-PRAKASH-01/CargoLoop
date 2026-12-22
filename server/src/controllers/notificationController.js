import Dispatch from "../models/Dispatch.js";
import Shipment from "../models/Shipment.js";
import ShipmentException from "../models/ShipmentException.js";

function formatOverdueDuration(ms) {
  const hours = Math.max(1, Math.round(ms / 3600000));
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  return `${hours}h`;
}

export async function getNotifications(req, res) {
  const now = new Date();
  const exceptionScope = req.user.role === "admin"
    ? {}
    : { $or: [{ assignedTo: req.user._id }, { reportedBy: req.user._id }] };

  const [lateOrDelayedShipments, overdueDispatches, urgentExceptions] = await Promise.all([
    Shipment.find({
      status: { $nin: ["delivered", "cancelled"] },
      $or: [
        { expectedDelivery: { $ne: null, $lt: now } },
        { status: "delayed" }
      ]
    })
      .sort({ expectedDelivery: 1, updatedAt: -1 })
      .limit(20)
      .select("trackingNumber origin destination status expectedDelivery serviceLevel updatedAt")
      .lean(),
    Dispatch.find({
      status: { $in: ["planned", "assigned"] },
      plannedDeparture: { $lt: now }
    })
      .sort({ plannedDeparture: 1 })
      .limit(10)
      .select("dispatchCode routeLabel status plannedDeparture")
      .lean(),
    ShipmentException.find({
      ...exceptionScope,
      status: { $in: ["open", "investigating"] },
      priority: { $in: ["high", "critical"] }
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .populate("shipment", "trackingNumber")
      .select("category priority status description shipment createdAt")
      .lean()
  ]);

  const notifications = [];

  for (const s of lateOrDelayedShipments) {
    const isOverdue = s.expectedDelivery && new Date(s.expectedDelivery) < now;
    const overdueMs = isOverdue ? now.valueOf() - new Date(s.expectedDelivery).valueOf() : 0;
    const severity = (isOverdue && overdueMs > 24 * 3600000) || s.status === "delayed" ? "critical" : "warning";
    notifications.push({
      id: `shipment-${s._id}`,
      type: isOverdue ? "shipment_late" : "shipment_delayed",
      severity,
      title: isOverdue
        ? `${s.trackingNumber} is ${formatOverdueDuration(overdueMs)} overdue`
        : `${s.trackingNumber} marked delayed`,
      detail: `${s.origin} → ${s.destination} (${s.serviceLevel || "standard"})`,
      link: `/shipments/${s._id}`,
      occurredAt: s.expectedDelivery || s.updatedAt
    });
  }

  for (const d of overdueDispatches) {
    const delayMs = now.valueOf() - new Date(d.plannedDeparture).valueOf();
    notifications.push({
      id: `dispatch-${d._id}`,
      type: "dispatch_overdue",
      severity: "warning",
      title: `Dispatch ${d.dispatchCode} missed departure (${formatOverdueDuration(delayMs)})`,
      detail: `${d.routeLabel} · Status: ${d.status}`,
      link: "/dispatch",
      occurredAt: d.plannedDeparture
    });
  }

  for (const ex of urgentExceptions) {
    notifications.push({
      id: `exception-${ex._id}`,
      type: "exception_urgent",
      severity: ex.priority === "critical" ? "critical" : "warning",
      title: `${ex.priority.toUpperCase()} ${ex.category.replace("_", " ")} on ${ex.shipment?.trackingNumber || "shipment"}`,
      detail: ex.description,
      link: `/exceptions/${ex._id}`,
      occurredAt: ex.createdAt
    });
  }

  notifications.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "critical" ? -1 : 1;
    return new Date(b.occurredAt) - new Date(a.occurredAt);
  });

  const critical = notifications.filter((n) => n.severity === "critical").length;
  const warning = notifications.filter((n) => n.severity === "warning").length;

  res.json({
    success: true,
    data: {
      summary: {
        total: notifications.length,
        critical,
        warning,
        lateShipments: lateOrDelayedShipments.length,
        overdueDispatches: overdueDispatches.length,
        urgentExceptions: urgentExceptions.length
      },
      notifications
    }
  });
}
