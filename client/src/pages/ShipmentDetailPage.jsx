import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import ShipmentRouteMap from "../components/ui/ShipmentRouteMap.jsx";
import ShipmentStepper from "../components/ui/ShipmentStepper.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";
import { connectTelemetrySocket } from "../lib/socket.js";
import {
  formatShipmentDate,
  formatShipmentStatus,
  SHIPMENT_TRANSITIONS
} from "../shipments/shipmentUtils.js";

export default function ShipmentDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [shipment, setShipment] = useState(null);
  const [pod, setPod] = useState(null);
  const [status, setStatus] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [podRecipient, setPodRecipient] = useState("");
  const [podCondition, setPodCondition] = useState("intact");
  const [podLocation, setPodLocation] = useState("");
  const [podSignatureRef, setPodSignatureRef] = useState("");
  const [podNotes, setPodNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [liveVehicle, setLiveVehicle] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadShipment = useCallback(async () => {
    const [{ shipment: result }, podResult] = await Promise.all([
      apiRequest(`/shipments/${id}`),
      apiRequest(`/shipments/${id}/pod`)
    ]);
    setShipment(result);
    setPod(podResult.pod);
  }, [id]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      apiRequest(`/shipments/${id}`, { signal: controller.signal }),
      apiRequest(`/shipments/${id}/pod`, { signal: controller.signal })
    ])
      .then(([{ shipment: result }, podResult]) => {
        if (active) {
          setShipment(result);
          setPod(podResult.pod);
        }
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
  }, [id]);

  const assignedVehicleId = shipment?.dispatch?.vehicle?._id || null;

  useEffect(() => {
    setLiveVehicle(shipment?.dispatch?.vehicle || null);
  }, [shipment?.dispatch?.vehicle]);

  useEffect(() => {
    if (!assignedVehicleId) {
      setSocketConnected(false);
      return undefined;
    }
    return connectTelemetrySocket({
      onConnect: () => setSocketConnected(true),
      onDisconnect: () => setSocketConnected(false),
      onVehicleLocation: (update) => {
        if (update.vehicleId !== assignedVehicleId) return;
        setLiveVehicle((prev) => ({
          ...(prev || {}),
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
        }));
      }
    });
  }, [assignedVehicleId]);

  const availableStatuses = shipment ? SHIPMENT_TRANSITIONS[shipment.status] || [] : [];
  const timeline = shipment
    ? [...shipment.milestones].sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt))
    : [];

  async function handleMilestoneSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/shipments/${id}/milestones`, {
        method: "POST",
        body: { status, description, ...(location.trim() ? { location: location.trim() } : {}) }
      });
      await loadShipment();
      setStatus("");
      setDescription("");
      setLocation("");
      setNotice("Tracking milestone recorded.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePodSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/shipments/${id}/pod`, {
        method: "POST",
        body: {
          recipientName: podRecipient,
          condition: podCondition,
          ...(podLocation.trim() ? { deliveryLocation: podLocation.trim() } : {}),
          ...(podSignatureRef.trim() ? { signatureRef: podSignatureRef.trim() } : {}),
          ...(podNotes.trim() ? { notes: podNotes.trim() } : {})
        }
      });
      await loadShipment();
      setNotice("Proof of Delivery recorded.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <p className="py-12 text-center text-sm text-slate-500">Loading shipment…</p>;
  if (error && !shipment) {
    return (
      <div className="space-y-4">
        <Link className="text-sm font-medium text-cyan-800" to="/shipments">← Shipments</Link>
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>
      </div>
    );
  }
  if (!shipment) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <Link className="text-sm font-medium text-cyan-800 hover:text-cyan-950" to="/shipments">← All shipments</Link>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Shipment details</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{shipment.trackingNumber}</h1>
          <p className="mt-1 text-sm text-slate-500">{shipment.origin} <span className="mx-1">→</span> {shipment.destination}</p>
        </div>
        {user.role === "admin" && (
          <Link className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-center text-sm font-semibold text-slate-700 hover:bg-slate-50" to={`/shipments/${id}/edit`}>Edit shipment</Link>
        )}
      </div>

      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}

      <ShipmentStepper status={shipment.status} />

      <ShipmentRouteMap
        shipment={shipment}
        liveVehicle={liveVehicle}
        socketConnected={socketConnected}
        canEditShipment={user.role === "admin"}
        onShipmentUpdated={loadShipment}
      />

      {(shipment.customer || shipment.order || shipment.dispatch) && (
        <section className="grid gap-4 sm:grid-cols-3">
          {shipment.customer && (
            <Link className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-orange-300" to={`/customers/${shipment.customer._id}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Customer Account</p>
              <p className="mt-1 font-semibold text-slate-900">{shipment.customer.companyName}</p>
              <p className="mt-0.5 font-mono text-xs text-orange-700">{shipment.customer.customerCode}</p>
            </Link>
          )}
          {shipment.order && (
            <Link className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-orange-300" to={`/orders/${shipment.order._id}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Fulfillment Order</p>
              <p className="mt-1 font-mono font-semibold text-slate-900">{shipment.order.orderNumber}</p>
              <p className="mt-0.5 text-xs text-slate-500 capitalize">{shipment.order.status.replace("_", " ")}</p>
            </Link>
          )}
          {shipment.dispatch && (
            <Link className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-orange-300" to="/dispatch">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Assigned Dispatch</p>
              <p className="mt-1 font-mono font-semibold text-slate-900">{shipment.dispatch.dispatchCode}</p>
              <p className="mt-0.5 text-xs text-slate-500">{shipment.dispatch.routeLabel}</p>
            </Link>
          )}
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Current status", formatShipmentStatus(shipment.status)],
          ["Sender", shipment.senderName],
          ["Recipient", shipment.recipientName],
          ["Expected delivery", formatShipmentDate(shipment.expectedDelivery)]
        ].map(([label, value]) => (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" key={label}>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-2 truncate text-base font-semibold text-slate-800">{value}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <div className="mb-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Tracking history</p>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">Shipment milestones</h2>
          </div>
          {timeline.length === 0 ? (
            <p className="text-sm text-slate-500">No tracking events have been recorded.</p>
          ) : (
            <ol className="space-y-0">
              {timeline.map((milestone, index) => (
                <li className="relative flex gap-4 pb-7 last:pb-0" key={milestone._id || `${milestone.status}-${milestone.occurredAt}`}>
                  {index !== timeline.length - 1 && <span className="absolute left-[13px] top-7 h-full w-px bg-slate-200" />}
                  <span className={`relative mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${index === timeline.length - 1 ? "bg-cyan-100 text-cyan-800" : "bg-slate-100 text-slate-500"}`}>
                    <span className="h-2 w-2 rounded-full bg-current" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-slate-800">{formatShipmentStatus(milestone.status)}</p>
                      <time className="text-xs text-slate-400" dateTime={milestone.occurredAt}>{formatShipmentDate(milestone.occurredAt)}</time>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{milestone.description}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {[milestone.location, milestone.recordedBy?.name].filter(Boolean).join(" · ") || "CargoLoop operations"}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Update tracking</p>
          <h2 className="mt-2 text-xl font-semibold text-slate-900">Record a milestone</h2>
          <p className="mt-1 text-sm text-slate-500">Events are added to the shipment history and cannot be edited or removed.</p>
          {availableStatuses.length === 0 ? (
            <p className="mt-6 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">This shipment is in a terminal status and has no further transitions.</p>
          ) : (
            <form className="mt-6 space-y-4" onSubmit={handleMilestoneSubmit}>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-700">New status</span>
                <select className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" onChange={(event) => setStatus(event.target.value)} required value={status}>
                  <option value="">Select a transition</option>
                  {availableStatuses.map((item) => <option key={item} value={item}>{formatShipmentStatus(item)}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-700">Event description</span>
                <textarea className="w-full resize-y rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" maxLength={500} onChange={(event) => setDescription(event.target.value)} required rows={3} value={description} />
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-700">Location <span className="font-normal text-slate-400">(optional)</span></span>
                <input className="w-full rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" maxLength={120} onChange={(event) => setLocation(event.target.value)} value={location} />
              </label>
              <button className="w-full rounded-lg bg-[#122138] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1b304d] disabled:cursor-wait disabled:opacity-60" disabled={submitting || !status} type="submit">
                {submitting ? "Saving event…" : "Add tracking event"}
              </button>
            </form>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-orange-600">Delivery verification</p>
            <h2 className="mt-1 text-xl font-semibold text-slate-900">Proof of Delivery (POD)</h2>
          </div>
          {pod && <StatusBadge value={pod.condition} />}
        </div>

        {pod ? (
          <div className="mt-4 space-y-3 text-sm text-slate-700">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-400">Received by</p>
                <p className="font-semibold">{pod.recipientName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Delivered at</p>
                <p className="font-semibold">{formatShipmentDate(pod.deliveredAt)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Signature / Ref</p>
                <p className="font-mono text-xs">{pod.signatureRef || "—"}</p>
              </div>
            </div>
            {pod.notes && <p className="rounded-lg bg-slate-50 p-3 text-slate-600">{pod.notes}</p>}
            {pod.condition !== "intact" && (
              <Link className="inline-flex rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700" to="/exceptions/new">
                Report {pod.condition} delivery exception →
              </Link>
            )}
          </div>
        ) : ["in_transit", "out_for_delivery", "delayed", "delivered"].includes(shipment.status) ? (
          <form className="mt-5 grid gap-4 md:grid-cols-2" onSubmit={handlePodSubmit}>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Recipient name</span>
              <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" required value={podRecipient} onChange={(e) => setPodRecipient(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Delivery condition</span>
              <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={podCondition} onChange={(e) => setPodCondition(e.target.value)}>
                <option value="intact">Intact</option>
                <option value="partial">Partial</option>
                <option value="damaged">Damaged</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Delivery location</span>
              <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={podLocation} onChange={(e) => setPodLocation(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Signature / confirmation ref</span>
              <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={podSignatureRef} onChange={(e) => setPodSignatureRef(e.target.value)} />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Delivery notes</span>
              <textarea className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" rows={2} value={podNotes} onChange={(e) => setPodNotes(e.target.value)} />
            </label>
            <div className="md:col-span-2">
              <button className="rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60" disabled={submitting} type="submit">
                {submitting ? "Recording…" : "Record Proof of Delivery"}
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-4 text-sm text-slate-500">Proof of Delivery becomes available once the shipment is in transit or out for delivery.</p>
        )}
      </section>
    </div>
  );
}
