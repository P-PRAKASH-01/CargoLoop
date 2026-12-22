import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";

function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <main className="grid min-h-screen bg-[#f3f6fa] lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden overflow-hidden bg-[#101c2d] px-14 py-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full border border-cyan-300/10" />
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full border border-cyan-300/10" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-orange-500 text-xl font-black text-white">C</div>
          <span className="text-xl font-bold tracking-tight">CargoLoop</span>
        </div>
        <div className="relative max-w-xl pb-16">
          <p className="mb-5 text-xs font-bold uppercase tracking-[0.2em] text-orange-400">Logistics Control Tower</p>
          <h1 className="text-5xl font-semibold leading-tight tracking-tight">
            Keep every shipment moving.
          </h1>
          <p className="mt-6 max-w-md text-base leading-7 text-slate-400">
            Track progress, coordinate exceptions, and give your operations team a clear path to resolution.
          </p>
        </div>
        <p className="relative text-xs text-slate-500">
          CargoLoop · Shipment operations platform · <Link className="font-semibold text-orange-400 hover:text-orange-300" to="/track">Public Tracking Portal →</Link>
        </p>
      </section>
      <section className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-10 lg:hidden">
            <div className="inline-grid h-10 w-10 place-items-center rounded-xl bg-[#101c2d] font-black text-cyan-300">C</div>
            <span className="ml-3 text-lg font-bold text-slate-900">CargoLoop</span>
          </div>
          <div className="mb-8">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-orange-600">Operations workspace</p>
            <h2 className="text-3xl font-semibold tracking-tight text-slate-900">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{subtitle}</p>
          </div>
          {children}
          <div className="mt-7 text-center text-sm text-slate-500">{footer}</div>
        </div>
      </section>
    </main>
  );
}

function AuthField({ label, type, value, onChange, autoComplete, required = true }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-slate-700">{label}</span>
      <input
        className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"
        type={type}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        required={required}
      />
    </label>
  );
}

export function LoginPage() {
  const { login, sessionError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login({ email, password });
      navigate(location.state?.from || "/", { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to monitor shipments and manage delivery exceptions."
      footer={<>New to CargoLoop? <Link className="font-semibold text-orange-700 hover:text-orange-900" to="/register">Create an agent account</Link> · <Link className="font-semibold text-slate-700 hover:text-slate-900" to="/track">Track a shipment</Link></>}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        {(error || sessionError) && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error || sessionError}</p>}
        <AuthField label="Work email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
        <AuthField label="Password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
        <button
          className="w-full rounded-lg bg-[#122138] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b304d] focus:outline-none focus:ring-4 focus:ring-cyan-600/20 disabled:cursor-wait disabled:opacity-60"
          disabled={submitting}
          type="submit"
        >
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await register({ name, email, password });
      navigate("/", { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Register as an operations agent to join your CargoLoop workspace."
      footer={<>Already registered? <Link className="font-semibold text-cyan-800 hover:text-cyan-950" to="/login">Sign in</Link></>}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
        <AuthField label="Full name" type="text" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
        <AuthField label="Work email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
        <AuthField label="Password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
        <p className="-mt-2 text-xs text-slate-500">Use at least 8 characters.</p>
        <button
          className="w-full rounded-lg bg-[#122138] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b304d] focus:outline-none focus:ring-4 focus:ring-cyan-600/20 disabled:cursor-wait disabled:opacity-60"
          disabled={submitting}
          type="submit"
        >
          {submitting ? "Creating account…" : "Create agent account"}
        </button>
      </form>
    </AuthLayout>
  );
}
