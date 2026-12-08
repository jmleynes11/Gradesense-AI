export default function Panel({ title, eyebrow, children, actions, className = "" }) {
  return (
    <section className={`premium-card ${className}`}>
      <div className="panel-heading flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6 sm:py-5">
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-700">{eyebrow}</p>}
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        </div>
        {actions}
      </div>
      <div className="min-w-0 p-4 sm:p-6">{children}</div>
    </section>
  );
}
