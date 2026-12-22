import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";

const navGroups = [
  {
    label: "Command Center",
    items: [
      { label: "Control Tower", to: "/", icon: "◫", end: true }
    ]
  },
  {
    label: "Operations",
    items: [
      { label: "Orders", to: "/orders", icon: "▤" },
      { label: "Shipments", to: "/shipments", icon: "▣" },
      { label: "Dispatch Board", to: "/dispatch", icon: "⇄" },
      { label: "Live Operations", to: "/operations", icon: "◎" },
      { label: "Driver POD", to: "/driver", icon: "✓" }
    ]
  },
  {
    label: "Resources",
    items: [
      { label: "Customers", to: "/customers", icon: "◩" },
      { label: "Fleet & Drivers", to: "/fleet", icon: "◈" }
    ]
  },
  {
    label: "Governance & Insights",
    items: [
      { label: "Exceptions", to: "/exceptions", icon: "△" },
      { label: "Analytics", to: "/reports", icon: "▥" },
      { label: "Audit Logs", to: "/audit-logs", icon: "≡", roles: ["admin"] }
    ]
  }
];

export default function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState("");
  const [logoutPending, setLogoutPending] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifData, setNotifData] = useState({ summary: { total: 0, critical: 0 }, notifications: [] });
  const searchRef = useRef(null);
  const notifRef = useRef(null);
  const logoutInProgress = useRef(false);

  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.roles || item.roles.includes(user.role))
    }))
    .filter((group) => group.items.length > 0);

  useEffect(() => {
    function onKeyDown(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") {
        setNotifOpen(false);
      }
    }
    function onClickOutside(event) {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    apiRequest("/notifications", { signal: controller.signal })
      .then((data) => {
        if (active) setNotifData(data);
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  function handleQuickSearch(event) {
    event.preventDefault();
    const term = quickSearch.trim();
    if (!term) return;
    navigate(`/shipments?q=${encodeURIComponent(term)}`);
    setQuickSearch("");
    searchRef.current?.blur();
  }

  async function handleLogout() {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    setLogoutError("");
    setLogoutPending(true);
    try {
      await logout();
    } catch (error) {
      setLogoutError(error.message);
    } finally {
      logoutInProgress.current = false;
      setLogoutPending(false);
    }
  }

  const sidebarContent = (onNavigate) => (
    <>
      <div className="flex h-20 items-center justify-between border-b border-white/10 px-6">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-600 text-lg font-black text-white shadow-md shadow-orange-950/30">
            C
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight text-white">CargoLoop</p>
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-400">Control Tower</p>
          </div>
        </div>
        {onNavigate && (
          <button
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            onClick={onNavigate}
            type="button"
          >
            ✕
          </button>
        )}
      </div>
      <nav className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-3 py-5">
        {visibleGroups.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
              {group.label}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={Boolean(item.end)}
                  onClick={onNavigate}
                  className={({ isActive }) => [
                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition",
                    isActive
                      ? "border-l-2 border-orange-500 bg-orange-500/15 text-orange-300 shadow-sm"
                      : "text-slate-400 hover:bg-white/5 hover:text-white"
                  ].join(" ")}
                >
                  <span className="w-5 text-center text-sm" aria-hidden="true">{item.icon}</span>
                  {item.label}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 p-4">
        <div className="mb-3 px-2">
          <NavLink
            className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
            to="/track"
            onClick={onNavigate}
          >
            <span>Public Tracking Portal</span>
            <span aria-hidden="true">↗</span>
          </NavLink>
        </div>
        <div className="flex items-center gap-3 rounded-xl bg-white/5 p-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-700 text-sm font-bold text-white">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{user.name}</p>
            <p className="truncate text-xs capitalize text-slate-400">{user.role}</p>
          </div>
          <button
            className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white"
            disabled={logoutPending}
            onClick={handleLogout}
            type="button"
          >
            {logoutPending ? "…" : "Log out"}
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#f4f6f9] text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-[#0f172a] text-slate-300 lg:flex">
        {sidebarContent()}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-50 flex w-72 max-w-[85vw] flex-col bg-[#0f172a] text-slate-300 shadow-2xl">
            {sidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-10 flex min-h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <button
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
              type="button"
            >
              ☰
            </button>
            <div className="hidden sm:block">
              <p className="text-[11px] font-medium text-slate-400">CargoLoop / Control Tower</p>
              <p className="text-sm font-semibold text-slate-800">Operations Workspace</p>
            </div>
          </div>

          <form className="flex-1 max-w-md" onSubmit={handleQuickSearch}>
            <div className="relative">
              <input
                ref={searchRef}
                aria-label="Quick search shipments"
                className="w-full rounded-lg border border-slate-200 bg-slate-50/80 py-2 pl-3.5 pr-16 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-orange-500 focus:bg-white focus:ring-4 focus:ring-orange-500/10"
                placeholder="Quick search tracking # (CL-...) or route"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
                Ctrl K
              </kbd>
            </div>
          </form>

          <div className="flex items-center gap-3">
            <div className="relative" ref={notifRef}>
              <button
                aria-label="Late shipment and operational alerts"
                className="relative rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                onClick={() => setNotifOpen((open) => !open)}
                type="button"
              >
                <span aria-hidden="true">🔔</span>
                {notifData.summary.total > 0 && (
                  <span className={`ml-1.5 inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white ${notifData.summary.critical > 0 ? "bg-rose-600" : "bg-orange-600"}`}>
                    {notifData.summary.total}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 z-30 mt-2 w-80 sm:w-96 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-700">Operational Alerts</p>
                      <p className="text-[11px] text-slate-500">
                        {notifData.summary.lateShipments || 0} late shipments · {notifData.summary.urgentExceptions || 0} urgent exceptions
                      </p>
                    </div>
                    <Link className="text-xs font-semibold text-orange-700 hover:underline" onClick={() => setNotifOpen(false)} to="/operations">
                      Live Ops →
                    </Link>
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {notifData.notifications.length === 0 ? (
                      <p className="px-4 py-8 text-center text-xs text-slate-500">
                        All shipments and dispatches are on schedule.
                      </p>
                    ) : (
                      notifData.notifications.map((item) => (
                        <Link
                          className="block px-4 py-3 hover:bg-slate-50"
                          key={item.id}
                          onClick={() => setNotifOpen(false)}
                          to={item.link}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${item.severity === "critical" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                              {item.severity}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(item.occurredAt).toLocaleDateString()}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs font-semibold text-slate-900">{item.title}</p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">{item.detail}</p>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <span className="hidden items-center rounded-full border border-emerald-200 bg-emerald-50/70 px-3 py-1 text-xs font-semibold text-emerald-700 md:inline-flex">
              <span className="mr-2 h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              Live DB Connected
            </span>
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-8 md:py-8">
          {logoutError && <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{logoutError}</p>}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
