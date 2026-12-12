import { useState } from "react";
import { ArrowLeft, BookOpen, ClipboardList, GraduationCap, Users } from "lucide-react";
import { GradeExportActions, GradeStatus, ResultStatus, gradeDate, gradePercent, gradePoints, gradeStatusLabels } from "../../components/GradeReportControls";
import LoadingState from "../../components/LoadingState";
import Panel from "../../components/Panel";
import SimpleTable from "../../components/SimpleTable";
import StatCard from "../../components/StatCard";
import { useAsyncData } from "../../hooks/useAsyncData";
import { api, saveBlob } from "../../services/api";
import Submissions from "./Submissions";

function studentName(student) {
  return student.name || [student.firstName, student.lastName].filter(Boolean).join(" ") || "Unknown";
}

function Performance({ row, open }) {
  const { student, totals, results } = row;
  const history = results.flatMap((assessment) => assessment.history.map((attempt) => ({
    ...attempt, title: assessment.title, included: attempt._id === assessment.contribution?._id,
  })));
  return <div className="space-y-4">
    <p className="break-words text-sm text-slate-600">{[student.studentNumber, student.email].filter(Boolean).join(" · ")}</p>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Overall Subject Grade" value={totals.percentage == null ? "No graded results" : gradePercent(totals.percentage)} icon={GraduationCap} tone="ai" />
      <StatCard label="Total Earned Points" value={gradePoints(totals.earned)} />
      <StatCard label="Total Possible Points" value={gradePoints(totals.possible)} />
      <StatCard label="Graded Assessments Included" value={totals.graded} helper={`${totals.pending} pending · ${totals.unsubmitted} unsubmitted`} />
    </div>
    <Panel title="Assessment Results">
      <SimpleTable name="Student assessment results" columns={[
        { key: "title", label: "Assessment" },
        { key: "earned", label: "Earned Points", render: (row) => gradePoints(row.contribution?.earned) },
        { key: "possible", label: "Possible Points", render: (row) => gradePoints(row.possible) },
        { key: "percentage", label: "Percentage", render: (row) => gradePercent(row.contribution?.percentage) },
        { key: "completed", label: "Latest Completion", render: (row) => gradeDate(row.latest?.submittedAt) },
        { key: "status", label: "Grading Status", render: (row) => <ResultStatus result={row} /> },
        { key: "view", label: "Results", render: (row) => row.latest && <button className="btn-neutral px-3 py-2 text-xs" type="button" onClick={() => open(row.latest._id)}>View Latest Result</button> },
      ]} rows={results} />
    </Panel>
    <Panel title="Attempt History">
      <SimpleTable name="Student attempt history" columns={[
        { key: "title", label: "Assessment" }, { key: "attemptNumber", label: "Attempt" },
        { key: "submittedAt", label: "Completed", render: (row) => gradeDate(row.submittedAt) },
        { key: "score", label: "Score", render: (row) => row.earned == null ? "—" : `${row.earned}/${row.possible}` },
        { key: "status", label: "Grading Status", render: (row) => <GradeStatus status={row.status} /> },
        { key: "included", label: "In Subject Grade", render: (row) => row.included ? "Yes" : "No" },
        { key: "view", label: "Results", render: (row) => <button className="btn-neutral px-3 py-2 text-xs" type="button" onClick={() => open(row._id)}>View Result</button> },
      ]} rows={history} />
    </Panel>
  </div>;
}

