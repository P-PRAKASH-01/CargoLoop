import React from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";

function App() {
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <div className="mx-auto max-w-5xl px-6 py-16">
        <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-cyan-400">
          Logistics operations
        </p>
        <h1 className="text-4xl font-bold">CargoLoop</h1>
        <p className="mt-4 max-w-xl text-slate-300">
          Shipment exception management workspace
        </p>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
