import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import PaginationBar from "../components/ui/PaginationBar.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";

const emptyForm = {
  companyName: "",
  contactName: "",
  email: "",
  phone: "",
  slaTier: "standard",
  city: "",
  country: ""
};

export default function CustomersPage() {
  const { user } = useAuth();
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [slaTier, setSlaTier] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const loadCustomers = useCallback(async (signal) => {
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (query) params.set("q", query);
    if (slaTier) params.set("slaTier", slaTier);
    const data = await apiRequest(`/customers?${params}`, { signal });
    setCustomers(data.customers);
    setPagination(data.pagination);
  }, [page, query, slaTier]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    loadCustomers(controller.signal)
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
  }, [loadCustomers]);

  async function handleCreate(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/customers", {
        method: "POST",
        body: {
          companyName: form.companyName,
          contactName: form.contactName,
          email: form.email,
          phone: form.phone,
          slaTier: form.slaTier,
          address: { city: form.city, country: form.country }
        }
      });
      setForm(emptyForm);
      setShowCreate(false);
      setNotice("Customer account registered.");
      await loadCustomers();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Resources"
        title="Customers"
        subtitle="Manage shipper accounts, SLA tiers, and linked consignment history."
        actions={
          user.role === "admin" && (
            <button
              className="rounded-lg bg-[#0f172a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              onClick={() => setShowCreate((v) => !v)}
              type="button"
            >
              {showCreate ? "Close form" : "New customer"}
            </button>
          )
        }
      />

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{notice}</AlertBanner>

      {showCreate && user.role === "admin" && (
        <form className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-3" onSubmit={handleCreate}>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Company name</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" required value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Primary contact</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" required value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Email</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Phone</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">City</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">SLA tier</span>
            <select className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={form.slaTier} onChange={(e) => setForm({ ...form, slaTier: e.target.value })}>
              {["standard", "silver", "gold", "enterprise"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <div className="flex justify-end gap-2 md:col-span-3">
            <button className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60" disabled={saving} type="submit">
              {saving ? "Saving…" : "Register customer"}
            </button>
          </div>
        </form>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <form
          className="grid gap-3 md:grid-cols-[1fr_200px_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(queryInput.trim());
          }}
        >
          <input
            className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm"
            placeholder="Search by customer code, company, contact, or email"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
          />
          <select
            className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
            value={slaTier}
            onChange={(e) => {
              setPage(1);
              setSlaTier(e.target.value);
            }}
          >
            <option value="">All SLA tiers</option>
            {["standard", "silver", "gold", "enterprise"].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" type="submit">
            Search
          </button>
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-semibold text-slate-900">Customer directory</h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{pagination.total} accounts</p>
          </div>
          {loading && <span className="text-xs text-slate-400">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Code</th>
                <th className="px-5 py-3">Company</th>
                <th className="px-5 py-3">Contact</th>
                <th className="px-5 py-3">SLA Tier</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loading && customers.length === 0 && (
                <tr><td className="px-5 py-10 text-center text-slate-500" colSpan="6">No customers found.</td></tr>
              )}
              {customers.map((c) => (
                <tr className="hover:bg-slate-50/80" key={c._id}>
                  <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-700">{c.customerCode}</td>
                  <td className="px-5 py-4 font-semibold text-slate-900">{c.companyName}</td>
                  <td className="px-5 py-4 text-slate-600">
                    <p>{c.contactName}</p>
                    <p className="text-xs text-slate-400">{c.email}</p>
                  </td>
                  <td className="px-5 py-4"><StatusBadge value={c.slaTier} /></td>
                  <td className="px-5 py-4"><StatusBadge value={c.status} /></td>
                  <td className="px-5 py-4 text-right">
                    <Link className="text-xs font-semibold text-orange-700 hover:text-orange-900" to={`/customers/${c._id}`}>
                      Open →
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
