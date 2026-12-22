import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import {
  EXCEPTION_CATEGORIES,
  EXCEPTION_PRIORITIES,
  formatExceptionCategory
} from "../exceptions/exceptionUtils.js";

export default function ExceptionFormPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [shipments, setShipments] = useState([]);
  const [agents, setAgents] = useState([]);
  const [shipmentSearch, setShipmentSearch] = useState("");
  const [shipmentId, setShipmentId] = useState("");
  const [category, setCategory] = useState("delay");
  const [priority, setPriority] = useState("medium");
  const [description, setDescription] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const loadOptions = async () => {
      try {
        const [shipmentResult, agentResult] = await Promise.all([
          apiRequest("/shipments?limit=100", { signal: controller.signal }),
          user.role === "admin"
            ? apiRequest("/users/agents", { signal: controller.signal })
            : Promise.resolve({ agents: [] })
        ]);
        if (active) {
          setShipments(shipmentResult.shipments);
          setAgents(agentResult.agents);
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadOptions();
    return () => {
      active = false;
      controller.abort();
    };
  }, [user.role]);

  async function searchShipments() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (shipmentSearch.trim()) params.set("q", shipmentSearch.trim());
      const { shipments: results } = await apiRequest(`/shipments?${params}`);
      setShipments(results);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const body = {
        shipmentId,
        category,
        priority,
        description,
        ...(user.role === "admin" && assignedTo ? { assignedTo } : {})
      };
      const { exception } = await apiRequest("/exceptions", { method: "POST", body });
      navigate(`/exceptions/${exception._id}`, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <p className="py-12 text-center text-sm text-slate-500">Loading exception form…</p>;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link className="text-sm font-medium text-cyan-800 hover:text-cyan-950" to="/exceptions">← Back to exceptions</Link>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Exception management</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Report an exception</h1>
        <p className="mt-1 text-sm text-slate-500">Record what happened so the operations team can investigate and resolve it.</p>
      </div>
      <form className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-7" onSubmit={handleSubmit}>
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
        <div className="space-y-3">
          {shipments.length === 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              No shipments are available. {user.role === "admin" ? <Link className="font-semibold underline" to="/shipments/new">Register a shipment</Link> : "Ask an administrator to register the shipment first."}
            </p>
          )}
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-700">Shipment</span>
            <select className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm" onChange={(event) => setShipmentId(event.target.value)} required value={shipmentId}>
              <option value="">Choose a shipment</option>
              {shipments.map((shipment) => (
                <option key={shipment._id} value={shipment._id}>
                  {shipment.trackingNumber} · {shipment.origin} → {shipment.destination}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="shipment-search">Search shipments</label>
            <input className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2.5 text-sm" id="shipment-search" maxLength={100} onChange={(event) => setShipmentSearch(event.target.value)} placeholder="Find another shipment by tracking number" value={shipmentSearch} />
            <button className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" onClick={searchShipments} type="button">Search</button>
          </div>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-700">Category</span>
            <select className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm" onChange={(event) => setCategory(event.target.value)} value={category}>
              {EXCEPTION_CATEGORIES.map((item) => <option key={item} value={item}>{formatExceptionCategory(item)}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-700">Priority</span>
            <select className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm capitalize" onChange={(event) => setPriority(event.target.value)} value={priority}>
              {EXCEPTION_PRIORITIES.map((item) => <option className="capitalize" key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="block md:col-span-2">
            <span className="mb-2 block text-sm font-medium text-slate-700">What happened?</span>
            <textarea className="w-full resize-y rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" maxLength={2000} onChange={(event) => setDescription(event.target.value)} required rows={5} value={description} />
            <span className="mt-1 block text-right text-xs text-slate-400">{description.length}/2000</span>
          </label>
          {user.role === "admin" && (
            <label className="block md:col-span-2">
              <span className="mb-2 block text-sm font-medium text-slate-700">Assign to <span className="font-normal text-slate-400">(optional)</span></span>
              <select className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm" onChange={(event) => setAssignedTo(event.target.value)} value={assignedTo}>
                <option value="">Leave unassigned</option>
                {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.email}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="flex flex-col-reverse justify-end gap-3 border-t border-slate-100 pt-5 sm:flex-row">
          <Link className="rounded-lg border border-slate-200 px-4 py-2.5 text-center text-sm font-semibold text-slate-600 hover:bg-slate-50" to="/exceptions">Cancel</Link>
          <button className="rounded-lg bg-[#122138] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b304d] disabled:cursor-wait disabled:opacity-60" disabled={submitting || shipments.length === 0 || !shipmentId} type="submit">
            {submitting ? "Reporting…" : "Report exception"}
          </button>
        </div>
      </form>
    </div>
  );
}
