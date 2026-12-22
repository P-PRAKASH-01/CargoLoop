import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import StatusBadge from "./StatusBadge.jsx";

const VIEW_W = 860;
const VIEW_H = 420;
const PAD = 64;

const ROUTE_COLORS = {
  in_progress: "#f97316",
  in_transit: "#f97316",
  out_for_delivery: "#6366f1",
  delayed: "#f59e0b",
  assigned: "#38bdf8",
  planned: "#94a3b8",
  picked_up: "#38bdf8",
  completed: "#10b981",
  delivered: "#10b981"
};

function computeBounds(routes) {
  const points = routes.flatMap((r) => [r.origin, r.destination]).filter(Boolean);
  if (points.length === 0) {
    return { minLat: 24, maxLat: 49, minLng: -125, maxLng: -68 };
  }
  let minLat = Math.min(...points.map((p) => p.lat));
  let maxLat = Math.max(...points.map((p) => p.lat));
  let minLng = Math.min(...points.map((p) => p.lng));
  let maxLng = Math.max(...points.map((p) => p.lng));

  const latSpan = Math.max(maxLat - minLat, 4);
  const lngSpan = Math.max(maxLng - minLng, 6);
  return {
    minLat: minLat - latSpan * 0.18,
    maxLat: maxLat + latSpan * 0.18,
    minLng: minLng - lngSpan * 0.18,
    maxLng: maxLng + lngSpan * 0.18
  };
}

function project(point, bounds) {
  const x = PAD + ((point.lng - bounds.minLng) / Math.max(bounds.maxLng - bounds.minLng, 0.01)) * (VIEW_W - PAD * 2);
  const y = PAD + ((bounds.maxLat - point.lat) / Math.max(bounds.maxLat - bounds.minLat, 0.01)) * (VIEW_H - PAD * 2);
  return { x, y };
}

function bezierPoint(p0, ctrl, p1, t) {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * ctrl.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * ctrl.y + t * t * p1.y
  };
}

