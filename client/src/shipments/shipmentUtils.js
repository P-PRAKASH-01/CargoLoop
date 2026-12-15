export const SHIPMENT_STATUSES = [
  "created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delayed",
  "delivered",
  "cancelled"
];

export const SHIPMENT_TRANSITIONS = {
  created: ["picked_up", "cancelled"],
  picked_up: ["in_transit", "delayed"],
  in_transit: ["out_for_delivery", "delayed"],
  delayed: ["in_transit", "out_for_delivery", "delivered"],
  out_for_delivery: ["delivered", "delayed"],
  delivered: [],
  cancelled: []
};

const STATUS_LABELS = {
  created: "Created",
  picked_up: "Picked up",
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  delayed: "Delayed",
  delivered: "Delivered",
  cancelled: "Cancelled"
};

export function formatShipmentStatus(status) {
  return STATUS_LABELS[status] || status;
}

export function formatShipmentDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? "—"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

export function toDateInputValue(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "" : date.toISOString().slice(0, 10);
}

export function buildShipmentPayload(values, { partial = false } = {}) {
  const payload = {
    origin: values.origin.trim(),
    destination: values.destination.trim(),
    senderName: values.senderName.trim(),
    recipientName: values.recipientName.trim()
  };
  if (values.expectedDelivery) {
    payload.expectedDelivery = new Date(`${values.expectedDelivery}T00:00:00.000Z`).toISOString();
  } else if (partial) {
    payload.expectedDelivery = null;
  }
  return payload;
}
