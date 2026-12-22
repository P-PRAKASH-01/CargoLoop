const TONE_CLASSES = {
  neutral: "bg-slate-100 text-slate-700",
  info: "bg-sky-50 text-sky-700",
  progress: "bg-blue-50 text-blue-700",
  transit: "bg-indigo-50 text-indigo-700",
  warning: "bg-amber-50 text-amber-800",
  danger: "bg-rose-50 text-rose-700",
  success: "bg-emerald-50 text-emerald-700",
  accent: "bg-orange-50 text-orange-800"
};

const VALUE_TONES = {
  created: "neutral",
  draft: "neutral",
  planned: "neutral",
  inactive: "neutral",
  off_duty: "neutral",
  standard: "neutral",
  low: "neutral",
  picked_up: "info",
  confirmed: "info",
  assigned: "info",
  silver: "info",
  medium: "info",
  normal: "info",
  in_transit: "progress",
  in_fulfillment: "progress",
  in_progress: "progress",
  on_route: "progress",
  on_duty: "progress",
  express: "accent",
  gold: "accent",
  out_for_delivery: "transit",
  priority: "accent",
  enterprise: "accent",
  delayed: "warning",
  investigating: "warning",
  maintenance: "warning",
  partial: "warning",
  high: "warning",
  delivered: "success",
  completed: "success",
  resolved: "success",
  available: "success",
  active: "success",
  intact: "success",
  cancelled: "danger",
  open: "danger",
  critical: "danger",
  urgent: "danger",
  damaged: "danger",
  retired: "neutral",
  closed: "neutral"
};

export function formatEnumLabel(value) {
  if (!value) return "—";
  return String(value)
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function StatusBadge({ value, label, tone }) {
  const resolvedTone = tone || VALUE_TONES[value] || "neutral";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${TONE_CLASSES[resolvedTone]}`}>
      {label || formatEnumLabel(value)}
    </span>
  );
}
