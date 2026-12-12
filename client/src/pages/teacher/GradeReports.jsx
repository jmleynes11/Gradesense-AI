import { useState } from "react";
import { GradeExportActions, GradeFilters, GradePagination, ResultStatus, gradeDate, gradePercent, gradePoints } from "../../components/GradeReportControls";
import LoadingState from "../../components/LoadingState";
import PageHeader from "../../components/PageHeader";
import Panel from "../../components/Panel";
import SimpleTable from "../../components/SimpleTable";
import { useAsyncData } from "../../hooks/useAsyncData";
import { api, saveBlob } from "../../services/api";
import Submissions from "./Submissions";

export default function GradeReports({ initialSubjectId = "" }) {
  const [filters, setFilters] = useState(initialSubjectId ? { subject: initialSubjectId } : {});
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [submissionId, setSubmissionId] = useState("");
  const [downloading, setDownloading] = useState("");
  const [message, setMessage] = useState(null);
  const { data, loading, error } = useAsyncData(() => api.gradeReports({ ...filters, page }), [filters, page, revision]);

  function changeFilter(key, value) {
    setPage(1);
    setMessage(null);
    setFilters((current) => ({ ...current, ...(key === "subject" && { assessment: "", student: "" }), [key]: value }));
  }

  async function exportGrades(type) {
    setDownloading(type);
    setMessage(null);
    try {
      const blob = await api.gradeReportsExport(filters, type);
      saveBlob(blob, `gradesense-grade-report.${type === "pdf" ? "pdf" : "xlsx"}`);
      setMessage({ text: "Download started." });
    } catch (error) { setMessage({ error: true, text: error.message }); }
    finally { setDownloading(""); }
  }

  if (submissionId) return <Submissions reviewSubmissionId={submissionId} key={submissionId} onBackFromReview={() => {
    setSubmissionId(""); setPage(1); setRevision((current) => current + 1);
  }} />;
  return <div className="space-y-4">
    <PageHeader title="Grade Reports" description="Review assessment grades for students enrolled in your subjects." />
    <Panel title="Assessment Grades" actions={<GradeExportActions disabled={loading || Boolean(error) || !data} downloading={downloading} onExport={exportGrades} />}>
      <GradeFilters teacher filters={filters} options={data?.options} onChange={changeFilter} />
      {message && <p className={`mb-3 text-sm ${message.error ? "text-red-700" : "text-slate-600"}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
      {loading || error ? <LoadingState label="Loading grades" error={error} /> : <>
        <p className="mb-3 text-xs text-slate-600">Completion date and status describe the latest submission. When a retake is pending, the points and percentage show the latest graded attempt.</p>
        <SimpleTable name="Teacher grade reports" columns={[
          { key: "student", label: "Student Name", render: (row) => row.student.name },
          { key: "subject", label: "Subject", render: (row) => row.subject.name },
          { key: "assessment", label: "Assessment", render: (row) => row.assessment.title },
          { key: "earned", label: "Earned Points", render: (row) => gradePoints(row.assessment.contribution?.earned) },
          { key: "possible", label: "Possible Points", render: (row) => gradePoints(row.assessment.possible) },
          { key: "percentage", label: "Percentage", render: (row) => gradePercent(row.assessment.contribution?.percentage) },
          { key: "date", label: "Completed", render: (row) => gradeDate(row.assessment.latest?.submittedAt) },
          { key: "status", label: "Grading Status", render: (row) => <ResultStatus result={row.assessment} /> },
          { key: "view", label: "Results", render: (row) => row.assessment.latest && <button className="btn-neutral px-3 py-2 text-xs" type="button" onClick={() => setSubmissionId(row.assessment.latest._id)}>Review Result</button> },
        ]} rows={data?.items} />
        <GradePagination data={data} onPage={setPage} />
      </>}
    </Panel>
  </div>;
}
