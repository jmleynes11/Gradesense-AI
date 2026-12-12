import { useState } from "react";
import { BarChart3, ClipboardCheck, GraduationCap, ListChecks, Target, Users } from "lucide-react";
import { GradePagination, GradeStatus, gradeDate, gradePercent, gradePoints } from "../../components/GradeReportControls";
import LoadingState from "../../components/LoadingState";
import PageHeader from "../../components/PageHeader";
import Panel from "../../components/Panel";
import SimpleTable from "../../components/SimpleTable";
import StatCard from "../../components/StatCard";
import { useAsyncData } from "../../hooks/useAsyncData";
import { api } from "../../services/api";

const sections = ["Overview", "Students", "Assessments", "Subjects"];
const types = ["quiz", "seatwork", "assignment", "exam", "activity", "programming"];
const formatType = (value) => value ? value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase()) : "Unknown";
const rateText = ({ count, total }) => `${count} of ${total}`;
const rateCell = (rate) => <>{gradePercent(rate.percentage)} <span className="whitespace-nowrap text-xs text-slate-500">({rateText(rate)})</span></>;
const gradeCell = (row) => <>{gradePercent(row.percentage)} <span className="whitespace-nowrap text-xs text-slate-500">({row.graded} graded)</span></>;
const actionStyle = "text-left font-semibold text-brand-700 hover:underline";

function PagedTable({ name, columns, rows }) {
  const [page, setPage] = useState(1);
  const limit = 20;
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / limit)));
  const start = (current - 1) * limit;
  return <>
    <SimpleTable name={name} columns={columns} rows={rows.slice(start, start + limit)} />
    {rows.length > limit && <GradePagination data={{ page: current, limit, total: rows.length, hasMore: start + limit < rows.length }} onPage={setPage} />}
  </>;
}

function AnalyticsChart({ title, rows, label = "Group", onSelect, note }) {
  const columns = [{ key: "label", label }, { key: "percentage", label: "Percentage", render: (row) => gradePercent(row.percentage) },
    { key: "sample", label: "Sample" }];
  const hasData = rows.some((row) => row.percentage !== null);
  return <Panel title={title} className="min-w-0">
    {note && <p className="mb-3 text-xs leading-5 text-slate-600">{note}</p>}
    {hasData ? <ul className="space-y-3">
      {rows.map((row) => {
        const content = <>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
            <span className="min-w-0 break-words font-semibold text-slate-900">{row.label}</span>
            <span className="tabular-nums text-slate-700">{gradePercent(row.percentage)}</span>
          </div>
          <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full rounded-full ${row.muted ? "bg-slate-500" : "bg-brand-600"}`} style={{ width: `${row.percentage ?? 0}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate-600">{row.sample}</p>
        </>;
        return <li key={row.key || row.label}>{onSelect ? <button type="button" onClick={() => onSelect(row.key)}
          className="w-full min-w-0 rounded-lg px-2 py-1 text-left hover:bg-brand-50">{content}</button> : <div>{content}</div>}</li>;
      })}
    </ul> : <p className="text-sm text-slate-600">No eligible results for this chart.</p>}
    {hasData && <details className="mt-4 min-w-0 text-sm"><summary className="cursor-pointer font-medium text-brand-700">View chart data</summary>
      <div className="mt-2"><SimpleTable name={`${title} chart data`} columns={columns} rows={rows} /></div>
    </details>}
  </Panel>;
}

function FilterField({ label, name, options, value, onChange }) {
  return <label className="label min-w-0">{label}
    <select className="field" aria-label={label} value={value || ""} onChange={(event) => onChange(name, event.target.value)}>
      <option value="">All</option>
      {options.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
    </select>
  </label>;
}

function Filters({ data, filters, onChange, onReset }) {
  const options = data?.options;
  const subjects = (options?.subjects || []).map((row) => ({ ...row, name: row.name + (row.archived ? " (archived)" : "") }));
  const names = new Map(subjects.map((subject) => [subject._id, subject.name]));
  const assessments = (options?.assessments || []).map((row) => ({ ...row,
    name: filters.subject || !names.has(row.subject) ? row.title : `${row.title} · ${names.get(row.subject)}` }));
  const topics = (data?.topics || []).map(({ key, label }) => ({ _id: key, name: label }));
  return <Panel title="Filters" actions={<button type="button" className="btn-neutral px-3 py-2 text-sm" onClick={onReset}>Reset filters</button>}>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[["Subject", "subject", subjects], ["Assessment", "assessment", assessments],
        ["Assessment type", "assessmentType", types.map((type) => ({ _id: type, name: formatType(type) }))],
        ["Student", "student", options?.students || []], ["Topic", "topic", topics]].map(([label, name, items]) =>
        <FilterField key={name} label={label} name={name} options={items} value={filters[name]} onChange={onChange} />)}
      {[["Assessment created from (UTC)", "dateFrom"], ["Assessment created through (UTC)", "dateTo"]].map(([label, name]) =>
        <label className="label min-w-0" key={name}>{label}<input className="field" type="date" value={filters[name] || ""}
          onChange={(event) => onChange(name, event.target.value)} /></label>)}
    </div>
    <p className="mt-3 text-xs leading-5 text-slate-600">Select an archived subject to include it. Topic selects assessments containing a recorded topic and narrows question analysis. Grades use the full assessment’s saved points.</p>
  </Panel>;
}

