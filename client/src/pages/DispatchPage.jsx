import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import RouteMap from "../components/ui/RouteMap.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";

export default function DispatchPage() {
  const { user } = useAuth();
  const [dispatches, setDispatches] = useState([]);
  const [mapRoutes, setMapRoutes] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [shipments, setShipments] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    vehicleId: "",
    driverId: "",
    shipmentIds: [],
    routeLabel: "",
    plannedDeparture: new Date().toISOString().slice(0, 10)
  });

  const loadBoard = useCallback(async (signal) => {
    const params = new URLSearchParams({ limit: "50" });
    if (statusFilter) params.set("status", statusFilter);
    const [dData, vData, drData, sData, mData] = await Promise.all([
      apiRequest(`/dispatches?${params}`, { signal }),
      apiRequest("/fleet/vehicles?limit=100&status=available", { signal }),
      apiRequest("/fleet/drivers?limit=100&status=available", { signal }),
      apiRequest("/shipments?limit=100", { signal }),
      apiRequest("/fleet/map", { signal })
    ]);
    setDispatches(dData.dispatches);
    setMapRoutes((mData.routes || []).filter((r) => r.kind === "dispatch"));
    setVehicles(vData.vehicles);
    setDrivers(drData.drivers);
    setShipments(
      sData.shipments.filter((s) => !s.dispatch && !["delivered", "cancelled"].includes(s.status))
    );
  }, [statusFilter]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    loadBoard(controller.signal)
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [loadBoard]);

  function toggleShipment(id) {
    setForm((current) => ({
      ...current,
      shipmentIds: current.shipmentIds.includes(id)
        ? current.shipmentIds.filter((item) => item !== id)
        : [...current.shipmentIds, id]
    }));
  }

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/dispatches", {
        method: "POST",
        body: {
          ...form,
          plannedDeparture: `${form.plannedDeparture}T08:00:00.000Z`
        }
      });
      setForm({
        vehicleId: "",
        driverId: "",
        shipmentIds: [],
        routeLabel: "",
        plannedDeparture: new Date().toISOString().slice(0, 10)
      });
      setShowCreate(false);
      setNotice("Dispatch run created and assigned.");
      await loadBoard();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function transitionStatus(dispatchId, status) {
    setError("");
    setNotice("");
    try {
      await apiRequest(`/dispatches/${dispatchId}/status`, { method: "POST", body: { status } });
      setNotice(`Dispatch updated to ${status.replace("_", " ")}.`);
      await loadBoard();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Dispatch Board"
        subtitle="Assign available vehicles and drivers to active shipments."
        actions={
          user.role === "admin" && (
            <button
              className="rounded-lg bg-[#0f172a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              onClick={() => setShowCreate((v) => !v)}
              type="button"
            >
              {showCreate ? "Close planner" : "Plan dispatch"}
            </button>
          )
        }
      />

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{notice}</AlertBanner>

      <RouteMap loading={loading} routes={mapRoutes} />

      {showCreate && user.role === "admin" && (
        <form className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" onSubmit={handleCreate}>
          <div className="grid gap-4 md:grid-cols-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Available vehicle</span>
              <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" required value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                <option value="">Select vehicle</option>
                {vehicles.map((v) => <option key={v._id} value={v._id}>{v.unitCode} · {v.type} ({v.capacityKg}kg)</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Available driver</span>
              <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" required value={form.driverId} onChange={(e) => setForm({ ...form, driverId: e.target.value })}>
                <option value="">Select driver</option>
                {drivers.map((d) => <option key={d._id} value={d._id}>{d.fullName} ({d.employeeCode})</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Route label</span>
              <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="e.g. West Corridor Run A" required value={form.routeLabel} onChange={(e) => setForm({ ...form, routeLabel: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Planned departure</span>
              <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" type="date" required value={form.plannedDeparture} onChange={(e) => setForm({ ...form, plannedDeparture: e.target.value })} />
            </label>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-600">Unassigned shipments ({shipments.length})</p>
            {shipments.length === 0 ? (
              <p className="text-xs text-slate-500">No unassigned active shipments available.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {shipments.map((s) => (
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-xs hover:bg-slate-50" key={s._id}>
                    <input checked={form.shipmentIds.includes(s._id)} onChange={() => toggleShipment(s._id)} type="checkbox" />
                    <span className="font-mono font-semibold">{s.trackingNumber}</span>
                    <span className="truncate text-slate-500">{s.origin} → {s.destination}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="flex justify-end">
            <button className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60" disabled={saving || form.shipmentIds.length === 0} type="submit">
              {saving ? "Dispatching…" : "Create dispatch"}
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center justify-between">
        <select className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All dispatch statuses</option>
          {["planned", "assigned", "in_progress", "completed", "cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        {loading && <span className="text-xs text-slate-400">Refreshing…</span>}
      </div>

      <section className="grid gap-4 lg:grid-cols-2">
        {!loading && dispatches.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 lg:col-span-2">
            No dispatches found.
          </div>
        )}
        {dispatches.map((d) => (
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" key={d._id}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-semibold text-orange-600">{d.dispatchCode}</p>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">{d.routeLabel}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {d.vehicle?.unitCode || "—"} · Driver: {d.driver?.fullName || "—"}
                </p>
              </div>
              <StatusBadge value={d.status} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {(d.shipments || []).map((s) => (
                <Link className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-700 hover:bg-orange-50 hover:text-orange-800" key={s._id} to={`/shipments/${s._id}`}>
                  {s.trackingNumber}
                </Link>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <span className="text-xs text-slate-400">
                Planned {new Date(d.plannedDeparture).toLocaleDateString()}
              </span>
              <div className="flex gap-2">
                {["planned", "assigned"].includes(d.status) && (
                  <>
                    <button className="rounded-md bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700" onClick={() => transitionStatus(d._id, "in_progress")} type="button">
                      Start run
                    </button>
                    <button className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" onClick={() => transitionStatus(d._id, "cancelled")} type="button">
                      Cancel
                    </button>
                  </>
                )}
                {d.status === "in_progress" && (
                  <button className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700" onClick={() => transitionStatus(d._id, "completed")} type="button">
                    Complete run
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
