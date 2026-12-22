import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";

export default function CustomerDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    apiRequest(`/customers/${id}`, { signal: controller.signal })
      .then((res) => {
        if (active) setData(res);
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
  }, [id]);

  if (loading) return <p className="py-12 text-center text-sm text-slate-500">Loading customer…</p>;
  if (error) {
    return (
      <div className="space-y-4">
        <Link className="text-sm font-medium text-orange-700" to="/customers">← Customers</Link>
        <AlertBanner variant="error">{error}</AlertBanner>
      </div>
    );
  }
  if (!data?.customer) return null;

  const { customer, recentOrders, recentShipments } = data;

  return (
    <div className="space-y-6">
      <Link className="text-sm font-medium text-orange-700 hover:text-orange-900" to="/customers">← All customers</Link>
      <PageHeader
        eyebrow={customer.customerCode}
        title={customer.companyName}
        subtitle={`${customer.contactName} · ${customer.email}${customer.phone ? ` · ${customer.phone}` : ""}`}
        actions={
          <div className="flex gap-2">
            <StatusBadge value={customer.slaTier} />
            <StatusBadge value={customer.status} />
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Recent orders</h2>
          {recentOrders.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No orders linked to this customer yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {recentOrders.map((order) => (
                <li className="flex items-center justify-between py-3 text-sm" key={order._id}>
                  <div>
                    <Link className="font-semibold text-orange-700 hover:text-orange-900" to={`/orders/${order._id}`}>
                      {order.orderNumber}
                    </Link>
                    <p className="text-xs text-slate-500">{order.origin} → {order.destination}</p>
                  </div>
                  <StatusBadge value={order.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Recent shipments</h2>
          {recentShipments.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No shipments linked to this customer yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {recentShipments.map((shipment) => (
                <li className="flex items-center justify-between py-3 text-sm" key={shipment._id}>
                  <div>
                    <Link className="font-semibold text-orange-700 hover:text-orange-900" to={`/shipments/${shipment._id}`}>
                      {shipment.trackingNumber}
                    </Link>
                    <p className="text-xs text-slate-500">{shipment.origin} → {shipment.destination}</p>
                  </div>
                  <StatusBadge value={shipment.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