function Overview({ data, openAssessment }) {
  const m = data.summary;
  return <>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <StatCard icon={Users} label="Total Students" value={m.students} helper="Unique students on the selected subjects’ current rosters." />
      <StatCard icon={ListChecks} label="Total Assessments" value={m.assessments} helper="Assigned assessments in the selected scope." />
      <StatCard icon={BarChart3} label="Class Average" value={gradePercent(m.percentage)} tone="ai"
        helper={m.graded ? `${m.earned} earned ÷ ${m.possible} possible points across ${m.graded} graded results.` : "No eligible grades."} />
      <StatCard icon={Target} label="Passing Rate" value={gradePercent(m.passing.percentage)} helper={`${rateText(m.passing)} graded results met their assessment passing mark.`} />
      <StatCard icon={ClipboardCheck} label="Assessment Completion Rate" value={gradePercent(m.completion.percentage)} helper={`${rateText(m.completion)} student–assessment assignments have a submission.`} />
      <StatCard icon={GraduationCap} label="Students at Risk" value={m.atRisk.count} helper={`${rateText(m.atRisk)} students with grades are below a 75% weighted grade.`} />
    </div>
    <div className="grid min-w-0 gap-4 xl:grid-cols-2">
      <AnalyticsChart title="Overall Student Performance" label="Weighted grade band" rows={data.distribution.map((row) => ({ ...row, sample: `${rateText(row)} students with grades` }))} />
      <AnalyticsChart title="Performance Over Time" label="Submission month (UTC)" rows={data.trend.map((row) => ({ ...row, sample: `${row.earned}/${row.possible} points across ${row.graded} grades` }))}
        note="Points-weighted results by the month the contributing attempt was submitted." />
      <AnalyticsChart title="Assessment Averages" label="Assessment" rows={data.assessments.slice(0, 12).map((row) => ({ key: row._id, label: row.title, percentage: row.percentage, sample: `${row.graded} graded results` }))}
        onSelect={openAssessment} note={data.assessments.length > 12 ? "First 12 assessments. All assessments are listed in the Assessments tab." : "Select an assessment to see its score distribution and questions."} />
      <AnalyticsChart title="Passing and Failing Results" label="Outcome" rows={[
        { label: "Passing", percentage: m.passing.percentage, sample: `${rateText(m.passing)} graded results` },
        { label: "Failing", percentage: m.failingRate.percentage, sample: `${rateText(m.failingRate)} graded results`, muted: true },
      ]} />
    </div>
    {!data.summary.assessments && <Panel title="No assessments in this scope"><p className="text-sm text-slate-600">Choose different filters or publish an assessment to see performance.</p></Panel>}
    {m.historical.attempts > 0 && <Panel title="Participation outside the current roster">
      <p className="text-sm text-slate-600">{m.historical.attempts} saved attempts across {m.historical.opportunities} student–assessment pairs from {m.historical.students} former or unavailable students. These attempts are shown separately from current-roster metrics.</p>
    </Panel>}
  </>;
}

