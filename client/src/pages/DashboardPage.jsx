import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../lib/api.js";

const cards = [
  { key: "totalShipments", label: "Total shipments", note: "Registered consignments", color: "bg-slate-900", mark: "S" },
  { key: "activeShipments", label: "Active shipments", note: "Currently in progress", color: "bg-blue-600", mark: "A" },
  { key: "delayedShipments", label: "Delayed shipments", note: "Need delivery attention", color: "bg-amber-500", mark: "!" },
  { key: "openExceptions", label: "Open exceptions", note: "Require investigation", color: "bg-rose-600", mark: "E" },
  { key: "resolvedExceptions", label: "Resolved exceptions", note: "Resolution recorded", color: "bg-emerald-600", mark: "✓" }
];

export default function DashboardPage() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest("/dashboard")
      .then((data) => {
        if (active) setStats(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Operations overview</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Good to see you</h1>
          <p className="mt-1 text-sm text-slate-500">A live view of shipment movement and exception resolution.</p>
        </div>
        <div className="flex gap-2">
          <Link className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" to="/exceptions">Review exceptions</Link>
          <Link className="rounded-lg bg-[#122138] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1b304d]" to="/shipments">View shipments</Link>
        </div>
      </div>

      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((card) => (
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" key={card.key}>
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-medium text-slate-500">{card.label}</p>
              <span className={`grid h-8 w-8 place-items-center rounded-lg text-xs font-bold text-white ${card.color}`} aria-hidden="true">{card.mark}</span>
            </div>
            <p className="mt-5 text-3xl font-semibold tracking-tight text-slate-900">
              {loading ? <span className="inline-block h-9 w-12 animate-pulse rounded bg-slate-100" /> : stats?.[card.key] ?? "—"}
            </p>
            <p className="mt-1 text-xs text-slate-400">{card.note}</p>
          </article>
        ))}
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Keep operations moving</p>
          <h2 className="mt-2 text-xl font-semibold text-slate-900">Respond to exceptions early</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
            Review the open queue, document investigations, and keep every corrective action attached to its shipment history.
          </p>
          <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-cyan-800 hover:text-cyan-950" to="/exceptions">
            Open exception queue <span aria-hidden="true">→</span>
          </Link>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-[#101c2d] p-6 text-white shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-300">Reporting</p>
          <h2 className="mt-2 text-xl font-semibold">Understand delivery performance</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">Compare shipment status, exception types, and average time to resolve.</p>
          <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-cyan-300 hover:text-cyan-100" to="/reports">
            View reports <span aria-hidden="true">→</span>
          </Link>
        </article>
      </section>
    </div>
  );
}
