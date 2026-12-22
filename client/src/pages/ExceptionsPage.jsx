import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import {
  EXCEPTION_CATEGORIES,
  EXCEPTION_PRIORITIES,
  formatExceptionCategory,
  formatExceptionDate,
  formatExceptionStatus
} from "../exceptions/exceptionUtils.js";

const priorityClasses = {
  low: "bg-slate-100 text-slate-600",
  medium: "bg-sky-50 text-sky-700",
  high: "bg-amber-50 text-amber-800",
  critical: "bg-rose-50 text-rose-700"
};

const statusClasses = {
  open: "bg-rose-50 text-rose-700",
  investigating: "bg-amber-50 text-amber-800",
  resolved: "bg-emerald-50 text-emerald-700",
  closed: "bg-slate-100 text-slate-600"
};

export default function ExceptionsPage() {
  const { user } = useAuth();
  const [exceptions, setExceptions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (status) params.set("status", status);
    if (category) params.set("category", category);
    if (priority) params.set("priority", priority);
    setLoading(true);
    setError("");

    apiRequest(`/exceptions?${params}`, { signal: controller.signal })
      .then(({ exceptions: results, pagination: pageInfo }) => {
        if (active) {
          setExceptions(results);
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
  }, [page, status, category, priority]);

  function setFilter(setter, value) {
    setPage(1);
    setter(value);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Operations</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Exceptions</h1>
          <p className="mt-1 text-sm text-slate-500">
            {user.role === "admin" ? "Review and assign shipment disruptions." : "Follow up on exceptions assigned to you."}
          </p>
        </div>
        <Link className="inline-flex items-center justify-center rounded-lg bg-[#122138] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1b304d]" to="/exceptions/new">
          Report exception
        </Link>
      </div>

      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3">
        <label>
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">Status</span>
          <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm" onChange={(event) => setFilter(setStatus, event.target.value)} value={status}>
            <option value="">All statuses</option>
            {["open", "investigating", "resolved", "closed"].map((item) => <option key={item} value={item}>{formatExceptionStatus(item)}</option>)}
          </select>
        </label>
        <label>
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">Category</span>
          <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm" onChange={(event) => setFilter(setCategory, event.target.value)} value={category}>
            <option value="">All categories</option>
            {EXCEPTION_CATEGORIES.map((item) => <option key={item} value={item}>{formatExceptionCategory(item)}</option>)}
          </select>
        </label>
        <label>
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">Priority</span>
          <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm capitalize" onChange={(event) => setFilter(setPriority, event.target.value)} value={priority}>
            <option value="">All priorities</option>
            {EXCEPTION_PRIORITIES.map((item) => <option className="capitalize" key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </section>

      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-semibold text-slate-900">Exception queue</h2>
            <p className="mt-1 text-xs text-slate-500">{pagination.total} records</p>
          </div>
          {loading && <span className="text-xs text-slate-400">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Shipment</th>
                <th className="px-5 py-3">Exception</th>
                <th className="px-5 py-3">Priority</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Assigned agent</th>
                <th className="px-5 py-3">Reported</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loading && exceptions.length === 0 && (
                <tr><td className="px-5 py-12 text-center text-slate-500" colSpan="6">No exceptions match these filters.</td></tr>
              )}
              {exceptions.map((exception) => (
                <tr className="hover:bg-slate-50/80" key={exception._id}>
                  <td className="px-5 py-4">
                    <Link className="font-semibold text-cyan-800 hover:text-cyan-950" to={`/exceptions/${exception._id}`}>
                      {exception.shipment?.trackingNumber || "Shipment"}
                    </Link>
                    <p className="mt-1 text-xs text-slate-400">{exception.shipment?.origin} → {exception.shipment?.destination}</p>
                  </td>
                  <td className="max-w-xs px-5 py-4">
                    <p className="font-medium text-slate-800">{formatExceptionCategory(exception.category)}</p>
                    <p className="mt-1 truncate text-xs text-slate-500">{exception.description}</p>
                  </td>
                  <td className="px-5 py-4">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${priorityClasses[exception.priority] || "bg-slate-100 text-slate-600"}`}>
                      {exception.priority}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClasses[exception.status] || "bg-slate-100 text-slate-600"}`}>
                      {formatExceptionStatus(exception.status)}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-slate-600">{exception.assignedTo?.name || "Unassigned"}</td>
                  <td className="px-5 py-4 text-slate-500">{formatExceptionDate(exception.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4">
          <p className="text-xs text-slate-500">Page {pagination.page || page} of {Math.max(pagination.pages || 1, 1)}</p>
          <div className="flex gap-2">
            <button className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} type="button">Previous</button>
            <button className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)} type="button">Next</button>
          </div>
        </div>
      </section>
    </div>
  );
}
