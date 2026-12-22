import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import PaginationBar from "../components/ui/PaginationBar.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";
import { formatShipmentDate, formatShipmentStatus, SHIPMENT_STATUSES } from "../shipments/shipmentUtils.js";

const pipelineStages = [
  "created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delayed",
  "delivered"
];

export default function ShipmentsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get("q") || "";
  const [shipments, setShipments] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [queryInput, setQueryInput] = useState(urlQuery);
  const [query, setQuery] = useState(urlQuery);
  const [viewMode, setViewMode] = useState("table");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setQueryInput(urlQuery);
    setQuery(urlQuery);
    setPage(1);
  }, [urlQuery]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      page: String(page),
      limit: viewMode === "board" ? "100" : "20"
    });
    if (status) params.set("status", status);
    if (query) params.set("q", query);

    setLoading(true);
    setError("");
    apiRequest(`/shipments?${params}`, { signal: controller.signal })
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

    return () => {
      active = false;
      controller.abort();
    };
  }, [page, query, status, viewMode]);

  function submitSearch(event) {
    event.preventDefault();
    const trimmed = queryInput.trim();
    setPage(1);
    setQuery(trimmed);
    if (trimmed) {
      setSearchParams({ q: trimmed });
    } else {
      setSearchParams({});
    }
  }

  function updateStatus(value) {
    setPage(1);
    setStatus(value);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Shipments"
        subtitle="Search consignments, switch between table and pipeline views, and follow delivery progress."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
              {[
                ["table", "Table"],
                ["board", "Pipeline"]
              ].map(([key, label]) => (
                <button
                  key={key}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${viewMode === key ? "bg-[#0f172a] text-white" : "text-slate-600 hover:text-slate-900"}`}
                  onClick={() => {
                    setPage(1);
                    setViewMode(key);
                  }}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            {user.role === "admin" && (
              <Link className="inline-flex items-center justify-center rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700" to="/shipments/new">
                Register shipment
              </Link>
            )}
          </div>
        }
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
        <form className="grid gap-3 md:grid-cols-[1fr_210px_auto]" onSubmit={submitSearch}>
          <label className="relative">
            <span className="sr-only">Search by tracking number, recipient, sender, or location</span>
            <input
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-4 focus:ring-orange-500/10"
              maxLength={100}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Search tracking, recipient, sender, or location"
              value={queryInput}
            />
          </label>
          <label>
            <span className="sr-only">Filter by shipment status</span>
            <select
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-4 focus:ring-orange-500/10"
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

      <AlertBanner variant="error">{error}</AlertBanner>

      {viewMode === "board" ? (
        <section className="grid gap-4 overflow-x-auto pb-2 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {pipelineStages.map((stage) => {
            const stageItems = shipments.filter((s) => s.status === stage);
            return (
              <div className="flex min-w-[240px] flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5" key={stage}>
                <div className="mb-3 flex items-center justify-between px-1">
                  <StatusBadge value={stage} />
                  <span className="text-xs font-bold text-slate-500 tabular-nums">{stageItems.length}</span>
                </div>
                <div className="space-y-2.5">
                  {stageItems.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 bg-white/60 p-4 text-center text-xs text-slate-400">
                      Empty
                    </p>
                  ) : (
                    stageItems.map((s) => (
                      <Link
                        className="block rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:border-orange-300 hover:shadow"
                        key={s._id}
                        to={`/shipments/${s._id}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-orange-700">{s.trackingNumber}</span>
                          {s.serviceLevel && s.serviceLevel !== "standard" && (
                            <StatusBadge value={s.serviceLevel} />
                          )}
                        </div>
                        <p className="mt-1.5 text-xs font-medium text-slate-800">{s.origin} → {s.destination}</p>
                        <p className="mt-1 truncate text-[11px] text-slate-500">{s.recipientName}</p>
                        <p className="mt-2 text-[11px] text-slate-400">ETA {formatShipmentDate(s.expectedDelivery)}</p>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="font-semibold text-slate-900">Shipment register</h2>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">{pagination.total} records</p>
            </div>
            {loading && <span className="text-xs font-medium text-slate-400">Loading…</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Tracking number</th>
                  <th className="px-5 py-3">Route</th>
                  <th className="px-5 py-3">Recipient</th>
                  <th className="px-5 py-3">Service</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Expected delivery</th>
                  <th className="px-5 py-3"><span className="sr-only">Open shipment</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!loading && shipments.length === 0 && (
                  <tr><td className="px-5 py-12 text-center text-slate-500" colSpan="7">No shipments match these filters.</td></tr>
                )}
                {shipments.map((shipment) => (
                  <tr className="hover:bg-slate-50/80" key={shipment._id}>
                    <td className="px-5 py-4">
                      <Link className="font-mono text-xs font-semibold text-orange-700 hover:text-orange-900" to={`/shipments/${shipment._id}`}>{shipment.trackingNumber}</Link>
                      <p className="mt-1 text-xs text-slate-400">Created {formatShipmentDate(shipment.createdAt)}</p>
                    </td>
                    <td className="px-5 py-4 text-slate-600">{shipment.origin} <span className="mx-1 text-slate-300">→</span> {shipment.destination}</td>
                    <td className="px-5 py-4 text-slate-700">{shipment.recipientName}</td>
                    <td className="px-5 py-4"><StatusBadge value={shipment.serviceLevel || "standard"} /></td>
                    <td className="px-5 py-4"><StatusBadge value={shipment.status} /></td>
                    <td className="px-5 py-4 text-slate-600">{formatShipmentDate(shipment.expectedDelivery)}</td>
                    <td className="px-5 py-4 text-right">
                      <Link className="text-xs font-semibold text-slate-500 hover:text-orange-700" to={`/shipments/${shipment._id}`}>View details →</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar loading={loading} page={pagination.page || page} pages={pagination.pages} onPageChange={setPage} />
        </section>
      )}
    </div>
  );
}
