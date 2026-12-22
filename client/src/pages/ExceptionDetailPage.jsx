import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import {
  EXCEPTION_TRANSITIONS,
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

function isAssignedTo(exception, user) {
  const assigneeId = exception.assignedTo?._id || exception.assignedTo?.id || exception.assignedTo;
  return String(assigneeId || "") === user.id;
}

export default function ExceptionDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [exception, setException] = useState(null);
  const [agents, setAgents] = useState([]);
  const [selectedAgent, setSelectedAgent] = useState("");
  const [note, setNote] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");
  const [correctiveAction, setCorrectiveAction] = useState("");
  const [nextStatus, setNextStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadData = useCallback(async () => {
    const [exceptionResult, agentResult] = await Promise.all([
      apiRequest(`/exceptions/${id}`),
      user.role === "admin" ? apiRequest("/users/agents") : Promise.resolve({ agents: [] })
    ]);
    setException(exceptionResult.exception);
    setAgents(agentResult.agents);
    setSelectedAgent(exceptionResult.exception.assignedTo?._id || "");
  }, [id, user.role]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      apiRequest(`/exceptions/${id}`, { signal: controller.signal }),
      user.role === "admin"
        ? apiRequest("/users/agents", { signal: controller.signal })
        : Promise.resolve({ agents: [] })
    ])
      .then(([exceptionResult, agentResult]) => {
        if (active) {
          setException(exceptionResult.exception);
          setAgents(agentResult.agents);
          setSelectedAgent(exceptionResult.exception.assignedTo?._id || "");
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
  }, [id, user.role]);

  const mayManage = user.role === "admin" || (exception && isAssignedTo(exception, user));
  const nextStatuses = exception ? EXCEPTION_TRANSITIONS[exception.status] || [] : [];

  async function runAction(action, successMessage) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await action();
      await loadData();
      setNotice(successMessage);
      return true;
    } catch (requestError) {
      setError(requestError.message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  function submitAssignment(event) {
    event.preventDefault();
    if (!selectedAgent) return;
    runAction(
      () => apiRequest(`/exceptions/${id}/assignment`, {
        method: "PATCH",
        body: { assignedTo: selectedAgent }
      }),
      "Exception assignment updated."
    );
  }

  function submitInvestigationNote(event) {
    event.preventDefault();
    runAction(
      () => apiRequest(`/exceptions/${id}/notes`, { method: "POST", body: { note } }),
      "Investigation note added."
    ).then((succeeded) => {
      if (succeeded) setNote("");
    });
  }

  function submitResolution(event) {
    event.preventDefault();
    const body = {
      status: nextStatus,
      note: resolutionNote,
      ...(nextStatus === "resolved" ? { correctiveAction } : {})
    };
    runAction(
      () => apiRequest(`/exceptions/${id}/status`, { method: "POST", body }),
      `Exception ${formatExceptionStatus(nextStatus).toLowerCase()}.`
    ).then((succeeded) => {
      if (succeeded) {
        setResolutionNote("");
        setCorrectiveAction("");
        setNextStatus("");
      }
    });
  }

  if (loading) return <p className="py-12 text-center text-sm text-slate-500">Loading exception…</p>;
  if (error && !exception) {
    return (
      <div className="space-y-4">
        <Link className="text-sm font-medium text-cyan-800" to="/exceptions">← Exceptions</Link>
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>
      </div>
    );
  }
  if (!exception) return null;

  const notes = [...exception.investigationNotes].sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
  const history = [...exception.statusHistory].sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
  const assignments = [...exception.assignmentHistory].sort((a, b) => new Date(b.assignedAt) - new Date(a.assignedAt));

  return (
    <div className="space-y-6">
      <div>
        <Link className="text-sm font-medium text-cyan-800 hover:text-cyan-950" to="/exceptions">← All exceptions</Link>
        <div className="mt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Shipment exception</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{exception.shipment?.trackingNumber || "Exception details"}</h1>
            <p className="mt-1 text-sm text-slate-500">{exception.shipment?.origin} <span className="mx-1">→</span> {exception.shipment?.destination}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{formatExceptionCategory(exception.category)}</span>
            <span className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${priorityClasses[exception.priority] || "bg-slate-100 text-slate-700"}`}>{exception.priority} priority</span>
            <span className="rounded-full bg-cyan-50 px-3 py-1.5 text-xs font-semibold text-cyan-800">{formatExceptionStatus(exception.status)}</span>
          </div>
        </div>
      </div>

      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Reported issue</p>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{exception.description}</p>
        <div className="mt-5 flex flex-wrap gap-x-8 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
          <span>Reported by <strong className="font-semibold text-slate-700">{exception.reportedBy?.name || "Operations"}</strong></span>
          <span>Created {formatExceptionDate(exception.createdAt)}</span>
          <span>Assigned to <strong className="font-semibold text-slate-700">{exception.assignedTo?.name || "Unassigned"}</strong></span>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        {user.role === "admin" && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Responsibility</p>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">Assign operations agent</h2>
            <form className="mt-5 flex flex-col gap-3 sm:flex-row" onSubmit={submitAssignment}>
              <select className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm" onChange={(event) => setSelectedAgent(event.target.value)} required value={selectedAgent}>
                <option value="">Select an agent</option>
                {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.email}</option>)}
              </select>
              <button className="rounded-lg bg-[#122138] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1b304d] disabled:opacity-50" disabled={saving || !selectedAgent} type="submit">
                {saving ? "Saving…" : "Assign"}
              </button>
            </form>
            {assignments.length > 0 && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Assignment history</p>
                <ul className="mt-3 space-y-2 text-sm text-slate-600">
                  {assignments.map((entry) => (
                    <li className="flex flex-wrap justify-between gap-2" key={entry._id}>
                      <span>{entry.assignedTo?.name || "Agent"} <span className="text-slate-400">by {entry.assignedBy?.name || "Admin"}</span></span>
                      <time className="text-xs text-slate-400">{formatExceptionDate(entry.assignedAt)}</time>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {mayManage && exception.status !== "closed" && exception.status !== "resolved" && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Investigation</p>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">Add an investigation note</h2>
            <form className="mt-5 space-y-3" onSubmit={submitInvestigationNote}>
              <textarea className="w-full resize-y rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" maxLength={2000} onChange={(event) => setNote(event.target.value)} required rows={3} value={note} />
              <button className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" disabled={saving || !note.trim()} type="submit">Add note</button>
            </form>
            {notes.length > 0 && (
              <ul className="mt-5 space-y-3 border-t border-slate-100 pt-4">
                {notes.map((item) => (
                  <li className="rounded-lg bg-slate-50 p-3" key={item._id}>
                    <p className="whitespace-pre-wrap text-sm text-slate-700">{item.note}</p>
                    <p className="mt-2 text-xs text-slate-400">{item.author?.name || "Agent"} · {formatExceptionDate(item.occurredAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {mayManage && nextStatuses.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Resolution</p>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">Update exception status</h2>
            <form className="mt-5 space-y-4" onSubmit={submitResolution}>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-700">Next status</span>
                <select className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm" onChange={(event) => setNextStatus(event.target.value)} required value={nextStatus}>
                  <option value="">Choose an update</option>
                  {nextStatuses.map((item) => <option key={item} value={item}>{formatExceptionStatus(item)}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-700">Resolution / status note</span>
                <textarea className="w-full resize-y rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" maxLength={2000} onChange={(event) => setResolutionNote(event.target.value)} required rows={3} value={resolutionNote} />
              </label>
              {nextStatus === "resolved" && (
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-700">Corrective action</span>
                  <textarea className="w-full resize-y rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" maxLength={2000} onChange={(event) => setCorrectiveAction(event.target.value)} required rows={3} value={correctiveAction} />
                </label>
              )}
              <button className="rounded-lg bg-[#122138] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1b304d] disabled:opacity-50" disabled={saving || !nextStatus || !resolutionNote.trim() || (nextStatus === "resolved" && !correctiveAction.trim())} type="submit">
                {saving ? "Saving…" : "Save status update"}
              </button>
            </form>
          </section>
        )}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Resolution history</p>
          <h2 className="mt-2 text-xl font-semibold text-slate-900">Status changes and corrective actions</h2>
        </div>
        {history.length === 0 ? (
          <p className="mt-5 text-sm text-slate-500">No resolution updates have been recorded.</p>
        ) : (
          <ol className="mt-5 divide-y divide-slate-100">
            {history.map((item) => (
              <li className="py-4 first:pt-0 last:pb-0" key={item._id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-800">
                    {formatExceptionStatus(item.fromStatus)} <span className="mx-1 text-slate-300">→</span> {formatExceptionStatus(item.toStatus)}
                  </p>
                  <time className="text-xs text-slate-400">{formatExceptionDate(item.occurredAt)}</time>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{item.note}</p>
                {item.correctiveAction && (
                  <p className="mt-2 text-sm text-slate-600"><strong className="font-semibold text-slate-700">Corrective action:</strong> {item.correctiveAction}</p>
                )}
                <p className="mt-2 text-xs text-slate-400">Recorded by {item.actor?.name || "Operations"}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
