import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import PaginationBar from "../components/ui/PaginationBar.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";

const emptyOrder = {
  customerId: "",
  origin: "",
  destination: "",
  priority: "normal",
  requestedDeliveryDate: "",
  notes: ""
};

export default function OrdersPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyOrder);
  const [saving, setSaving] = useState(false);

  const loadOrders = useCallback(async (signal) => {
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (status) params.set("status", status);
    if (priority) params.set("priority", priority);
    const data = await apiRequest(`/orders?${params}`, { signal });
    setOrders(data.orders);
    setPagination(data.pagination);
  }, [page, priority, status]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      loadOrders(controller.signal),
      user.role === "admin" ? apiRequest("/customers?limit=100&status=active", { signal: controller.signal }) : Promise.resolve({ customers: [] })
    ])
      .then(([, custData]) => {
        if (active) setCustomers(custData.customers);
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
  }, [loadOrders, user.role]);

  async function handleCreate(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/orders", {
        method: "POST",
        body: {
          customerId: form.customerId,
          origin: form.origin,
          destination: form.destination,
          priority: form.priority,
          ...(form.requestedDeliveryDate ? { requestedDeliveryDate: `${form.requestedDeliveryDate}T00:00:00.000Z` } : {}),
          ...(form.notes.trim() ? { notes: form.notes.trim() } : {})
        }
      });
      setForm(emptyOrder);
      setShowCreate(false);
      setNotice("Order created.");
      await loadOrders();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Orders"
        subtitle="Customer fulfillment orders linked to consignments and SLA targets."
        actions={
          user.role === "admin" && (
            <button
              className="rounded-lg bg-[#0f172a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              onClick={() => setShowCreate((v) => !v)}
              type="button"
            >
              {showCreate ? "Close form" : "New order"}
            </button>
          )
        }
      />

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{notice}</AlertBanner>

      {showCreate && user.role === "admin" && (
        <form className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-3" onSubmit={handleCreate}>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Customer</span>
            <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" required value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
              <option value="">Select customer</option>
              {customers.map((c) => <option key={c._id} value={c._id}>{c.companyName} ({c.customerCode})</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Origin</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" required value={form.origin} onChange={(e) => setForm({ ...form, origin: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Destination</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" required value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Priority</span>
            <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Requested delivery</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" type="date" value={form.requestedDeliveryDate} onChange={(e) => setForm({ ...form, requestedDeliveryDate: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Notes</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div className="flex justify-end md:col-span-3">
            <button className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60" disabled={saving || !form.customerId} type="submit">
              {saving ? "Creating…" : "Create order"}
            </button>
          </div>
        </form>
      )}

      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2">
        <select className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm" value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">All order statuses</option>
          {["draft", "confirmed", "in_fulfillment", "completed", "cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm" value={priority} onChange={(e) => { setPage(1); setPriority(e.target.value); }}>
          <option value="">All priorities</option>
          {["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-semibold text-slate-900">Order queue</h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{pagination.total} orders</p>
          </div>
          {loading && <span className="text-xs text-slate-400">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Order #</th>
                <th className="px-5 py-3">Customer</th>
                <th className="px-5 py-3">Route</th>
                <th className="px-5 py-3">Priority</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loading && orders.length === 0 && (
                <tr><td className="px-5 py-10 text-center text-slate-500" colSpan="6">No orders match these filters.</td></tr>
              )}
              {orders.map((order) => (
                <tr className="hover:bg-slate-50/80" key={order._id}>
                  <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-800">{order.orderNumber}</td>
                  <td className="px-5 py-4 text-slate-700">{order.customer?.companyName || "—"}</td>
                  <td className="px-5 py-4 text-slate-600">{order.origin} → {order.destination}</td>
                  <td className="px-5 py-4"><StatusBadge value={order.priority} /></td>
                  <td className="px-5 py-4"><StatusBadge value={order.status} /></td>
                  <td className="px-5 py-4 text-right">
                    <Link className="text-xs font-semibold text-orange-700 hover:text-orange-900" to={`/orders/${order._id}`}>
                      Manage →
                    </Link>
                  </td>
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
