import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";

export default function OrderDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [order, setOrder] = useState(null);
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadOrder = useCallback(async (signal) => {
    const data = await apiRequest(`/orders/${id}`, { signal });
    setOrder(data.order);
    setShipments(data.shipments);
  }, [id]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    loadOrder(controller.signal)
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
  }, [loadOrder]);

  async function generateShipment() {
    setCreating(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`/orders/${id}/shipments`, { method: "POST", body: {} });
      setNotice(`Generated shipment ${result.shipment.trackingNumber}.`);
      await loadOrder();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  if (loading) return <p className="py-12 text-center text-sm text-slate-500">Loading order…</p>;
  if (error && !order) {
    return (
      <div className="space-y-4">
        <Link className="text-sm font-medium text-orange-700" to="/orders">← Orders</Link>
        <AlertBanner variant="error">{error}</AlertBanner>
      </div>
    );
  }
  if (!order) return null;

  return (
    <div className="space-y-6">
      <Link className="text-sm font-medium text-orange-700 hover:text-orange-900" to="/orders">← All orders</Link>
      <PageHeader
        eyebrow={order.orderNumber}
        title={`${order.origin} → ${order.destination}`}
        subtitle={`Customer: ${order.customer?.companyName || "—"}`}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge value={order.priority} />
            <StatusBadge value={order.status} />
            {user.role === "admin" && !["cancelled", "completed"].includes(order.status) && (
              <button
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
                disabled={creating}
                onClick={generateShipment}
                type="button"
              >
                {creating ? "Generating…" : "Generate shipment"}
              </button>
            )}
          </div>
        }
      />

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{notice}</AlertBanner>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Linked shipments ({shipments.length})</h2>
        {shipments.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No shipments generated for this order yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {shipments.map((s) => (
              <li className="flex items-center justify-between py-3 text-sm" key={s._id}>
                <div>
                  <Link className="font-semibold text-orange-700 hover:text-orange-900" to={`/shipments/${s._id}`}>
                    {s.trackingNumber}
                  </Link>
                  <p className="text-xs text-slate-500">{s.origin} → {s.destination}</p>
                </div>
                <StatusBadge value={s.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
