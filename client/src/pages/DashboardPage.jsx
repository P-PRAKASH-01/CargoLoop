import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";
import { formatShipmentDate } from "../shipments/shipmentUtils.js";

export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    apiRequest("/dashboard", { signal: controller.signal })
      .then((data) => {
        if (active) setStats(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const ct = stats?.controlTower;
  const kpis = [
    { label: "Active shipments", value: stats?.activeShipments, note: `${stats?.totalShipments ?? 0} total registered`, accent: "border-l-slate-800" },
    { label: "Delayed / Overdue", value: stats?.delayedShipments, note: `${ct?.overdueShipments ?? 0} past expected date`, accent: "border-l-amber-500" },
    { label: "Open exceptions", value: stats?.openExceptions, note: `${stats?.resolvedExceptions ?? 0} resolved`, accent: "border-l-rose-600" },
    { label: "Active dispatches", value: ct?.activeDispatches, note: `${ct?.unassignedShipments ?? 0} unassigned shipments`, accent: "border-l-orange-500" },
    { label: "Fleet available", value: ct ? `${ct.availableVehicles}/${ct.totalVehicles}` : undefined, note: `${ct?.availableDrivers ?? 0} drivers ready`, accent: "border-l-emerald-600" },
    { label: "Delivered today", value: ct?.deliveredToday, note: "UTC daily completions", accent: "border-l-blue-600" }
  ];

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Control Tower"
        title="Logistics Command Center"
        subtitle="Live database-backed overview of shipments, fleet readiness, and active exceptions."
        actions={
          <>
            <Link className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" to="/operations">
              Live operations
            </Link>
            <Link className="rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700" to="/dispatch">
              Dispatch board
            </Link>
          </>
        }
      />

      <AlertBanner variant="error">{error}</AlertBanner>

      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <span className="px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Quick actions</span>
        {user.role === "admin" && (
          <>
            <Link className="rounded-lg bg-[#0f172a] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800" to="/shipments/new">
              + Register shipment
            </Link>
            <Link className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" to="/orders">
              + New order
            </Link>
          </>
        )}
        <Link className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" to="/exceptions/new">
          + Report exception
        </Link>
        <Link className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" to="/track">
          Public tracker ↗
        </Link>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((card) => (
          <article className={`rounded-2xl border border-slate-200 border-l-4 ${card.accent} bg-white p-4 shadow-sm`} key={card.label}>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{card.label}</p>
            <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              {loading ? <span className="inline-block h-8 w-12 animate-pulse rounded bg-slate-100" /> : card.value ?? "—"}
            </p>
            <p className="mt-1 text-xs text-slate-400">{card.note}</p>
          </article>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-orange-600">Attention required</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">At-risk & delayed shipments</h2>
            </div>
            <Link className="text-xs font-semibold text-orange-700 hover:text-orange-900" to="/shipments">
              View all →
            </Link>
          </div>
          {loading ? (
            <div className="mt-4 h-32 animate-pulse rounded-xl bg-slate-50" />
          ) : (ct?.atRiskQueue || []).length === 0 ? (
            <p className="mt-5 text-sm text-slate-500">No delayed or overdue shipments in the queue.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {ct.atRiskQueue.map((item) => (
                <li className="flex items-center justify-between gap-3 py-3 text-sm" key={item._id}>
                  <div className="min-w-0">
                    <Link className="font-mono text-xs font-semibold text-orange-700 hover:text-orange-900" to={`/shipments/${item._id}`}>
                      {item.trackingNumber}
                    </Link>
                    <p className="truncate text-xs text-slate-500">{item.origin} → {item.destination}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs text-slate-400">{formatShipmentDate(item.expectedDelivery)}</span>
                    <StatusBadge value={item.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-orange-600">Activity stream</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">Recent operational events</h2>
            </div>
            <Link className="text-xs font-semibold text-orange-700 hover:text-orange-900" to="/exceptions">
              Exception queue →
            </Link>
          </div>
          {loading ? (
            <div className="mt-4 h-32 animate-pulse rounded-xl bg-slate-50" />
          ) : (ct?.recentActivity || []).length === 0 ? (
            <p className="mt-5 text-sm text-slate-500">No operational events recorded yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {ct.recentActivity.map((entry) => (
                <li className="py-3 text-sm" key={entry._id}>
                  <p className="font-medium text-slate-800">{entry.summary}</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {entry.actor?.name || "System"} · {new Date(entry.occurredAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
