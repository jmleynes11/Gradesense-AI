import { useEffect, useRef, useState } from "react";
import { GradeFilters, GradePagination, GradeStatus, gradeDate, gradePercent, gradePoints } from "../../components/GradeReportControls";
import LoadingState from "../../components/LoadingState";
import PageHeader from "../../components/PageHeader";
import Panel from "../../components/Panel";
import SimpleTable from "../../components/SimpleTable";
import { api } from "../../services/api";
import { useAsyncData } from "../../hooks/useAsyncData";
import AssessmentResults from "./AssessmentResults";

export default function GradeHistory({ initialSubmissionId = "", initialAssessmentId = "" }) {
  const [filters, setFilters] = useState(initialAssessmentId && !initialSubmissionId ? { assessment: initialAssessmentId } : {});
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const { data, loading, error } = useAsyncData(() => api.studentHistory({ ...filters, page }), [filters, page, revision]);
  const [submissionId, setSubmissionId] = useState(initialSubmissionId);
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current && !initialSubmissionId && initialAssessmentId && data) {
      opened.current = true;
      const match = data.items.find((item) => item.assessmentId === initialAssessmentId);
      if (match) setSubmissionId(match._id);
      else setFilters({});
    }
  }, [data, initialAssessmentId, initialSubmissionId]);
  if (submissionId) return <AssessmentResults key={submissionId} submissionId={submissionId} onBack={() => {
    setSubmissionId(""); setRevision((current) => current + 1);
  }} />;
  return (
    <>
    <PageHeader title="Grade History" />
    <Panel title="Assessment Grades">
      <GradeFilters filters={filters} options={data?.options} onChange={(key, value) => {
        opened.current = true;
        setPage(1);
        setFilters((current) => ({ ...current, ...(key === "subject" && { assessment: "" }), [key]: value }));
      }} />
      {loading || error ? <LoadingState label="Loading records" error={error} /> : <>
        {data?.overall && <div className="mb-4 rounded-xl border border-brand-100 bg-brand-50 p-4">
          <p className="font-semibold text-brand-700">Overall Subject Grade {gradePercent(data.overall.percentage)}</p>
          <p className="mt-1 text-sm text-slate-700">{data.overall.graded ? `${data.overall.earned}/${data.overall.possible} points across ${data.overall.graded} graded assessment${data.overall.graded === 1 ? "" : "s"}.` : "No graded assessments yet."}</p>
        </div>}
        <SimpleTable name="Assessment grade history" columns={[
          { key: "title", label: "Assessment" }, { key: "subject", label: "Subject" }, { key: "attemptNumber", label: "Attempt" },
          { key: "earned", label: "Earned Points", render: (row) => gradePoints(row.earned) },
          { key: "possible", label: "Possible Points", render: (row) => gradePoints(row.possible) },
          { key: "percentage", label: "Percentage", render: (row) => gradePercent(row.percentage) },
          { key: "submittedAt", label: "Completed", render: (row) => gradeDate(row.submittedAt) },
          { key: "status", label: "Grading Status", render: (row) => <GradeStatus status={row.status} /> },
          { key: "results", label: "Results", render: (row) => <button className="btn-neutral px-3 py-2 text-sm" onClick={() => setSubmissionId(row._id)} type="button">View Results</button> }
        ]} rows={data?.items} />
        <GradePagination data={data} onPage={setPage} />
      </>}
    </Panel>
    </>
  );
}
