import { useEffect, useState } from "react";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import PaginationBar from "../components/ui/PaginationBar.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";

const entityTypes = ["customer", "order", "shipment", "vehicle", "driver", "dispatch", "exception", "pod", "user"];

export default function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: "25" });
    if (entityType) params.set("entityType", entityType);
    setLoading(true);
    apiRequest(`/audit-logs?${params}`, { signal: controller.signal })
      .then((data) => {
        if (active) {
          setLogs(data.logs);
          setPagination(data.pagination);
        }
      })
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
  }, [page, entityType]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Governance & Insights"
        title="Audit Logs"
        subtitle="Centralized trail of operational mutations across all CargoLoop entities."
        actions={
          <select
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            value={entityType}
            onChange={(e) => {
              setPage(1);
              setEntityType(e.target.value);
            }}
          >
            <option value="">All entity types</option>
            {entityTypes.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        }
      />

      <AlertBanner variant="error">{error}</AlertBanner>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <p className="text-xs font-semibold text-slate-500 tabular-nums">{pagination.total} events</p>
          {loading && <span className="text-xs text-slate-400">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Actor</th>
                <th className="px-5 py-3">Entity</th>
                <th className="px-5 py-3">Action</th>
                <th className="px-5 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loading && logs.length === 0 && (
                <tr><td className="px-5 py-10 text-center text-slate-500" colSpan="5">No audit events recorded.</td></tr>
              )}
              {logs.map((entry) => (
                <tr key={entry._id}>
                  <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums">{new Date(entry.occurredAt).toLocaleString()}</td>
                  <td className="px-5 py-3.5 text-slate-700">{entry.actor?.name || "System"}</td>
                  <td className="px-5 py-3.5"><StatusBadge value={entry.entityType} /></td>
                  <td className="px-5 py-3.5 font-mono text-xs text-slate-700">{entry.action}</td>
                  <td className="px-5 py-3.5 text-slate-600">{entry.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar loading={loading} page={pagination.page || page} pages={pagination.pages} onPageChange={setPage} />
      </section>
    </div>
  );
}
