const VARIANT_CLASSES = {
  error: "border-rose-200 bg-rose-50 text-rose-700",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  info: "border-slate-200 bg-slate-50 text-slate-700"
};

export default function AlertBanner({ variant = "error", children }) {
  if (!children) return null;
  const role = variant === "error" ? "alert" : "status";
  return (
    <p className={`rounded-lg border px-4 py-3 text-sm ${VARIANT_CLASSES[variant] || VARIANT_CLASSES.info}`} role={role}>
      {children}
    </p>
  );
}
