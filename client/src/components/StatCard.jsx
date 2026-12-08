export default function StatCard({ label, value, helper, icon: Icon, tone = "default" }) {
  const toneClass = tone === "ai" ? "border-brand-100 bg-brand-50 text-brand-700" : "border-slate-200 bg-slate-50 text-slate-600";
  return (
    <div className="premium-card stat-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="min-h-10 text-sm font-medium text-slate-600">{label}</p>
          <p className="mt-2 break-words text-2xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-3xl">{value ?? 0}</p>
        </div>
        {Icon && (
          <span className={`hidden h-10 w-10 shrink-0 place-items-center rounded-xl border sm:grid ${toneClass}`}>
            <Icon size={19} aria-hidden="true" />
          </span>
        )}
      </div>
      {helper && <p className="mt-3 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">{helper}</p>}
    </div>
  );
}
