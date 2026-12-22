import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import { apiRequest, uploadPodPhoto } from "../lib/api.js";

export default function DriverPodPage() {
  const { id: routeShipmentId } = useParams();
  const [shipments, setShipments] = useState([]);
  const [selectedId, setSelectedId] = useState(routeShipmentId || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const [recipientName, setRecipientName] = useState("");
  const [condition, setCondition] = useState("intact");
  const [otp, setOtp] = useState("");
  const [notes, setNotes] = useState("");
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);

  async function loadShipments() {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/shipments?status=out_for_delivery,in_transit,delayed&limit=50");
      const list = data?.shipments || [];
      setShipments(list);
      if (routeShipmentId) {
        setSelectedId(routeShipmentId);
      } else if (list.length > 0 && !selectedId) {
        setSelectedId(list[0]._id);
      }
    } catch (err) {
      setError(err.message || "Failed to load active deliveries");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadShipments();
  }, [routeShipmentId]);

  const activeShipment = shipments.find((s) => s._id === selectedId) || null;

  useEffect(() => {
    if (activeShipment) {
      setRecipientName(activeShipment.recipientName || "");
      setOtp("");
      setNotes("");
      setPhotoFile(null);
      setPhotoPreviewUrl("");
    }
  }, [selectedId]);

  useEffect(() => () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  function handlePhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  }

  async function handleSendOtp() {
    if (!activeShipment) return;
    setSendingOtp(true);
    setError("");
    setStatusMessage("");
    try {
      const res = await apiRequest(`/shipments/${activeShipment._id}/otp/send`, { method: "POST" });
      setStatusMessage(
        res?.sent
          ? `Delivery OTP sent to client (${res.provider}).`
          : "OTP generated (no recipient phone configured)."
      );
    } catch (err) {
      setError(err.message || "Failed to send OTP");
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!activeShipment) return;
    setSubmitting(true);
    setError("");
    setStatusMessage("");

    try {
      let photoUrl = "";
      if (photoFile) {
        const uploaded = await uploadPodPhoto(activeShipment._id, photoFile);
        photoUrl = uploaded?.photoUrl || "";
      }

      const body = {
        recipientName: recipientName.trim(),
        condition,
        deliveryLocation: activeShipment.destination,
        notes: notes.trim(),
        ...(photoUrl ? { photoUrl } : {}),
        ...(otp.trim() ? { otp: otp.trim() } : {})
      };

      await apiRequest(`/shipments/${activeShipment._id}/pod`, {
        method: "POST",
        body
      });

      setStatusMessage(`Delivery confirmed for ${activeShipment.trackingNumber}.`);
      setOtp("");
      setPhotoFile(null);
      setPhotoPreviewUrl("");
      await loadShipments();
    } catch (err) {
      setError(err.message || "Failed to record Proof of Delivery");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          eyebrow="Agent / Admin Delivery Console"
          title="Driver Delivery & POD"
          subtitle="Operations-authenticated POD verification: verify client OTP and capture photo proof."
        />
        <button
          type="button"
          onClick={loadShipments}
          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{statusMessage}</AlertBanner>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 shadow-sm">
          Loading active deliveries...
        </div>
      ) : shipments.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
          No active deliveries pending Proof of Delivery.
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Select Active Delivery
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
            >
              {shipments.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.trackingNumber} — {s.destination} ({s.status.replace(/_/g, " ")})
                </option>
              ))}
            </select>
          </div>

          {activeShipment && (
            <form
              onSubmit={handleSubmit}
              className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-600">
                    {activeShipment.trackingNumber}
                  </div>
                  <div className="mt-1 text-base font-semibold text-slate-900">
                    {activeShipment.origin} → {activeShipment.destination}
                  </div>
                  {activeShipment.recipientPhone && (
                    <div className="mt-0.5 text-xs text-slate-500">
                      Client Phone: {activeShipment.recipientPhone}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={sendingOtp || !activeShipment.recipientPhone}
                    onClick={handleSendOtp}
                    className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                  >
                    {sendingOtp ? "Sending..." : "Send / Resend OTP"}
                  </button>
                  <Link
                    to={`/shipments/${activeShipment._id}`}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Details
                  </Link>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Client Delivery OTP (6 digits)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  placeholder="Enter 6-digit OTP if required"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-lg font-mono tracking-widest text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Photo Proof
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={handlePhotoChange}
                  className="block w-full text-sm text-slate-600 file:mr-4 file:rounded-lg file:border file:border-slate-200 file:bg-slate-100 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                />
                {photoPreviewUrl && (
                  <img
                    src={photoPreviewUrl}
                    alt="POD preview"
                    className="mt-3 max-h-56 w-full rounded-lg border border-slate-200 object-cover"
                  />
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Recipient Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Delivery Condition
                  </label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                  >
                    <option value="intact">Intact</option>
                    <option value="damaged">Damaged</option>
                    <option value="partial">Partial</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Driver Notes
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional drop-off notes"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-orange-500 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 disabled:opacity-50"
              >
                {submitting ? "Submitting Proof of Delivery..." : "Confirm Delivery"}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
