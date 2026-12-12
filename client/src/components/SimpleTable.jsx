export default function SimpleTable({ name, columns, rows }) {
  return (
    <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 bg-white focus-visible:outline-offset-2" role="region" aria-label={name} tabIndex={0}>
      <table className="data-table w-full min-w-[640px] text-left text-sm">
        <caption className="sr-only">{name}</caption>
        <thead className="sticky top-0 border-b border-slate-200 text-xs uppercase tracking-wide text-slate-600">
          <tr>
            {columns.map((column) => (
              <th scope="col" className="px-4 py-3.5 font-semibold sm:px-5" key={column.key}>{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {(rows || []).map((row, index) => (
            <tr className="transition-colors" key={row._id || index}>
              {columns.map((column) => (
                <td className="px-4 py-4 align-top text-slate-600 sm:px-5" key={column.key}>{column.render ? column.render(row) : row[column.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!(rows || []).length && (
        <div className="bg-slate-50/50 px-4 py-12 text-center text-sm text-slate-500">No records to display.</div>
      )}
    </div>
  );
}
