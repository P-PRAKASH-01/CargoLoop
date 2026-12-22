import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.jsx";
import { RequireAuth, RequireGuest } from "./auth/RouteGuards.jsx";
import AppShell from "./components/AppShell.jsx";
import AuditLogsPage from "./pages/AuditLogsPage.jsx";
import { LoginPage, RegisterPage } from "./pages/AuthPages.jsx";
import CustomerDetailPage from "./pages/CustomerDetailPage.jsx";
import CustomersPage from "./pages/CustomersPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import DispatchPage from "./pages/DispatchPage.jsx";
import DriverPodPage from "./pages/DriverPodPage.jsx";
import ExceptionDetailPage from "./pages/ExceptionDetailPage.jsx";
import ExceptionFormPage from "./pages/ExceptionFormPage.jsx";
import ExceptionsPage from "./pages/ExceptionsPage.jsx";
import FleetPage from "./pages/FleetPage.jsx";
import LiveOperationsPage from "./pages/LiveOperationsPage.jsx";
import OrderDetailPage from "./pages/OrderDetailPage.jsx";
import OrdersPage from "./pages/OrdersPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import ShipmentDetailPage from "./pages/ShipmentDetailPage.jsx";
import ShipmentFormPage from "./pages/ShipmentFormPage.jsx";
import ShipmentsPage from "./pages/ShipmentsPage.jsx";
import TrackShipmentPage from "./pages/TrackShipmentPage.jsx";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/track" element={<TrackShipmentPage />} />
          <Route path="/track/:trackingNumber" element={<TrackShipmentPage />} />
          <Route element={<RequireGuest />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>
          <Route element={<RequireAuth />}>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="customers" element={<CustomersPage />} />
              <Route path="customers/:id" element={<CustomerDetailPage />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="orders/:id" element={<OrderDetailPage />} />
              <Route path="fleet" element={<FleetPage />} />
              <Route path="dispatch" element={<DispatchPage />} />
              <Route path="operations" element={<LiveOperationsPage />} />
              <Route path="driver" element={<DriverPodPage />} />
              <Route path="driver/:id" element={<DriverPodPage />} />
              <Route path="shipments" element={<ShipmentsPage />} />
              <Route path="shipments/:id" element={<ShipmentDetailPage />} />
              <Route element={<RequireAuth roles={["admin"]} />}>
                <Route path="shipments/new" element={<ShipmentFormPage />} />
                <Route path="shipments/:id/edit" element={<ShipmentFormPage />} />
                <Route path="audit-logs" element={<AuditLogsPage />} />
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
