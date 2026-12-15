import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatShipmentDate, formatShipmentStatus, SHIPMENT_STATUSES } from "../shipments/shipmentUtils.js";

const statusStyles = {
  created: "bg-slate-100 text-slate-700",
  picked_up: "bg-sky-50 text-sky-700",
  in_transit: "bg-blue-50 text-blue-700",
  out_for_delivery: "bg-violet-50 text-violet-700",
  delayed: "bg-amber-50 text-amber-800",
  delivered: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-rose-50 text-rose-700"
};

export default function ShipmentsPage() {
  const { user } = useAuth();
  const [shipments, setShipments] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (status) params.set("status", status);
    if (query) params.set("q", query);

    setLoading(true);
    setError("");
    apiRequest(`/shipments?${params}`)
      .then(({ shipments: results, pagination: pageInfo }) => {
        if (active) {
          setShipments(results);
          setPagination(pageInfo);
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [page, query, status]);

  function submitSearch(event) {
    event.preventDefault();
    setPage(1);
    setQuery(queryInput.trim());
  }

  function updateStatus(value) {
    setPage(1);
    setStatus(value);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Operations</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Shipments</h1>
          <p className="mt-1 text-sm text-slate-500">Search consignments and follow delivery progress.</p>
        </div>
        {user.role === "admin" && (
          <Link className="inline-flex items-center justify-center rounded-lg bg-[#122138] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1b304d]" to="/shipments/new">
            Register shipment
          </Link>
        )}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
        <form className="grid gap-3 md:grid-cols-[1fr_210px_auto]" onSubmit={submitSearch}>
          <label className="relative">
            <span className="sr-only">Search by tracking number, recipient, sender, or location</span>
            <input
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"
              maxLength={100}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Search tracking, recipient, sender, or location"
              value={queryInput}
            />
          </label>
          <label>
            <span className="sr-only">Filter by shipment status</span>
            <select
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"
              onChange={(event) => updateStatus(event.target.value)}
              value={status}
            >
              <option value="">All statuses</option>
              {SHIPMENT_STATUSES.map((item) => <option key={item} value={item}>{formatShipmentStatus(item)}</option>)}
            </select>
          </label>
          <button className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" type="submit">
            Search shipments
          </button>
        </form>
      </section>

      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-semibold text-slate-900">Shipment register</h2>
            <p className="mt-1 text-xs text-slate-500">{pagination.total} records</p>
          </div>
          {loading && <span className="text-xs font-medium text-slate-400">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Tracking number</th>
                <th className="px-5 py-3">Route</th>
                <th className="px-5 py-3">Recipient</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Expected delivery</th>
                <th className="px-5 py-3"><span className="sr-only">Open shipment</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loading && shipments.length === 0 && (
                <tr><td className="px-5 py-12 text-center text-slate-500" colSpan="6">No shipments match these filters.</td></tr>
              )}
              {shipments.map((shipment) => (
                <tr className="hover:bg-slate-50/80" key={shipment._id}>
                  <td className="px-5 py-4">
                    <Link className="font-semibold text-cyan-800 hover:text-cyan-950" to={`/shipments/${shipment._id}`}>{shipment.trackingNumber}</Link>
                    <p className="mt-1 text-xs text-slate-400">Created {formatShipmentDate(shipment.createdAt)}</p>
                  </td>
                  <td className="px-5 py-4 text-slate-600">{shipment.origin} <span className="mx-1 text-slate-300">→</span> {shipment.destination}</td>
                  <td className="px-5 py-4 text-slate-700">{shipment.recipientName}</td>
                  <td className="px-5 py-4">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[shipment.status] || "bg-slate-100 text-slate-700"}`}>
                      {formatShipmentStatus(shipment.status)}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-slate-600">{formatShipmentDate(shipment.expectedDelivery)}</td>
                  <td className="px-5 py-4 text-right">
                    <Link className="text-xs font-semibold text-slate-500 hover:text-cyan-800" to={`/shipments/${shipment._id}`}>View details →</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4">
          <p className="text-xs text-slate-500">Page {pagination.page || page} of {Math.max(pagination.pages || 1, 1)}</p>
          <div className="flex gap-2">
            <button
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => current - 1)}
              type="button"
            >
              Previous
            </button>
            <button
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={page >= pagination.pages || loading}
              onClick={() => setPage((current) => current + 1)}
              type="button"
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