export default function SubjectGradebook({ subjectId, report = false, onOpenCentral }) {
  const [studentId, setStudentId] = useState("");
  const [submissionId, setSubmissionId] = useState("");
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("name");
  const [status, setStatus] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const [section, setSection] = useState("");
  const [downloading, setDownloading] = useState("");
  const [message, setMessage] = useState(null);
  const params = report ? { view: "report", ...(!studentId && { search: search.trim(), status, sort: order }) } : undefined;
  const requestKey = `${subjectId}:${studentId}:${revision}:${JSON.stringify(params)}`;
  const { data, loading, error } = useAsyncData(async () => ({ key: requestKey,
    book: await api.gradebook(subjectId, studentId, params) }), [requestKey]);
  const book = data?.key === requestKey ? data.book : null;
  const summary = !studentId && data?.book.subject._id === subjectId && !data.book.studentId ? data.book.summary : null;

  async function exportReport(type) {
    setDownloading(type);
    setMessage(null);
    try {
      const blob = await api.gradebookExport(subjectId, studentId, type, report ? { ...params, section } : undefined);
      const name = report && section ? "assessment-breakdown" : studentId ? "student-subject-report" : report ? "subject-overall-grades" : "subject-gradebook";
      saveBlob(blob, `gradesense-${name}.${type === "pdf" ? "pdf" : "xlsx"}`);
      setMessage({ text: "Download started." });
    } catch (error) { setMessage({ text: error.message, error: true }); }
    finally { setDownloading(""); }
  }

  if (submissionId) return <Submissions embedded reviewSubmissionId={submissionId} key={submissionId} onBackFromReview={() => {
    setSubmissionId(""); setRevision((current) => current + 1);
  }} />;

  const columns = [
    { key: "student", label: "Student Name", render: (row) => <button type="button" className="text-left font-semibold text-brand-700 hover:underline" onClick={() => setStudentId(row._id)}>{studentName(row.student)}</button> },
    ...(book?.assessments || []).map((assessment, index) => (!assessmentId || assessment._id === assessmentId) && ({
      key: assessment._id, label: assessment.title, render: (row) => {
        const result = row.results[index];
        return <div className="min-w-32 space-y-1">
          {result.latest && <button type="button" className="text-left font-semibold text-brand-700 hover:underline" onClick={() => setSubmissionId(result.latest._id)}>
            {result.contribution ? `${result.contribution.earned}/${result.contribution.possible}` : "View Result"}
          </button>}
          <ResultStatus result={result} />
        </div>;
      },
    })).filter(Boolean),
    { key: "earned", label: "Total Earned Points", render: (row) => gradePoints(row.totals.earned) },
    { key: "possible", label: "Total Possible Points", render: (row) => gradePoints(row.totals.possible) },
    { key: "overall", label: "Overall Subject Grade", render: (row) => <strong className="text-brand-700">{gradePercent(row.totals.percentage)}</strong> },
    { key: "status", label: "Grading Status", render: (row) => <div className="min-w-28 space-y-1"><GradeStatus status={row.totals.status} />
      <p className="text-xs text-slate-600">{row.totals.graded} included · {row.totals.pending} pending · {row.totals.unsubmitted} unsubmitted</p></div> },
    { key: "action", label: "Action", render: (row) => <button className="btn-neutral px-3 py-2 text-xs" type="button" onClick={() => setStudentId(row._id)}>View Details</button> },
  ];
  const rows = report ? book?.rows || []
    : (book?.rows || []).filter((row) => studentName(row.student).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  if (!report && order !== "name") rows.sort((left, right) => {
    if (left.totals.percentage == null || right.totals.percentage == null) return Number(left.totals.percentage == null) - Number(right.totals.percentage == null);
    return order === "high" ? right.totals.percentage - left.totals.percentage : left.totals.percentage - right.totals.percentage;
  });

  return <div className="space-y-4">
    {studentId && <button className="btn-neutral inline-flex items-center gap-2 px-3 py-2 text-sm" type="button" onClick={() => { setStudentId(""); setMessage(null); }}><ArrowLeft size={16} />{report ? "Back to Subject Reports" : "Back to Gradebook"}</button>}
    <Panel title={studentId ? (book ? studentName(book.rows[0].student) : "Student Subject Report") : report ? "Subject Overall Grade Summary" : "Subject Gradebook"}
      actions={<div className="flex flex-wrap items-center gap-2">
        {report && <select aria-label="Export contents" className="field w-auto" value={section} onChange={(event) => { setSection(event.target.value); setMessage(null); }}>
          <option value="">{studentId ? "Student report and breakdown" : "Summary and assessment breakdown"}</option>
          <option value="assessments">Assessment breakdown only</option>
        </select>}
        <GradeExportActions downloading={downloading} disabled={!book || loading || Boolean(error)} onExport={exportReport} />
        {report && !studentId && <button className="btn-secondary px-3 py-2 text-sm" onClick={onOpenCentral} type="button">Open Grade Reports</button>}
      </div>}>
      {message && <p className={`mb-3 text-sm ${message.error ? "text-red-700" : "text-slate-600"}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
      {studentId ? (loading || error || !book ? <LoadingState label="Loading subject grades" error={error} /> :
        <><p className="mb-2 text-sm font-semibold text-brand-700">{book.subject.name}</p><Performance row={book.rows[0]} open={setSubmissionId} /></>) : <div className="space-y-4">
          {summary && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label={report ? "Total Enrolled Students" : "Enrolled Students"} value={summary.students} icon={Users} />
            <StatCard label="Total Assessments" value={summary.assessments} icon={BookOpen} />
            <StatCard label={report ? "Students with Completed Grading" : "Students with Grades"} value={report ? summary.studentsWithCompletedGrading : summary.studentsWithGrades} icon={ClipboardList} helper={report ? "All assigned assessments are graded." : undefined} />
            <StatCard label={report ? "Overall Subject Average" : "Subject Average"} value={summary.average == null ? "No graded results" : gradePercent(summary.average)} icon={GraduationCap} tone="ai" helper="Total earned points divided by total possible points across included grades." />
          </div>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label className="label">Search student name<input className="field" type="search" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <label className="label">Sort by<select aria-label="Sort by" className="field" value={order} onChange={(event) => setOrder(event.target.value)}>
              <option value="name">Student name (A–Z)</option><option value="high">Highest subject grade</option><option value="low">Lowest subject grade</option>
            </select></label>
            {report ? <label className="label">Grading status<select aria-label="Grading status" className="field" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>{Object.entries(gradeStatusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select></label> : <label className="label">Assessment<select aria-label="Assessment" className="field" value={assessmentId} onChange={(event) => setAssessmentId(event.target.value)}>
              <option value="">All assessments</option>{(book?.assessments || []).map((assessment) => <option value={assessment._id} key={assessment._id}>{assessment.title}</option>)}
            </select></label>}
          </div>
          <p className="text-xs text-slate-600">{report ? "Summary cards cover the full subject. Exports follow the student table’s filters and sort order." : "Subject grades use all eligible assessments. Exports include the complete gradebook."}</p>
          {loading || error || !book ? <LoadingState label="Loading subject grades" error={error} /> : <SimpleTable name={report ? "Overall subject grades" : "Subject gradebook"} columns={columns} rows={rows} />}
        </div>}
    </Panel>
  </div>;
}