function Students({ data, selected, onSelect }) {
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("name");
  const [group, setGroup] = useState("");
  const rows = data.students.filter((student) => student.name.toLowerCase().includes(search.trim().toLowerCase()) && (
    !group || (group === "risk" ? student.percentage !== null && student.percentage < 75 : student.percentage === null)));
  if (order !== "name") rows.sort((a, b) => a.percentage === null || b.percentage === null
    ? Number(a.percentage === null) - Number(b.percentage === null) : (order === "high" ? b.percentage - a.percentage : a.percentage - b.percentage));
  const student = data.students.find((row) => row._id === selected);
  const progression = data.history.filter((attempt) => attempt.percentage !== null).reverse().map((attempt) => ({
    key: attempt._id, label: `${attempt.title} (attempt ${attempt.attemptNumber})`, percentage: attempt.percentage,
    sample: `${gradeDate(attempt.submittedAt)} · ${attempt.earned}/${attempt.possible} points`,
  }));
  return <>
    <Panel title="Student Performance">
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <label className="label">Search student name<input className="field" type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="label">Performance<select aria-label="Performance" className="field" value={group} onChange={(event) => setGroup(event.target.value)}><option value="">All students</option><option value="risk">At risk</option><option value="empty">No eligible grades</option></select></label>
        <label className="label">Sort students<select aria-label="Sort students" className="field" value={order} onChange={(event) => setOrder(event.target.value)}><option value="name">Student name</option><option value="high">Highest grade</option><option value="low">Lowest grade</option></select></label>
      </div>
      <PagedTable name="Student performance" key={`${search}:${group}:${order}`} rows={rows} columns={[
        { key: "name", label: "Student", render: (row) => <button className={actionStyle} type="button" onClick={() => onSelect(row._id)}>{row.name}</button> },
        { key: "overall", label: "Weighted Grade", render: gradeCell },
        { key: "meanPercentage", label: "Mean Assessment %", render: (row) => gradePercent(row.meanPercentage) },
        { key: "highest", label: "Highest", render: (row) => gradePercent(row.highest) },
        { key: "lowest", label: "Lowest", render: (row) => gradePercent(row.lowest) },
        { key: "outcomes", label: "Pass / Fail", render: (row) => `${row.passing.count} / ${row.failing}` },
        { key: "completion", label: "Completion", render: (row) => rateCell(row.completion) },
      ]} />
    </Panel>
    {student && <>
      <AnalyticsChart title={`${student.name} · Grade Progression`} label="Assessment attempt" rows={progression.slice(-20)}
        note="Most recent 20 fully graded attempts. The assessment history includes all saved attempts in this scope." />
      <Panel title="Assessment History"><PagedTable name="Student assessment history" rows={data.history} columns={[
        { key: "title", label: "Assessment" }, { key: "subject", label: "Subject" }, { key: "attemptNumber", label: "Attempt" },
        { key: "submittedAt", label: "Submitted", render: (row) => gradeDate(row.submittedAt) },
        { key: "points", label: "Earned / Possible", render: (row) => `${gradePoints(row.earned)} / ${gradePoints(row.possible)}` },
        { key: "percentage", label: "Grade", render: (row) => gradePercent(row.percentage) },
        { key: "status", label: "Grading Status", render: (row) => <GradeStatus status={row.status} /> },
        { key: "passed", label: "Outcome", render: (row) => row.passed === null ? "—" : row.passed ? "Passed" : "Failed" },
        { key: "included", label: "Included in Grade", render: (row) => row.included ? "Yes" : "No" },
      ]} /></Panel>
      <SubjectTable rows={data.subjects} title="Student Performance by Subject" />
    </>}
  </>;
}

function Assessments({ data, selected, openAssessment }) {
  const focus = data.assessments.find((row) => row._id === selected);
  const missed = data.questions.filter((row) => row.incorrect > 0).slice(0, 8).map((row) => ({
    key: row._id, label: row.text, percentage: row.incorrectPercentage, sample: `${row.incorrect} of ${row.classified} classified responses incorrect`,
  }));
  return <>
    <Panel title="Assessment Performance"><PagedTable name="Assessment performance" rows={data.assessments} columns={[
      { key: "title", label: "Assessment", render: (row) => <button type="button" className={actionStyle} onClick={() => openAssessment(row._id)}>{row.title}</button> },
      { key: "subject", label: "Subject" }, { key: "type", label: "Type", render: (row) => formatType(row.assessmentType) },
      { key: "enrolled", label: "Enrolled" }, { key: "submitted", label: "Submitted", render: (row) => row.completion.count },
      { key: "graded", label: "Fully Graded" }, { key: "percentage", label: "Weighted Average", render: gradeCell },
      { key: "highest", label: "Highest", render: (row) => gradePercent(row.highest) },
      { key: "lowest", label: "Lowest", render: (row) => gradePercent(row.lowest) },
      { key: "passing", label: "Passing Rate", render: (row) => rateCell(row.passing) },
    ]} /></Panel>
    {focus ? <>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <AnalyticsChart title="Assessment Score Distribution" label="Grade band" rows={focus.distribution.map((row) => ({ ...row, sample: `${rateText(row)} graded results` }))} />
        <AnalyticsChart title="Most Missed Questions" label="Question" rows={missed} note="Ranked by incorrect share among classified objective responses, with sample sizes shown." />
      </div>
      <Panel title="Question Analysis">
        <p className="mb-3 text-xs leading-5 text-slate-600">One latest submitted attempt per enrolled student. Correct and incorrect percentages use answered, graded objective responses with a saved correctness value. Essay and coding scores are counted separately.</p>
        <PagedTable name="Question analysis" rows={data.questions} columns={[
          { key: "text", label: "Question", render: (row) => <span className="block min-w-44 break-words">{row.text}</span> },
          { key: "type", label: "Type", render: (row) => formatType(row.type) }, { key: "topic", label: "Topic", render: (row) => row.topic.label },
          { key: "samples", label: "Recorded" }, { key: "answered", label: "Answered" }, { key: "unanswered", label: "Unanswered" },
          { key: "correct", label: "Correct", render: (row) => `${row.correct} · ${gradePercent(row.correctPercentage)}` },
          { key: "incorrect", label: "Incorrect", render: (row) => `${row.incorrect} · ${gradePercent(row.incorrectPercentage)}` },
          { key: "classified", label: "Classification Sample" }, { key: "pending", label: "Pending" },
          { key: "unclassified", label: "Unclassified" }, { key: "fullyGraded", label: "Fully Graded Responses" },
          { key: "scored", label: "Essay / Coding Scored" },
        ]} />
      </Panel>
    </> : <p className="text-sm text-slate-600">Select an assessment to see its score distribution and question analysis.</p>}
  </>;
}

