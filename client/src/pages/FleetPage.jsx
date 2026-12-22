import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import AlertBanner from "../components/ui/AlertBanner.jsx";
import PageHeader from "../components/ui/PageHeader.jsx";
import StatusBadge from "../components/ui/StatusBadge.jsx";
import { apiRequest } from "../lib/api.js";

export default function FleetPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState("vehicles");
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const [vehicleForm, setVehicleForm] = useState({
    unitCode: "",
    licensePlate: "",
    type: "box_truck",
    capacityKg: "5000",
    homeHub: ""
  });
  const [driverForm, setDriverForm] = useState({
    employeeCode: "",
    fullName: "",
    phone: "",
    licenseNumber: ""
  });

  const loadFleet = useCallback(async (signal) => {
    const [vData, dData] = await Promise.all([
      apiRequest("/fleet/vehicles?limit=100", { signal }),
      apiRequest("/fleet/drivers?limit=100", { signal })
    ]);
    setVehicles(vData.vehicles);
    setDrivers(dData.drivers);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    loadFleet(controller.signal)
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
  }, [loadFleet]);

  async function addVehicle(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/fleet/vehicles", {
        method: "POST",
        body: { ...vehicleForm, capacityKg: Number(vehicleForm.capacityKg) }
      });
      setVehicleForm({ unitCode: "", licensePlate: "", type: "box_truck", capacityKg: "5000", homeHub: "" });
      setNotice("Vehicle registered.");
      await loadFleet();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function addDriver(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/fleet/drivers", { method: "POST", body: driverForm });
      setDriverForm({ employeeCode: "", fullName: "", phone: "", licenseNumber: "" });
      setNotice("Driver registered.");
      await loadFleet();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleVehicleStatus(vehicle, status) {
    setError("");
    try {
      await apiRequest(`/fleet/vehicles/${vehicle._id}`, { method: "PATCH", body: { status } });
      await loadFleet();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Resources"
        title="Fleet & Drivers"
        subtitle="Manage vehicles, capacity, maintenance status, and driver availability."
        actions={
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
            {["vehicles", "drivers"].map((key) => (
              <button
                key={key}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold capitalize ${tab === key ? "bg-[#0f172a] text-white" : "text-slate-600"}`}
                onClick={() => setTab(key)}
                type="button"
              >
                {key} ({key === "vehicles" ? vehicles.length : drivers.length})
              </button>
            ))}
          </div>
        }
      />

      <AlertBanner variant="error">{error}</AlertBanner>
      <AlertBanner variant="success">{notice}</AlertBanner>

      {tab === "vehicles" ? (
        <div className="space-y-6">
          {user.role === "admin" && (
            <form className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-6" onSubmit={addVehicle}>
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Unit code (TRK-101)" required value={vehicleForm.unitCode} onChange={(e) => setVehicleForm({ ...vehicleForm, unitCode: e.target.value })} />
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="License plate" required value={vehicleForm.licensePlate} onChange={(e) => setVehicleForm({ ...vehicleForm, licensePlate: e.target.value })} />
              <select className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={vehicleForm.type} onChange={(e) => setVehicleForm({ ...vehicleForm, type: e.target.value })}>
                {["van", "box_truck", "semi_trailer", "reefer"].map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" type="number" min="1" placeholder="Capacity (kg)" required value={vehicleForm.capacityKg} onChange={(e) => setVehicleForm({ ...vehicleForm, capacityKg: e.target.value })} />
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Home hub" required value={vehicleForm.homeHub} onChange={(e) => setVehicleForm({ ...vehicleForm, homeHub: e.target.value })} />
              <button className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60" disabled={saving} type="submit">
                Add vehicle
              </button>
            </form>
          )}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Unit</th>
                    <th className="px-5 py-3">Plate</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3">Capacity</th>
                    <th className="px-5 py-3">Home Hub</th>
                    <th className="px-5 py-3">Status</th>
                    {user.role === "admin" && <th className="px-5 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!loading && vehicles.length === 0 && (
                    <tr><td className="px-5 py-10 text-center text-slate-500" colSpan="7">No vehicles registered.</td></tr>
                  )}
                  {vehicles.map((v) => (
                    <tr key={v._id}>
                      <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-800">{v.unitCode}</td>
                      <td className="px-5 py-4 text-slate-600">{v.licensePlate}</td>
                      <td className="px-5 py-4 text-slate-600 capitalize">{v.type.replace("_", " ")}</td>
                      <td className="px-5 py-4 text-slate-600 tabular-nums">{v.capacityKg} kg</td>
                      <td className="px-5 py-4 text-slate-600">{v.homeHub}</td>
                      <td className="px-5 py-4"><StatusBadge value={v.status} /></td>
                      {user.role === "admin" && (
                        <td className="px-5 py-4 text-right">
                          {v.status === "available" && (
                            <button className="text-xs font-semibold text-amber-700 hover:underline" onClick={() => toggleVehicleStatus(v, "maintenance")} type="button">
                              Set maintenance
                            </button>
                          )}
                          {v.status === "maintenance" && (
                            <button className="text-xs font-semibold text-emerald-700 hover:underline" onClick={() => toggleVehicleStatus(v, "available")} type="button">
                              Mark available
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {user.role === "admin" && (
            <form className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-5" onSubmit={addDriver}>
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Code (DRV-201)" required value={driverForm.employeeCode} onChange={(e) => setDriverForm({ ...driverForm, employeeCode: e.target.value })} />
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Full name" required value={driverForm.fullName} onChange={(e) => setDriverForm({ ...driverForm, fullName: e.target.value })} />
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Phone" required value={driverForm.phone} onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })} />
              <input className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="License number" required value={driverForm.licenseNumber} onChange={(e) => setDriverForm({ ...driverForm, licenseNumber: e.target.value })} />
              <button className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60" disabled={saving} type="submit">
                Add driver
              </button>
            </form>
          )}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Code</th>
                    <th className="px-5 py-3">Name</th>
                    <th className="px-5 py-3">Phone</th>
                    <th className="px-5 py-3">License #</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!loading && drivers.length === 0 && (
                    <tr><td className="px-5 py-10 text-center text-slate-500" colSpan="5">No drivers registered.</td></tr>
                  )}
                  {drivers.map((d) => (
                    <tr key={d._id}>
                      <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-800">{d.employeeCode}</td>
                      <td className="px-5 py-4 font-semibold text-slate-900">{d.fullName}</td>
                      <td className="px-5 py-4 text-slate-600">{d.phone}</td>
                      <td className="px-5 py-4 font-mono text-xs text-slate-600">{d.licenseNumber}</td>
                      <td className="px-5 py-4"><StatusBadge value={d.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
