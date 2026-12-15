export const EXCEPTION_CATEGORIES = [
  "delay",
  "damage",
  "failed_delivery",
  "incorrect_address",
  "customs_hold"
];

export const EXCEPTION_PRIORITIES = ["low", "medium", "high", "critical"];

export const EXCEPTION_TRANSITIONS = {
  open: ["investigating"],
  investigating: ["resolved"],
  resolved: ["open", "closed"],
  closed: []
};

const categoryLabels = {
  delay: "Delay",
  damage: "Damage",
  failed_delivery: "Failed delivery",
  incorrect_address: "Incorrect address",
  customs_hold: "Customs hold"
};

const statusLabels = {
  open: "Open",
  investigating: "Investigating",
  resolved: "Resolved",
  closed: "Closed"
};

export function formatExceptionCategory(category) {
  return categoryLabels[category] || category;
}

export function formatExceptionStatus(status) {
  return statusLabels[status] || status;
}

export function formatExceptionDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? "—"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