function SubjectTable({ rows, title = "Subject Performance", onSelect }) {
  return <Panel title={title}><PagedTable name={title} rows={rows} columns={[
    { key: "name", label: "Subject", render: (row) => onSelect ? <button type="button" className={actionStyle} onClick={() => onSelect(row._id)}>{row.name}</button> : row.name },
    { key: "enrolled", label: "Enrolled" }, { key: "assessments", label: "Assessments" },
    { key: "percentage", label: "Weighted Grade", render: gradeCell }, { key: "passing", label: "Passing Rate", render: (row) => rateCell(row.passing) },
  ]} /></Panel>;
}

export default function Analytics({ onViewSubmissions }) {
  const [section, setSection] = useState("Overview");
  const [filters, setFilters] = useState({});
  const [revision, setRevision] = useState(0);
  const { data, loading, error } = useAsyncData(() => api.analytics(filters), [filters, revision]);
  const needsSubjects = Boolean(error && !data);
  const fallbackSubjects = useAsyncData(() => needsSubjects ? api.subjectDashboard() : [], [needsSubjects]);

  function changeFilter(key, value) {
    setFilters((current) => ({ ...current,
      ...(key === "subject" && { student: "", assessment: "", topic: "" }),
      ...(["assessmentType", "dateFrom", "dateTo"].includes(key) && { assessment: "", topic: "" }),
      ...(key === "student" && { topic: "" }), [key]: value }));
  }

  function openAssessment(id) { changeFilter("assessment", id); setSection("Assessments"); }
  function openStudent(id) { changeFilter("student", id); setSection("Students"); }
  function openSubject(id) { changeFilter("subject", id); setSection("Subjects"); }

  return <div className="min-w-0 space-y-4">
    <PageHeader title="Teacher Analytics" description="Compare student performance, assessment results, and question responses."
      actions={<button type="button" className="btn-neutral px-4 py-2 text-sm" onClick={() => onViewSubmissions(filters.assessment)}>Review submissions</button>} />
    <Filters data={data || { options: { subjects: fallbackSubjects.data } }} filters={filters} onChange={changeFilter} onReset={() => setFilters({})} />
    <nav aria-label="Analytics sections" className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
      {sections.map((name) => <button type="button" aria-current={section === name ? "page" : undefined} key={name}
        className={`rounded-lg px-4 py-2 text-sm font-semibold ${section === name ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100"}`} onClick={() => setSection(name)}>{name}</button>)}
    </nav>
    {loading || error || !data ? <>
      <LoadingState label="Loading analytics" error={error} />
      {error && <button type="button" className="btn-neutral px-3 py-2 text-sm" onClick={() => setRevision((current) => current + 1)}>Retry analytics</button>}
    </> : <>
      {section === "Overview" && <Overview data={data} openAssessment={openAssessment} />}
      {section === "Students" && <Students key={filters.student} data={data} selected={filters.student} onSelect={openStudent} />}
      {section === "Assessments" && <Assessments key={filters.assessment} data={data} selected={filters.assessment} openAssessment={openAssessment} />}
      {section === "Subjects" && <>
        <SubjectTable rows={data.subjects} onSelect={openSubject} />
        <AnalyticsChart title="Assessment Comparison" label="Assessment" rows={data.assessments.slice(0, 12).map((row) => ({
          key: row._id, label: `${row.title} · ${row.subject}`, sample: `${row.graded} graded results`, percentage: row.percentage,
        }))} onSelect={openAssessment} note={data.assessments.length > 12 ? "First 12 assessments. Select the Assessments tab for the full list." : "Points-weighted grades from the selected subject scope."} />
        <Students key={filters.student} data={data} selected={filters.student} onSelect={openStudent} />
      </>}
    </>}
  </div>;
}
