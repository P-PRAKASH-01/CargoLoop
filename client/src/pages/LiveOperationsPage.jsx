import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import LiveFleetMap from "../components/ui/LiveFleetMap.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import RouteMap from "../components/ui/RouteMap.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";
import { connectTelemetrySocket } from "../lib/socket.js";
import { formatShipmentDate, SHIPMENT_TRANSITIONS } from "../shipments/shipmentUtils.js";

export default function LiveOperationsPage() {
  const [shipments, setShipments] = useState([]);
  const [dispatches, setDispatches] = useState([]);
  const [mapRoutes, setMapRoutes] = useState([]);
  const [liveVehicles, setLiveVehicles] = useState([]);
  const [geofenceEvents, setGeofenceEvents] = useState([]);
  const [socketConnected, setSocketConnected] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [nextStatus, setNextStatus] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");

  const loadLive = useCallback(async (signal) => {
    const [sData, dData, mData, nData, vData, gData] = await Promise.all([
      apiRequest("/shipments?status=picked_up,in_transit,out_for_delivery,delayed&limit=50", { signal }),
      apiRequest("/dispatches?status=in_progress&limit=20", { signal }),
      apiRequest("/fleet/map", { signal }),
      apiRequest("/notifications", { signal }),
      apiRequest("/telemetry/vehicles", { signal }),
      apiRequest("/telemetry/geofences/events?limit=10", { signal })
    ]);
    setShipments(sData.shipments);
    setDispatches(dData.dispatches);
    setMapRoutes(mData.routes || []);
    setAlerts(nData.notifications || []);
    setLiveVehicles(vData.vehicles || []);
    setGeofenceEvents(gData.events || []);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    loadLive(controller.signal)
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
  }, [loadLive]);

  useEffect(() => {
    return connectTelemetrySocket({
      onConnect: () => setSocketConnected(true),
      onDisconnect: () => setSocketConnected(false),
      onVehicleLocation: (update) => {
        setLiveVehicles((prev) => {
          const nextVehicle = {
            _id: update.vehicleId,
            unitCode: update.unitCode,
            licensePlate: update.licensePlate,
            status: update.status,
            gpsDeviceId: update.gpsDeviceId,
            lastLocation: { type: "Point", coordinates: [update.longitude, update.latitude] },
            lastSpeedKmh: update.speedKmh,
            lastHeading: update.heading,
            ignition: update.ignition,
            positionSource: update.positionSource || "live_gps",
            isStale: Boolean(update.isStale),
            lastTelemetryAt: update.recordedAt
          };
          const index = prev.findIndex((v) => v._id === update.vehicleId);
          if (index === -1) return [nextVehicle, ...prev];
          const copy = [...prev];
          copy[index] = { ...copy[index], ...nextVehicle };
          return copy;
        });
      },
      onGeofenceEntered: (event) => {
        setNotice(
          `Vehicle ${event.unitCode} entered destination geofence for ${event.trackingNumber} (${event.distanceMeters}m).`
        );
        loadLive().catch(() => {});
      }
    });
  }, [loadLive]);

  async function recordQuickMilestone(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiRequest(`/shipments/${activeId}/milestones`, {
        method: "POST",
        body: {
          status: nextStatus,
          description,
          ...(location.trim() ? { location: location.trim() } : {})
        }
      });
      setActiveId(null);
      setNextStatus("");
      setLocation("");
      setDescription("");
      setNotice("Milestone recorded.");
      await loadLive();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Live Operations"
        subtitle="Active transit shipments and in-progress dispatch runs backed by live operational milestones."
      />

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{notice}</AlertBanner>

      <LiveFleetMap
        vehicles={liveVehicles}
        shipments={shipments}
        socketConnected={socketConnected}
      />

      <RouteMap loading={loading} routes={mapRoutes} />

      {geofenceEvents.length > 0 && (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-sm">
          <h2 className="text-sm font-bold uppercase tracking-wider text-emerald-800">
            Recent Geofence Arrivals ({geofenceEvents.length})
          </h2>
          <div className="mt-3 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {geofenceEvents.slice(0, 6).map((evt) => (
              <div
                key={evt._id}
                className="rounded-xl border border-emerald-200 bg-white p-3.5 text-xs shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-emerald-700">
                    {evt.shipment?.trackingNumber || "Shipment"}
                  </span>
                  <span className="text-slate-400">
                    {new Date(evt.occurredAt).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-1 font-medium text-slate-900">
                  {evt.vehicle?.unitCode || "Vehicle"} arrived ({evt.distanceMeters}m)
                </p>
                <p className="text-slate-500">{evt.shipment?.destination || ""}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {alerts.length > 0 && (
        <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-rose-800">
              Late Shipment & Operational Alerts ({alerts.length})
            </h2>
          </div>
          <div className="mt-3 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {alerts.slice(0, 6).map((alert) => (
              <Link
                className="rounded-xl border border-rose-200/80 bg-white p-3.5 shadow-sm transition hover:border-orange-300"
                key={alert.id}
                to={alert.link}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${alert.severity === "critical" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                    {alert.severity}
                  </span>
                  <span className="text-[11px] text-slate-400">{new Date(alert.occurredAt).toLocaleDateString()}</span>
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-900">{alert.title}</p>
                <p className="mt-0.5 truncate text-[11px] text-slate-500">{alert.detail}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">In-progress dispatches ({dispatches.length})</h2>
        {dispatches.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No dispatches are currently on the road.</p>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {dispatches.map((d) => (
              <div className="rounded-xl border border-slate-200 p-4" key={d._id}>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-orange-600">{d.dispatchCode}</span>
                  <StatusBadge value={d.status} />
                </div>
                <p className="mt-2 font-semibold text-slate-900">{d.routeLabel}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {d.vehicle?.unitCode || "—"} · {d.driver?.fullName || "—"} · {d.shipments?.length || 0} shipment(s)
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Active transit shipments ({shipments.length})</h2>
          {loading && <span className="text-xs text-slate-400">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Tracking #</th>
                <th className="px-5 py-3">Route</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Expected</th>
                <th className="px-5 py-3 text-right">Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loading && shipments.length === 0 && (
                <tr><td className="px-5 py-10 text-center text-slate-500" colSpan="5">No active transit shipments.</td></tr>
              )}
              {shipments.map((s) => (
                <tr key={s._id}>
                  <td className="px-5 py-4">
                    <Link className="font-mono text-xs font-semibold text-orange-700 hover:text-orange-900" to={`/shipments/${s._id}`}>
                      {s.trackingNumber}
                    </Link>
                  </td>
                  <td className="px-5 py-4 text-slate-600">{s.origin} → {s.destination}</td>
                  <td className="px-5 py-4"><StatusBadge value={s.status} /></td>
                  <td className="px-5 py-4 text-slate-500">{formatShipmentDate(s.expectedDelivery)}</td>
                  <td className="px-5 py-4 text-right">
                    <button
                      className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      onClick={() => {
                        setActiveId(s._id);
                        setNextStatus((SHIPMENT_TRANSITIONS[s.status] || [])[0] || "");
                      }}
                      type="button"
                    >
                      Record milestone
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {activeId && (
        <form className="grid gap-3 rounded-2xl border border-orange-200 bg-orange-50/40 p-5 md:grid-cols-4" onSubmit={recordQuickMilestone}>
          <select className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" required value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
            {(SHIPMENT_TRANSITIONS[shipments.find((x) => x._id === activeId)?.status] || []).map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
          <input className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" placeholder="Location (optional)" value={location} onChange={(e) => setLocation(e.target.value)} />
          <input className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" placeholder="Milestone description" required value={description} onChange={(e) => setDescription(e.target.value)} />
          <div className="flex gap-2">
            <button className="flex-1 rounded-lg bg-orange-600 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-700" type="submit">Save</button>
            <button className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600" onClick={() => setActiveId(null)} type="button">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
