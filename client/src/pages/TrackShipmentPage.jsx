import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import ShipmentStepper from "../components/ui/ShipmentStepper.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";
import { formatShipmentDate, formatShipmentStatus } from "../shipments/shipmentUtils.js";

export default function TrackShipmentPage() {
  const { trackingNumber: routeTracking } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [input, setInput] = useState(routeTracking || "");
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(Boolean(routeTracking));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!routeTracking) {
      setTracking(null);
      setLoading(false);
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    apiRequest(`/public/track/${encodeURIComponent(routeTracking)}`, { signal: controller.signal })
      .then((data) => {
        if (active) setTracking(data.tracking);
      })
      .catch((err) => {
        if (active) {
          setTracking(null);
          setError(err.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [routeTracking]);

  function handleSubmit(event) {
    event.preventDefault();
    const cleaned = input.trim().toUpperCase();
    if (!cleaned) return;
    navigate(`/track/${encodeURIComponent(cleaned)}`);
  }

  return (
    <div className="min-h-screen bg-[#f4f6f9] text-slate-900">
      <header className="bg-[#0f172a] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
          <Link className="flex items-center gap-3" to="/">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-orange-500 text-base font-black text-white">
              C
            </div>
            <span className="text-lg font-bold tracking-tight">CargoLoop</span>
          </Link>
          <div className="flex items-center gap-3">
            {user ? (
              <Link className="rounded-lg bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20" to="/">
                Control Tower →
              </Link>
            ) : (
              <Link className="rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700" to="/login">
                Operator Sign In
              </Link>
            )}
          </div>
        </div>

        <div className="mx-auto max-w-5xl px-5 pb-14 pt-8">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-orange-400">Public Shipment Tracker</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Track your consignment in real time
          </h1>
          <p className="mt-2 max-w-xl text-sm text-slate-300">
            Enter your CargoLoop tracking number (for example <span className="font-mono text-orange-300">CL-DEMO000001</span>) to view verified transit milestones.
          </p>

          <form className="mt-7 flex flex-col gap-3 sm:flex-row" onSubmit={handleSubmit}>
            <input
              aria-label="Tracking number"
              className="flex-1 rounded-xl border border-white/15 bg-white/10 px-4 py-3.5 font-mono text-sm uppercase text-white placeholder:text-slate-400 outline-none focus:border-orange-400 focus:bg-white/15"
              placeholder="Enter tracking number (e.g. CL-DEMO000001)"
              required
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button
              className="rounded-xl bg-orange-600 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-orange-950/30 transition hover:bg-orange-700"
              type="submit"
            >
              Track Shipment
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto -mt-6 max-w-5xl px-5 pb-16">
        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-sm">
            Looking up tracking number…
          </div>
        )}

        {error && <AlertBanner variant="error">{error}</AlertBanner>}

        {tracking && !loading && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs font-semibold text-orange-600">{tracking.trackingNumber}</p>
                  <h2 className="mt-1 text-2xl font-semibold text-slate-900">
                    {tracking.origin} <span className="mx-1 text-slate-300">→</span> {tracking.destination}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={tracking.serviceLevel} />
                  <StatusBadge value={tracking.status} />
                </div>
              </div>
              <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-400">Current status</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{formatShipmentStatus(tracking.status)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Expected delivery</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{formatShipmentDate(tracking.expectedDelivery)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Delivered at</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{formatShipmentDate(tracking.deliveredAt)}</p>
                </div>
              </div>
            </section>

            <ShipmentStepper status={tracking.status} />

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="text-lg font-semibold text-slate-900">Milestone history</h3>
              {tracking.milestones.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">No milestones recorded yet.</p>
              ) : (
                <ol className="mt-5 space-y-0">
                  {tracking.milestones.map((m, idx) => (
                    <li className="relative flex gap-4 pb-6 last:pb-0" key={`${m.status}-${m.occurredAt}-${idx}`}>
                      {idx !== tracking.milestones.length - 1 && (
                        <span className="absolute left-[13px] top-7 h-full w-px bg-slate-200" />
                      )}
                      <span className={`relative mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${idx === tracking.milestones.length - 1 ? "bg-orange-100 text-orange-700" : "bg-slate-100 text-slate-500"}`}>
                        <span className="h-2 w-2 rounded-full bg-current" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-slate-800">{formatShipmentStatus(m.status)}</p>
                          <time className="text-xs text-slate-400">{new Date(m.occurredAt).toLocaleString()}</time>
                        </div>
                        <p className="mt-1 text-sm text-slate-600">{m.description}</p>
                        {m.location && <p className="mt-1 text-xs text-slate-400">{m.location}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
