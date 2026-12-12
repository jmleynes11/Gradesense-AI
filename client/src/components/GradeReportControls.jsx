import StatusBadge from "./StatusBadge";

export const gradeStatusLabels = {
  graded: "Graded", pending_grading: "Pending Grading", partially_graded: "Partially Graded",
  not_submitted: "Not Submitted", not_assigned: "Not Assigned",
};
const types = ["quiz", "seatwork", "assignment", "exam", "activity", "programming"];

export const gradePercent = (value) => Number.isFinite(value) ? `${value.toFixed(2)}%` : "—";
export const gradePoints = (value) => Number.isFinite(value) ? String(value) : "—";
export const gradeDate = (value) => value ? new Date(value).toLocaleString() : "—";

export function GradeStatus({ status }) {
  const color = ["not_submitted", "not_assigned"].includes(status) ? "draft" : status;
  return <StatusBadge value={color} label={gradeStatusLabels[status]} />;
}

export function ResultStatus({ result }) {
  const previous = result.contribution && result.latest?._id !== result.contribution._id;
  return <div className="space-y-1"><GradeStatus status={result.status} />
    {previous && <p className="text-xs text-slate-600">Attempt {result.contribution.attemptNumber} grade retained</p>}
  </div>;
}

export function GradeFilters({ filters, options, onChange, teacher = false }) {
  const select = (label, name, items, format) => <label className="label min-w-0">{label}
    <select aria-label={label} className="field" value={filters[name] || ""} onChange={(event) => onChange(name, event.target.value)}>
      <option value="">All</option>
      {items.map((item) => <option key={item._id} value={item._id}>{format(item)}</option>)}
    </select>
  </label>;
  return <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {select("Subject", "subject", options?.subjects || [], (item) => item.name)}
    {select("Assessment", "assessment", options?.assessments || [], (item) => item.title)}
    {teacher && select("Student", "student", options?.students || [], (item) => [item.name, item.studentNumber].filter(Boolean).join(" · "))}
    {select("Assessment type", "assessmentType", types.map((_id) => ({ _id })), ({ _id }) => _id[0].toUpperCase() + _id.slice(1))}
    {select("Grading status", "status", Object.keys(gradeStatusLabels).filter((_id) => _id !== "not_assigned" && (teacher || _id !== "not_submitted"))
      .map((_id) => ({ _id })), ({ _id }) => gradeStatusLabels[_id])}
    {[["Completion date from", "dateFrom"], ["Completion date through", "dateTo"]].map(([label, key]) =>
      <label className="label min-w-0" key={key}>{label}
        <input className="field" type="date" value={filters[key] || ""} onChange={(event) => onChange(key, event.target.value)} />
      </label>)}
  </div>;
}

export function GradePagination({ data, onPage }) {
  if (!data?.total) return null;
  return <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
    <span>{(data.page - 1) * data.limit + 1}–{Math.min(data.page * data.limit, data.total)} of {data.total}</span>
    <div className="flex gap-2">
      <button className="btn-neutral px-3 py-2 disabled:opacity-50" type="button" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous</button>
      <button className="btn-neutral px-3 py-2 disabled:opacity-50" type="button" disabled={!data.hasMore} onClick={() => onPage(data.page + 1)}>Next</button>
    </div>
  </div>;
}

export function GradeExportActions({ downloading, disabled, onExport }) {
  return <div className="flex flex-wrap gap-2">
    {[["PDF", "pdf"], ["Excel", "excel"]].map(([label, type]) =>
      <button className="btn-neutral px-3 py-2 text-sm disabled:opacity-50" type="button" key={type}
        aria-busy={downloading === type} disabled={Boolean(downloading) || disabled} onClick={() => onExport(type)}>
        {downloading === type ? `Preparing ${label}…` : `Export ${label}`}
      </button>)}
  </div>;
}
