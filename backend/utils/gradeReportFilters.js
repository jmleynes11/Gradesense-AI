const { objectId, pagination } = require("./queryOptions");
const { httpError } = require("./subjectReference");
const { assessmentTypes, gradeStatuses, gradeStudentName } = require("../services/gradeReportData");

function reportTimeZone(value = "Asia/Manila") {
  if (typeof value === "string") {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return value;
    } catch { /* Reject invalid values consistently on previews and exports. */ }
  }
  throw httpError("Invalid report time zone.", 400, "INVALID_TIME_ZONE");
}

function calendarDate(value, field) {
  if (value === undefined || value === "") return undefined;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
  }
  throw httpError(`Invalid ${field}. Use YYYY-MM-DD.`);
}

function gradeFilters(query, { allowStudent = false } = {}) {
  const filters = {};
  for (const name of ["subject", "assessment", ...(allowStudent ? ["student"] : [])]) {
    if (query[name] !== undefined && query[name] !== "") filters[name] = objectId(query[name], name);
  }
  if (query.assessmentType) {
    if (!assessmentTypes.includes(query.assessmentType)) throw httpError("Invalid assessment type.");
    filters.assessmentType = query.assessmentType;
  }
  if (query.status) {
    if (typeof query.status !== "string" || !Object.hasOwn(gradeStatuses, query.status)) throw httpError("Invalid grading status.");
    filters.status = query.status;
  }
  filters.dateFrom = calendarDate(query.dateFrom, "start date");
  filters.dateTo = calendarDate(query.dateTo, "end date");
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) throw httpError("Start date must be on or before end date.");
  filters.timeZone = reportTimeZone(query.timeZone || undefined);
  return filters;
}

function matchesGrade(filters) {
  const formatter = new Intl.DateTimeFormat("en", { timeZone: filters.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return (status, submittedAt) => {
    if (filters.status && status !== filters.status) return false;
    if (!filters.dateFrom && !filters.dateTo) return true;
    if (!submittedAt) return false;
    const fields = Object.fromEntries(formatter.formatToParts(submittedAt).map(({ type, value }) => [type, value]));
    const day = `${fields.year}-${fields.month}-${fields.day}`;
    return (!filters.dateFrom || day >= filters.dateFrom) && (!filters.dateTo || day <= filters.dateTo);
  };
}

function gradePage(items, query) {
  const { page, limit, skip } = pagination(query);
  return { items: items.slice(skip, skip + limit), page, limit, total: items.length, hasMore: skip + limit < items.length };
}

function subjectReportFilters({ search = "", status = "", sort = "name" }) {
  if (typeof search !== "string" || search.length > 120) throw httpError("Student search must be at most 120 characters.");
  if (typeof status !== "string" || (status && !Object.hasOwn(gradeStatuses, status))) throw httpError("Invalid grading status.");
  if (!["name", "high", "low"].includes(sort)) throw httpError("Invalid grade sort order.");
  return { search: search.trim().normalize("NFKC").toLowerCase(), status, sort };
}

function subjectReportView(book, { search, status, sort }) {
  const rows = book.rows.filter((row) => (!status || row.totals.status === status)
    && gradeStudentName(row.student).normalize("NFKC").toLowerCase().includes(search));
  if (sort !== "name") rows.sort((left, right) => {
    const a = left.totals.percentage;
    const b = right.totals.percentage;
    if (a == null || b == null) return Number(a == null) - Number(b == null);
    return sort === "high" ? b - a : a - b;
  });
  return { ...book, subjectReport: true, rows, summary: { ...book.summary,
    studentsWithCompletedGrading: book.rows.filter((row) => row.totals.status === "graded").length } };
}

module.exports = { gradeFilters, matchesGrade, gradePage, reportTimeZone, subjectReportFilters, subjectReportView };
