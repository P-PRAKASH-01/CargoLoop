import { formatReportLabel } from "../../reports/reportUtils.js";

const PALETTE = [
  "#ea580c",
  "#0f172a",
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#6366f1",
  "#e11d48"
];

export default function DonutChart({ title, rows, labelKey = "_id", valueKey = "count", emptyText }) {
  const total = rows.reduce((sum, row) => sum + (row[valueKey] || 0), 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  let accumulated = 0;
  const segments = rows.map((row, index) => {
    const value = row[valueKey] || 0;
    const fraction = total > 0 ? value / total : 0;
    const dash = fraction * circumference;
    const offset = circumference - accumulated;
    accumulated += dash;
    return {
      key: row[labelKey],
      label: formatReportLabel(row[labelKey]),
      value,
      percentage: total > 0 ? Math.round(fraction * 100) : 0,
      color: PALETTE[index % PALETTE.length],
      dash,
      offset
    };
  });

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {total === 0 ? (
        <p className="mt-5 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row">
          <div className="relative h-36 w-36 shrink-0">
            <svg className="-rotate-90 h-full w-full" viewBox="0 0 128 128">
              <circle cx="64" cy="64" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="14" />
              {segments.map((seg) => (
                <circle
                  key={seg.key}
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="14"
                  strokeDasharray={`${seg.dash} ${circumference - seg.dash}`}
                  strokeDashoffset={seg.offset}
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">{total}</span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total</span>
            </div>
          </div>
          <ul className="w-full flex-1 space-y-2.5 text-sm">
            {segments.map((seg) => (
              <li className="flex items-center justify-between gap-2" key={seg.key}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: seg.color }} />
                  <span className="truncate font-medium text-slate-700">{seg.label}</span>
                </div>
                <span className="shrink-0 text-xs font-semibold text-slate-500 tabular-nums">
                  {seg.value} ({seg.percentage}%)
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
