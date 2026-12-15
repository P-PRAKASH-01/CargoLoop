import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import {
  formatShipmentDate,
  formatShipmentStatus,
  SHIPMENT_TRANSITIONS
} from "../shipments/shipmentUtils.js";

export default function ShipmentDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [shipment, setShipment] = useState(null);
  const [status, setStatus] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadShipment = useCallback(async () => {
    const { shipment: result } = await apiRequest(`/shipments/${id}`);
    setShipment(result);
  }, [id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    apiRequest(`/shipments/${id}`)
      .then(({ shipment: result }) => {
        if (active) setShipment(result);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [id]);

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
    </div>
  );
}
