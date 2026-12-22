export default function PaginationBar({ page, pages, loading, onPageChange }) {
  const safePages = Math.max(pages || 1, 1);
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4">
      <p className="text-xs text-slate-500 tabular-nums">
        Page {page} of {safePages}
      </p>
      <div className="flex gap-2">
        <button
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          disabled={page <= 1 || loading}
          onClick={() => onPageChange(page - 1)}
          type="button"
        >
          Previous
        </button>
        <button
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          disabled={page >= safePages || loading}
          onClick={() => onPageChange(page + 1)}
          type="button"
        >
          Next
        </button>
      </div>
    </div>
  );
}
