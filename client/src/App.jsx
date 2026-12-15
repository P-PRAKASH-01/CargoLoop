import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.jsx";
import { RequireAuth, RequireGuest } from "./auth/RouteGuards.jsx";
import AppShell from "./components/AppShell.jsx";
import { LoginPage, RegisterPage } from "./pages/AuthPages.jsx";
import ExceptionDetailPage from "./pages/ExceptionDetailPage.jsx";
import ExceptionFormPage from "./pages/ExceptionFormPage.jsx";
import ExceptionsPage from "./pages/ExceptionsPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import ShipmentDetailPage from "./pages/ShipmentDetailPage.jsx";
import ShipmentFormPage from "./pages/ShipmentFormPage.jsx";
import ShipmentsPage from "./pages/ShipmentsPage.jsx";

function SectionPlaceholder({ title }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">CargoLoop workspace</p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-500">This workspace view is being connected.</p>
    </section>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<RequireGuest />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>
          <Route element={<RequireAuth />}>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="shipments" element={<ShipmentsPage />} />
              <Route path="shipments/:id" element={<ShipmentDetailPage />} />
              <Route element={<RequireAuth roles={["admin"]} />}>
                <Route path="shipments/new" element={<ShipmentFormPage />} />
                <Route path="shipments/:id/edit" element={<ShipmentFormPage />} />
              </Route>
              <Route path="exceptions" element={<ExceptionsPage />} />
              <Route path="exceptions/new" element={<ExceptionFormPage />} />
              <Route path="exceptions/:id" element={<ExceptionDetailPage />} />
              <Route path="reports" element={<ReportsPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
