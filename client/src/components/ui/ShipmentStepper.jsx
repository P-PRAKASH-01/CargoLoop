const STAGES = [
  { key: "created", label: "Registered" },
  { key: "picked_up", label: "Picked up" },
  { key: "in_transit", label: "In transit" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" }
];

const STAGE_INDEX = {
  created: 0,
  picked_up: 1,
  in_transit: 2,
  delayed: 2,
  out_for_delivery: 3,
  delivered: 4,
  cancelled: -1
};

export default function ShipmentStepper({ status }) {
  const activeIndex = STAGE_INDEX[status] ?? 0;
  const isDelayed = status === "delayed";
  const isCancelled = status === "cancelled";

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Delivery progress</p>
        {isDelayed && (
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
            Transit delayed — active monitoring
          </span>
        )}
        {isCancelled && (
          <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
            Shipment cancelled
          </span>
        )}
      </div>

      <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {STAGES.map((stage, index) => {
          const completed = !isCancelled && activeIndex > index;
          const current = !isCancelled && activeIndex === index;
          const nodeClass = isCancelled
            ? "border-slate-200 bg-slate-100 text-slate-400"
            : completed
              ? "border-emerald-600 bg-emerald-600 text-white"
              : current
                ? isDelayed
                  ? "border-amber-500 bg-amber-500 text-white ring-4 ring-amber-500/20"
                  : "border-orange-600 bg-orange-600 text-white ring-4 ring-orange-500/20"
                : "border-slate-200 bg-white text-slate-400";

          return (
            <li className="flex items-center gap-2.5" key={stage.key}>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-bold transition ${nodeClass}`}>
                {completed ? "✓" : index + 1}
              </span>
              <span className={`text-xs font-semibold ${current || completed ? "text-slate-900" : "text-slate-400"}`}>
                {stage.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
