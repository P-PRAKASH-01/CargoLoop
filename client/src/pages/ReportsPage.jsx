import { useEffect, useState } from "react";
import { apiDownload, apiRequest } from "../lib/api.js";
import { formatReportLabel, getBarWidth } from "../reports/reportUtils.js";

function Breakdown({ title, rows, labelKey = "_id", valueKey = "count", emptyText }) {
  const maximum = Math.max(...rows.map((row) => row[valueKey] || 0), 0);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-5 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <ul className="mt-5 space-y-4">
          {rows.map((row) => (
            <li key={row[labelKey]}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-slate-700">{formatReportLabel(row[labelKey])}</span>
                <span className="text-xs font-semibold text-slate-500">{row[valueKey]}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-cyan-600 transition-all" style={{ width: `${getBarWidth(row[valueKey] || 0, maximum)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ReportsPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest("/reports")
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function downloadCsv() {
    setDownloading(true);
    setError("");
    setNotice("");
    try {
      const blob = await apiDownload("/reports/exceptions.csv");
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `cargoloop-exceptions-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setNotice("Exception report downloaded.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDownloading(false);
    }
  }

  const shipmentStatuses = report?.shipmentStatusDistribution || [];
  const categories = report?.categoryBreakdown || [];
  const exceptionStatuses = report?.statusDistribution || [];
  const resolutions = report?.resolutionPerformance || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Insights</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Reports</h1>
          <p className="mt-1 text-sm text-slate-500">Shipment distribution and exception resolution performance.</p>
        </div>
        <button className="rounded-lg bg-[#122138] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1b304d] disabled:cursor-wait disabled:opacity-60" disabled={downloading} onClick={downloadCsv} type="button">
          {downloading ? "Preparing CSV…" : "Export exceptions CSV"}
        </button>
      </div>
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}
      {loading ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {[1, 2, 3, 4].map((item) => <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" key={item} />)}
        </div>
      ) : report ? (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Breakdown title="Shipment status distribution" rows={shipmentStatuses} emptyText="No shipments have been registered yet." />
            <Breakdown title="Exception categories" rows={categories} emptyText="No exceptions are available in your workspace." />
            <Breakdown title="Exception status distribution" rows={exceptionStatuses} emptyText="No exception statuses to report." />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
              <h2 className="text-lg font-semibold text-slate-900">Resolution performance</h2>
              {resolutions.length === 0 ? (
                <p className="mt-5 text-sm text-slate-500">Resolved exceptions will appear here once they have resolution history.</p>
              ) : (
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full min-w-[400px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wide text-slate-400">
                      <tr><th className="pb-3 pr-4">Category</th><th className="pb-3 pr-4">Resolutions</th><th className="pb-3">Average hours</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {resolutions.map((row) => (
                        <tr key={row.category}>
                          <td className="py-3 pr-4 font-medium text-slate-700">{formatReportLabel(row.category)}</td>
                          <td className="py-3 pr-4 text-slate-600">{row.resolutions}</td>
                          <td className="py-3 text-slate-600">{Number(row.averageResolutionHours).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
          <p className="text-xs text-slate-400">Exception reports are scoped to your assigned and reported records. Administrators see organization-wide results.</p>
        </>
      ) : null}
    </div>
  );
}
