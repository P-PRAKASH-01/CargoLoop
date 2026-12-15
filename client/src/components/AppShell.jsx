import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";

const navItems = [
  { label: "Overview", to: "/", icon: "◫" },
  { label: "Shipments", to: "/shipments", icon: "▣" },
  { label: "Exceptions", to: "/exceptions", icon: "△" },
  { label: "Reports", to: "/reports", icon: "▤" }
];

export default function AppShell() {
  const { user, logout } = useAuth();
  const [logoutError, setLogoutError] = useState("");

  async function handleLogout() {
    setLogoutError("");
    try {
      await logout();
    } catch (error) {
      setLogoutError(error.message);
    }
  }

  return (
    <div className="min-h-screen bg-[#f3f6fa] text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-[#101c2d] text-slate-300 lg:flex">
        <div className="flex h-20 items-center gap-3 border-b border-white/10 px-6">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-400 text-lg font-black text-slate-950">
            C
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight text-white">CargoLoop</p>
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Operations</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-6">
          <p className="px-3 pb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
            Workspace
          </p>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) => [
                "flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition",
                isActive
                  ? "bg-cyan-400/10 text-cyan-300"
                  : "text-slate-400 hover:bg-white/5 hover:text-white"
              ].join(" ")}
            >
              <span className="w-5 text-center text-base" aria-hidden="true">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-white/5 p-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-700 text-sm font-bold text-white">
              {user.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-xs capitalize text-slate-500">{user.role}</p>
            </div>
            <button
              className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white"
              onClick={handleLogout}
              type="button"
            >
              Log out
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-10 flex min-h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-5 backdrop-blur md:px-8">
          <div>
            <p className="text-xs font-medium text-slate-400">CargoLoop / Operations</p>
            <p className="text-sm font-semibold text-slate-800">Shipment control center</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 sm:inline-flex">
              <span className="mr-2 mt-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
              System ready
            </span>
            <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-600 lg:hidden">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <button
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              onClick={logout}
              type="button"
            >
              Log out
            </button>
          </div>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) => [
                "shrink-0 rounded-lg px-3 py-2 text-xs font-semibold",
                isActive ? "bg-cyan-50 text-cyan-800" : "text-slate-500"
              ].join(" ")}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <main className="mx-auto max-w-[1440px] px-5 py-7 md:px-8 md:py-9">
          {logoutError && <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{logoutError}</p>}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