export default function RouteMap({ routes = [], loading = false }) {
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);

  const filteredRoutes = useMemo(() => {
    if (filter === "all") return routes;
    if (filter === "late") return routes.filter((r) => r.isLate || r.status === "delayed");
    if (filter === "active") return routes.filter((r) => ["in_progress", "in_transit", "out_for_delivery", "picked_up"].includes(r.status));
    if (filter === "planned") return routes.filter((r) => ["planned", "assigned"].includes(r.status));
    return routes;
  }, [filter, routes]);

  const bounds = useMemo(() => computeBounds(filteredRoutes), [filteredRoutes]);

  const projected = useMemo(() => {
    return filteredRoutes.map((route, idx) => {
      const start = project(route.origin, bounds);
      const end = project(route.destination, bounds);
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const curveOffset = ((idx % 2 === 0 ? -1 : 1) * Math.min(48, Math.hypot(dx, dy) * 0.22));
      const ctrl = {
        x: (start.x + end.x) / 2 - dy * 0.12,
        y: (start.y + end.y) / 2 + curveOffset
      };
      const truckPos = bezierPoint(start, ctrl, end, Math.max(0.04, Math.min(0.96, route.progress ?? 0.5)));
      const color = route.isLate ? "#ef4444" : (ROUTE_COLORS[route.status] || "#f97316");
      return { ...route, start, end, ctrl, truckPos, color };
    });
  }, [bounds, filteredRoutes]);

  const selected = projected.find((r) => r.id === selectedId) || projected[0] || null;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-[#0b1324] text-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-400">
            Estimated Corridor Position (from milestones — not live GPS)
          </p>
          <h2 className="mt-0.5 text-lg font-semibold text-white">
            Active Fleet & Shipment Routes ({filteredRoutes.length})
          </h2>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            ["all", "All"],
            ["active", "On Route"],
            ["late", "Late / Delayed"],
            ["planned", "Assigned"]
          ].map(([key, label]) => (
            <button
              key={key}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filter === key
                  ? "bg-orange-600 text-white"
                  : "bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
              onClick={() => setFilter(key)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_320px]">
        <div className="relative min-h-[340px] bg-[#091020]">
          {loading ? (
            <div className="grid h-[400px] place-items-center text-sm text-slate-400">
              Loading route corridors…
            </div>
          ) : projected.length === 0 ? (
            <div className="grid h-[400px] place-items-center px-6 text-center text-sm text-slate-400">
              No active dispatches or transit routes match this filter.
            </div>
          ) : (
            <svg className="h-[400px] w-full select-none" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
              <defs>
                <pattern id="mapGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width={VIEW_W} height={VIEW_H} fill="url(#mapGrid)" />

              {projected.map((route) => {
                const isSelected = selected?.id === route.id;
                const d = `M ${route.start.x} ${route.start.y} Q ${route.ctrl.x} ${route.ctrl.y} ${route.end.x} ${route.end.y}`;
                return (
                  <g
                    key={route.id}
                    className="cursor-pointer"
                    onClick={() => setSelectedId(route.id)}
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke={route.color}
                      strokeOpacity={isSelected ? 0.95 : 0.45}
                      strokeWidth={isSelected ? 3.5 : 2}
                      strokeDasharray={route.status === "assigned" || route.status === "planned" ? "6 6" : undefined}
                    />
                    <circle cx={route.start.x} cy={route.start.y} r="5" fill="#0f172a" stroke="#94a3b8" strokeWidth="2" />
                    <circle cx={route.end.x} cy={route.end.y} r="5.5" fill="#0f172a" stroke={route.color} strokeWidth="2.5" />

                    <text x={route.start.x} y={route.start.y - 10} textAnchor="middle" fill="#cbd5e1" fontSize="10" fontWeight="600">
                      {route.origin.name}
                    </text>
                    <text x={route.end.x} y={route.end.y - 10} textAnchor="middle" fill="#f8fafc" fontSize="10" fontWeight="700">
                      {route.destination.name}
                    </text>

                    <g transform={`translate(${route.truckPos.x}, ${route.truckPos.y})`}>
                      {isSelected && (
                        <circle r="18" fill={route.color} fillOpacity="0.22" />
                      )}
                      <circle r="11" fill={route.color} stroke="#0b1324" strokeWidth="2.5" />
                      <text textAnchor="middle" dy="3.5" fill="#ffffff" fontSize="10" fontWeight="800">
                        {route.vehicle ? "T" : "S"}
                      </text>
                    </g>
                  </g>
                );
              })}
            </svg>
          )}
          <p className="border-t border-white/10 bg-[#0b1324]/90 px-4 py-2 text-[11px] text-slate-400">
            Positions reflect milestone-derived corridor progress between verified origin and destination hubs.
          </p>
        </div>

        <aside className="flex flex-col justify-between border-t border-white/10 bg-[#0f172a] p-5 lg:border-l lg:border-t-0">
          {selected ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-semibold text-orange-400">{selected.code}</p>
                  <h3 className="mt-1 text-base font-semibold text-white">{selected.routeLabel}</h3>
                </div>
                <StatusBadge value={selected.isLate ? "delayed" : selected.status} />
              </div>

              <div className="space-y-2.5 rounded-xl bg-white/5 p-3.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Starting hub</span>
                  <span className="font-medium text-slate-100">{selected.origin.name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Destination hub</span>
                  <span className="font-medium text-slate-100">{selected.destination.name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Last checkpoint</span>
                  <span className="font-medium text-orange-300">{selected.lastCheckpoint}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Corridor progress</span>
                  <span className="font-semibold text-white tabular-nums">{Math.round((selected.progress || 0) * 100)}%</span>
                </div>
                {selected.vehicle && (
                  <div className="flex justify-between gap-2 border-t border-white/10 pt-2">
                    <span className="text-slate-400">Truck / Unit</span>
                    <span className="font-mono font-semibold text-white">{selected.vehicle.unitCode} ({selected.vehicle.licensePlate})</span>
                  </div>
                )}
                {selected.driver && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Driver</span>
                    <span className="font-medium text-slate-100">{selected.driver.fullName}</span>
                  </div>
                )}
              </div>

              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Linked Shipments ({selected.shipments?.length || 0})
                </p>
                <div className="space-y-1.5">
                  {(selected.shipments || []).map((s) => (
                    <Link
                      className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-xs hover:bg-white/10"
                      key={s.id}
                      to={`/shipments/${s.id}`}
                    >
                      <span className="font-mono font-semibold text-orange-300">{s.trackingNumber}</span>
                      <StatusBadge value={s.status} />
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-400">Select a truck or corridor on the map to inspect details.</p>
          )}

          <div className="mt-5 flex flex-wrap gap-3 border-t border-white/10 pt-3 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-500" /> On Route</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-400" /> Assigned</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" /> Late/Delayed</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Completed</span>
          </div>
        </aside>
      </div>
    </section>
  );
}
