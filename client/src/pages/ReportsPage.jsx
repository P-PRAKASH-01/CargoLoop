import { useEffect, useState } from "react";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import DonutChart from "../components/ui/DonutChart.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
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
                <span className="text-xs font-semibold text-slate-500 tabular-nums">{row[valueKey]}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${getBarWidth(row[valueKey] || 0, maximum)}%` }} />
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
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (from) params.set("from", `${from}T00:00:00.000Z`);
    if (to) params.set("to", `${to}T23:59:59.999Z`);
    setLoading(true);
    apiRequest(`/reports${params.toString() ? `?${params}` : ""}`, { signal: controller.signal })
      .then((data) => {
        if (active) setReport(data);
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
  }, [from, to]);

  async function downloadCsv(endpoint, filenamePrefix) {
    setDownloading(true);
    setError("");
    setNotice("");
    try {
      const blob = await apiDownload(endpoint);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setNotice("CSV report downloaded.");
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
  const dispatchSummary = report?.dispatchSummary || [];
  const deliveryPerf = report?.deliveryPerformance || { totalDelivered: 0, onTimeDelivered: 0, onTimeRate: 0 };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Governance & Insights"
        title="Operational Analytics"
        subtitle="Delivery SLA performance, dispatch utilization, exception trends, and CSV exports."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              disabled={downloading}
              onClick={() => downloadCsv("/reports/shipments.csv", "cargoloop-shipments")}
              type="button"
            >
              Export shipments CSV
            </button>
            <button
              className="rounded-lg bg-[#0f172a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              disabled={downloading}
              onClick={() => downloadCsv("/reports/exceptions.csv", "cargoloop-exceptions")}
              type="button"
            >
              {downloading ? "Preparing CSV…" : "Export exceptions CSV"}
            </button>
          </div>
        }
      />

      <section className="flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">From date</span>
          <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">To date</span>
          <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        {(from || to) && (
          <button className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" onClick={() => { setFrom(""); setTo(""); }} type="button">
            Clear dates
          </button>
        )}
      </section>

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{notice}</AlertBanner>

      {loading ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {[1, 2, 3, 4].map((item) => <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" key={item} />)}
        </div>
      ) : report ? (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">On-Time Delivery (OTD)</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">{deliveryPerf.onTimeRate}%</p>
              <p className="mt-1 text-xs text-slate-500">{deliveryPerf.onTimeDelivered} of {deliveryPerf.totalDelivered} delivered on/before target</p>
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Total Delivered</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">{deliveryPerf.totalDelivered}</p>
              <p className="mt-1 text-xs text-slate-500">Within selected date window</p>
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Dispatch Runs</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">{dispatchSummary.reduce((sum, r) => sum + r.count, 0)}</p>
              <p className="mt-1 text-xs text-slate-500">Across all dispatch statuses</p>
            </article>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <DonutChart title="Shipment status distribution" rows={shipmentStatuses} emptyText="No shipments match this range." />
            <DonutChart title="Dispatch status distribution" rows={dispatchSummary} emptyText="No dispatches recorded." />
            <Breakdown title="Exception categories" rows={categories} emptyText="No exceptions are available in your workspace." />
            <Breakdown title="Exception status distribution" rows={exceptionStatuses} emptyText="No exception statuses to report." />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6 lg:col-span-2">
              <h2 className="text-lg font-semibold text-slate-900">Exception resolution performance</h2>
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
                          <td className="py-3 pr-4 text-slate-600 tabular-nums">{row.resolutions}</td>
                          <td className="py-3 text-slate-600 tabular-nums">{Number(row.averageResolutionHours).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
