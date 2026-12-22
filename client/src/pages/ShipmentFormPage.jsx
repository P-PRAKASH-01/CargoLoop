import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiRequest } from "../lib/api.js";
import { buildShipmentPayload, toDateInputValue } from "../shipments/shipmentUtils.js";

const emptyForm = {
  origin: "",
  destination: "",
  senderName: "",
  recipientName: "",
  expectedDelivery: ""
};

const fields = [
  ["origin", "Origin", "e.g. Mumbai warehouse"],
  ["destination", "Destination", "e.g. Delhi distribution center"],
  ["senderName", "Sender", "Sender or company name"],
  ["recipientName", "Recipient", "Recipient or company name"]
];

export default function ShipmentFormPage() {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(isEditing);
  const [loadError, setLoadError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isEditing) return undefined;
    let active = true;
    const controller = new AbortController();
    apiRequest(`/shipments/${id}`, { signal: controller.signal })
      .then(({ shipment }) => {
        if (active) {
          setForm({
            origin: shipment.origin,
            destination: shipment.destination,
            senderName: shipment.senderName,
            recipientName: shipment.recipientName,
            expectedDelivery: toDateInputValue(shipment.expectedDelivery)
          });
        }
      })
      .catch((requestError) => {
        if (active) setLoadError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [id, isEditing]);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const { shipment } = await apiRequest(
        isEditing ? `/shipments/${id}` : "/shipments",
        {
          method: isEditing ? "PATCH" : "POST",
          body: buildShipmentPayload(form, { partial: isEditing })
        }
      );
      navigate(`/shipments/${shipment._id}`, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <p className="py-12 text-center text-sm text-slate-500">Loading shipment details…</p>;
  }
  if (isEditing && loadError) {
    return (
      <div className="space-y-4">
        <Link className="text-sm font-medium text-orange-700 hover:text-orange-900" to={`/shipments/${id}`}>← Back to shipment</Link>
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{loadError}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link className="text-sm font-medium text-cyan-800 hover:text-cyan-950" to={isEditing ? `/shipments/${id}` : "/shipments"}>← Back to shipments</Link>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Shipment management</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{isEditing ? "Edit shipment" : "Register shipment"}</h1>
        <p className="mt-1 text-sm text-slate-500">{isEditing ? "Update delivery details without altering tracking history." : "Create a shipment and generate its unique tracking number."}</p>
      </div>
      <form className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-7" onSubmit={handleSubmit}>
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
        <div className="grid gap-5 md:grid-cols-2">
          {fields.map(([name, label, placeholder]) => (
            <label className="block" key={name}>
              <span className="mb-2 block text-sm font-medium text-slate-700">{label}</span>
              <input
                autoComplete="off"
                className="w-full rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"
                maxLength={100}
                onChange={updateField}
                placeholder={placeholder}
                required
                value={form[name]}
                name={name}
              />
            </label>
          ))}
          <label className="block md:col-span-2">
            <span className="mb-2 block text-sm font-medium text-slate-700">Expected delivery <span className="font-normal text-slate-400">(optional)</span></span>
            <input
              className="w-full rounded-lg border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10 md:max-w-sm"
              name="expectedDelivery"
              onChange={updateField}
              type="date"
              value={form.expectedDelivery}
            />
          </label>
        </div>
        <div className="flex flex-col-reverse justify-end gap-3 border-t border-slate-100 pt-5 sm:flex-row">
          <Link className="rounded-lg border border-slate-200 px-4 py-2.5 text-center text-sm font-semibold text-slate-600 hover:bg-slate-50" to={isEditing ? `/shipments/${id}` : "/shipments"}>Cancel</Link>
          <button className="rounded-lg bg-[#122138] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b304d] disabled:cursor-wait disabled:opacity-60" disabled={submitting} type="submit">
            {submitting ? "Saving…" : isEditing ? "Save changes" : "Create shipment"}
          </button>
        </div>
      </form>
    </div>
  );
}
