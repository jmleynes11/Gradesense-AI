import { useEffect, useMemo, useRef, useState } from "react";
import LoadingState from "../../components/LoadingState";
import Panel from "../../components/Panel";
import ModalDialog from "../../components/ModalDialog";
import { useAsyncData } from "../../hooks/useAsyncData";
import { api } from "../../services/api";
import PageHeader from "../../components/PageHeader";
import StatusBadge from "../../components/StatusBadge";
import { Sparkles } from "lucide-react";

function createBlankQuestion() {
  return {
    type: "multiple_choice",
    text: "",
    choices: ["", "", "", ""],
    answerKey: "",
    explanation: "",
    suggestedAnswer: "",
    rubric: { keyPoints: [] },
    programming: {
      language: "JavaScript",
      allowedLanguages: ["Java", "Python", "JavaScript", "C++", "C#"],
      starterCode: "",
      expectedOutput: "",
      sampleInput: "",
      sampleOutput: "",
      timeLimitSeconds: 2
    },
    points: 1
  };
}

function cleanQuestionText(value = "") {
  return String(value ?? "").trim();
}

function cleanExplanation(value = "") {
  return String(value ?? "").trim();
}

function normalizeQuestion(question) {
  const choices = question.type === "multiple_choice" ? (question.choices || []).filter((choice) => choice.trim()) : [];
  return {
    ...question,
    text: cleanQuestionText(question.text),
    explanation: cleanExplanation(question.explanation),
    choices,
    points: Number(question.points) || 1,
    answerKey: question.type === "essay" ? question.answerKey || question.suggestedAnswer || "" : question.answerKey,
    programming: question.type === "coding" ? question.programming : undefined
  };
}

const assessmentTypes = ["quiz", "seatwork", "assignment", "exam", "activity", "programming"];
const editFields = ["title", "description", "instructions", "subjectRef", "dueDate", "startDate", "endDate",
  "assessmentType", "difficulty", "passingMark", "durationMinutes", "attemptLimit", "allowPreviousQuestions",
  "lockPreviousQuestions", "randomizeQuestions", "randomizeChoices", "allowAnswerReview"];
const actionCopy = {
  save: { title: "Save Assessment Changes", description: "Confirm the updated assessment settings and questions.", success: "Assessment changes saved." },
  close: { title: "Close Assessment", description: "Students will no longer be able to start or submit this assessment.", success: "Assessment closed." },
  reopen: { title: "Reopen Assessment", success: "Assessment reopened." },
  complete: { title: "Mark Assessment Completed", description: "Students will see this assessment as completed.", success: "Assessment marked completed." },
};

function statusOf(assessment) {
  const deadline = assessment.endDate || assessment.dueDate;
  if (assessment.status === "published" && deadline && Date.now() > Date.parse(deadline)) return "closed";
  return assessment.lifecycleStatus || assessment.status;
}

function localDateInput(value) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function Assessments({ initialSubjectId = "", onViewSubmissions }) {
  const subjects = useAsyncData(api.subjectDashboard, []);
  const [subjectFilter, setSubjectFilter] = useState("");
  const [assessmentFilter, setAssessmentFilter] = useState("all");
  const [page, setPage] = useState(1);
  const assessments = useAsyncData(() => api.assessments({ view: "summary", page, limit: 20,
    ...(subjectFilter ? { subjectRef: subjectFilter } : {}),
    ...(assessmentFilter !== "all" ? { status: assessmentFilter } : {}),
  }), [page, subjectFilter, assessmentFilter]);
  const assessmentRows = assessments.data?.items || [];
  const [reviewLoading, setReviewLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const reviewRequest = useRef(0);
  function updateAssessmentRows(updater) {
    assessments.setData((current) => ({ ...current, items: updater(current?.items || []) }));
  }
  const [form, setForm] = useState({
    title: "",
    description: "",
    instructions: "Read each question carefully.",
    subjectRef: "",
    dueDate: "",
    durationMinutes: 30,
    attemptLimit: 1,
    lockPreviousQuestions: false,
    randomizeQuestions: true,
    randomizeChoices: true,
    assessmentType: "quiz",
    status: "draft"
  });
  const [review, setReview] = useState(null);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [adding, setAdding] = useState(false);
  const [newQuestion, setNewQuestion] = useState(createBlankQuestion);
  const [initialReview, setInitialReview] = useState(null);
  const [action, setAction] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const assessmentPage = useRef(null);
  const editorDirty = review !== initialReview;

  const [deletingId, setDeletingId] = useState("");
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [regeneratingId, setRegeneratingId] = useState("");

  // Keep typing events inside editor controls. This deliberately does not call
  // preventDefault, so Space continues to insert a normal space character.
  function keepTextEntryLocal(event) {
    event.stopPropagation();
  }

  useEffect(() => {
    if (!initialSubjectId) return;
    setForm((current) => ({ ...current, subjectRef: initialSubjectId }));
    setSubjectFilter(initialSubjectId);
  }, [initialSubjectId]);

  const visibleAssessments = useMemo(() => assessmentRows.filter((item) => {
    const subjectId = String(item.subjectRef?._id || item.subjectRef || "");
    const isAiGenerated = Boolean(item.generationId || item.originalAiVersion);
    if (subjectFilter && subjectId !== subjectFilter) return false;
    if (["active", "closed", "completed"].includes(assessmentFilter)) return statusOf(item) === assessmentFilter;
    if (assessmentFilter === "draft") return item.status === "draft";
    if (assessmentFilter === "ai_review") return isAiGenerated && item.status === "draft";
    return true;
  }), [assessments.data, assessmentFilter, subjectFilter]);

  async function create(event) {
    event.preventDefault();
    setMessage("");
    setNotice("");
    if (!form.title.trim() || !form.subjectRef || !form.dueDate) {
      setMessage("Title, subject, and submission date are required.");
      return;
    }
    try {
      const item = await api.createAssessment(form);
      updateAssessmentRows((rows) => [item, ...rows]);
      setNotice("Assessment created successfully.");
      setForm((current) => ({ ...current, title: "", description: "", subjectRef: "", dueDate: "" }));
    } catch (error) {
      console.error("Assessment draft creation failed:", error);
      setMessage(error.message || "Assessment creation failed.");
    }
  }

  async function openReview(id) {
    const requestId = ++reviewRequest.current;
    setReviewLoading(true);
    setMessage("");
    setConfirm(null);
    setAdding(false);
    setNotice("");
    setNewQuestion(createBlankQuestion());
    try {
      const item = await api.assessment(id);
      if (reviewRequest.current === requestId) { setReview(item); setInitialReview(item); }
    } catch (error) {
      if (reviewRequest.current === requestId) setMessage(error.message);
    } finally {
      if (reviewRequest.current === requestId) setReviewLoading(false);
    }
  }

  function changeField(field, value) {
    setReview((current) => ({ ...current, [field]: value }));
  }

  function changeDate(field, value) {
    changeField(field, value ? new Date(value).toISOString() : null);
  }

  function updateQuestionDraft(question, patch) {
    setReview((current) => ({ ...current, questions: current.questions.map((item) => item === question
      ? normalizeQuestionPatch({ ...item, ...patch }, patch)
      : item) }));
  }

  function addQuestion(event) {
    event.preventDefault();
    if (!newQuestion.text.trim()) {
      setMessage("Question text is required.");
      return;
    }
    changeField("questions", [...review.questions, { ...newQuestion, _editorKey: crypto.randomUUID() }]);
    setNewQuestion(createBlankQuestion());
    setAdding(false);
    setMessage("");
  }

  async function regenerateQuestion(id) {
    setRegeneratingId(id);
    setMessage("");
    try {
      await api.regenerateQuestion(id);
      await openReview(review._id);
      setNotice("Question regenerated.");
    } catch (error) {
      setMessage(error.message || "Question regeneration failed.");
    } finally {
      setRegeneratingId("");
    }
  }

  function askForAction(kind, item) {
    setActionError("");
    setNotice("");
    setAction({ kind, item, deadline: "", allowFirstAttempt: true, allowRetake: false });
  }

  async function confirmAction(event) {
    event.preventDefault();
    if (actionBusy) return;
    setActionBusy(true);
    setActionError("");
    const { kind, item } = action;
    try {
      let updated;
      if (kind === "save") {
        const changes = Object.fromEntries(editFields.filter((field) => review[field] !== initialReview[field])
          .map((field) => [field, review[field]]));
        if (review.questions !== initialReview.questions) {
          changes.questions = review.questions.map((question) => initialReview.questions.includes(question)
            ? { _id: question._id }
            : normalizeQuestion(question));
        }
        updated = await api.updateAssessment(item._id, { ...changes, expectedVersion: initialReview.__v ?? 0 });
      } else if (kind === "reopen") {
        updated = await api.reopenAssessment(item._id, {
          dueDate: new Date(action.deadline).toISOString(), allowFirstAttempt: action.allowFirstAttempt, allowRetake: action.allowRetake,
          expectedVersion: item.__v ?? 0,
        });
      } else {
        updated = await api.updateAssessment(item._id, { status: kind === "close" ? "closed" : "completed", expectedVersion: item.__v ?? 0 });
      }
      if (review?._id === updated._id) {
        setReview(updated);
        setInitialReview(updated);
      }
      updateAssessmentRows((rows) => rows.map((row) => row._id === updated._id ? { ...row, ...updated } : row));
      setNotice(actionCopy[kind].success);
      setMessage("");
      setAction(null);
    } catch (error) {
      setActionError(error.message || "Unable to update the assessment.");
    } finally {
      setActionBusy(false);
    }
  }

  function requestDelete(assessment) {
    if (!deletingId) setDeleteCandidate(assessment);
  }

  async function deleteAssessment() {
    const id = deleteCandidate?._id;
    if (!id) return;
    if (deletingId) return;

    setDeletingId(id);
    setMessage("");
    try {
      await api.deleteAssessment(id);
      updateAssessmentRows((rows) => rows.filter((item) => item._id !== id));
      if (review?._id === id) setReview(null);
      setDeleteCandidate(null);
      setNotice("Assessment deleted successfully.");
    } catch (error) {
      setMessage(error.message || "Assessment deletion failed.");
    } finally {
      setDeletingId("");
    }
  }

  function updateNewQuestion(patch) {
    setNewQuestion((current) => {
      return normalizeQuestionPatch({ ...current, ...patch }, patch);
    });
  }

  function normalizeQuestionPatch(question, patch) {
    const next = { ...question };
    if (Object.prototype.hasOwnProperty.call(patch, "type")) {
      if (next.type === "multiple_choice" && !next.choices?.length) next.choices = ["", "", "", ""];
      if (next.type !== "multiple_choice") next.choices = [];
      if (next.type === "true_false" && !["true", "false"].includes(next.answerKey)) next.answerKey = "true";
      if (next.type === "essay") next.answerKey = next.answerKey || next.suggestedAnswer || "";
      if (next.type === "coding" && !next.programming) next.programming = createBlankQuestion().programming;
    }
    return next;
  }

  function choiceControls(question, onPatch) {
    const choices = question.choices?.length ? question.choices : [""];
    return (
      <div className="mt-2 space-y-2">
        {choices.map((choice, choiceIndex) => (
          <div className="flex items-end gap-2" key={choiceIndex}>
            <input checked={question.answerKey === choice && !!choice} onChange={() => onPatch({ answerKey: choice })} aria-label={`Mark choice ${choiceIndex + 1} correct`} type="radio" />
            <label className="label min-w-0 flex-1">Choice {choiceIndex + 1}<input className="field" value={choice} onKeyDown={keepTextEntryLocal} onChange={(e) => {
              const nextChoices = [...choices];
              const previous = nextChoices[choiceIndex];
              nextChoices[choiceIndex] = e.target.value;
              onPatch({ choices: nextChoices, answerKey: question.answerKey === previous ? e.target.value : question.answerKey });
            }} /></label>
            <button className="btn-neutral px-3 py-2 text-xs" onClick={() => {
              const nextChoices = choices.filter((_, index) => index !== choiceIndex);
              onPatch({ choices: nextChoices, answerKey: question.answerKey === choice ? "" : question.answerKey });
            }} disabled={choices.length <= 4} type="button">Delete</button>
          </div>
        ))}
        <button className="btn-neutral px-3 py-2 text-xs" disabled={choices.length >= 4} onClick={() => onPatch({ choices: [...choices, ""] })} type="button">Add Choice</button>
      </div>
    );
  }

  function answerKeyControl(question, onPatch) {
    if (question.type === "multiple_choice") return choiceControls(question, onPatch);
    if (question.type === "true_false") {
      return (
        <label className="label">Correct answer<select aria-label="Correct answer" className="field" value={String(question.answerKey || "true").toLowerCase()} onChange={(e) => onPatch({ answerKey: e.target.value })}>
          <option value="true">True</option>
          <option value="false">False</option>
        </select></label>
      );
    }
    if (question.type === "essay") {
      return (
        <div className="grid gap-2 md:col-span-3">
          <label className="label">Suggested answer<textarea className="field" rows="2" value={question.suggestedAnswer || question.answerKey || ""} onKeyDown={keepTextEntryLocal} onChange={(e) => onPatch({ suggestedAnswer: e.target.value, answerKey: e.target.value })} /></label>
          <label className="label">Grading criteria (one key point per line)<textarea className="field" rows="3" value={(question.rubric?.keyPoints || []).join("\n")} onKeyDown={keepTextEntryLocal} onChange={(e) => onPatch({ rubric: { ...(question.rubric || {}), keyPoints: e.target.value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean) } })} /></label>
        </div>
      );
    }
    if (question.type === "coding") {
      const programming = question.programming || createBlankQuestion().programming;
      const patchProgramming = (patch) => onPatch({ programming: { ...programming, ...patch } });
      return (
        <div className="grid gap-2 md:grid-cols-3">
          <label className="label">Programming language<select aria-label="Programming language" className="field" value={programming.language || "JavaScript"} onChange={(e) => patchProgramming({ language: e.target.value })}>
            <option value="Java">Java</option>
            <option value="Python">Python</option>
            <option value="JavaScript">JavaScript</option>
            <option value="C++">C++</option>
            <option value="C#">C#</option>
          </select></label>
          <label className="label">Time limit (seconds)<input className="field" min="1" type="number" value={programming.timeLimitSeconds || 2} onChange={(e) => patchProgramming({ timeLimitSeconds: Number(e.target.value) })} /></label>
          <label className="label">Expected output<input className="field" value={programming.expectedOutput || ""} onKeyDown={keepTextEntryLocal} onChange={(e) => patchProgramming({ expectedOutput: e.target.value })} /></label>
          <label className="label md:col-span-3">Starter code<textarea className="field" rows="3" value={programming.starterCode || ""} onKeyDown={keepTextEntryLocal} onChange={(e) => patchProgramming({ starterCode: e.target.value })} /></label>
          <label className="label">Sample input<textarea className="field" rows="2" value={programming.sampleInput || ""} onKeyDown={keepTextEntryLocal} onChange={(e) => patchProgramming({ sampleInput: e.target.value })} /></label>
          <label className="label">Sample output<textarea className="field" rows="2" value={programming.sampleOutput || ""} onKeyDown={keepTextEntryLocal} onChange={(e) => patchProgramming({ sampleOutput: e.target.value })} /></label>
        </div>
      );
    }
    return <label className="label">Expected answer<input className="field" value={question.answerKey || ""} onKeyDown={keepTextEntryLocal} onChange={(e) => onPatch({ answerKey: e.target.value })} /></label>;
  }

  function moveQuestion(index, direction) {
    const next = [...review.questions];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    changeField("questions", next);
  }

  async function showPublishConfirm() {
    if (!review.title.trim()) {
      setMessage("Publishing blocked: assessment title is required.");
      return;
    }
    setConfirmLoading(true);
    try { setConfirm(await api.publishSummary(review._id)); }
    catch (error) { setMessage(error.message); }
    finally { setConfirmLoading(false); }
  }

  async function restoreReview() {
    const id = review._id;
    setReviewLoading(true);
    try { await api.restoreOriginalAssessment(id); await openReview(id); }
    catch (error) { setMessage(error.message); }
    finally { setReviewLoading(false); }
  }

  async function publish() {
    if (publishing) return;
    setPublishing(true);
    try {
      const updated = await api.publishAssessment(review._id);
      const saved = { ...review, ...updated };
      setReview(saved);
      setInitialReview(saved);
      updateAssessmentRows((rows) => rows.map((item) => item._id === updated._id ? updated : item));
      setConfirm(null);
      setNotice("Assessment published successfully.");
    } catch (error) {
      console.error("Assessment publication failed:", error);
      setMessage(error.message || "Assessment publication failed.");
    } finally {
      setPublishing(false);
    }
  }

  const lifecycleActions = (item) => {
    const status = statusOf(item);
    return <>
      {status === "active" && <button className="btn-neutral px-3 py-2 text-xs" onClick={() => askForAction("close", item)} type="button">Close</button>}
      {["closed", "completed"].includes(status) && <button className="btn-primary px-3 py-2 text-xs" onClick={() => askForAction("reopen", item)} type="button">Reopen</button>}
      {status === "closed" && <button className="btn-neutral px-3 py-2 text-xs" onClick={() => askForAction("complete", item)} type="button">Mark Completed</button>}
    </>;
  };
  const actionModal = action && (
    <ModalDialog aria-labelledby="assessment-action-title" aria-describedby={actionCopy[action.kind].description ? "assessment-action-description" : undefined} fallbackFocusRef={assessmentPage}
      onDismiss={() => { if (!actionBusy) setAction(null); }}>
      <form className="space-y-4" onSubmit={confirmAction}>
        <h2 id="assessment-action-title" className="text-lg font-black text-slate-950">{actionCopy[action.kind].title}</h2>
        <p className="break-words text-sm font-semibold text-slate-900">{action.item.title}</p>
        {actionCopy[action.kind].description && <p className="text-sm text-slate-600" id="assessment-action-description">{actionCopy[action.kind].description}</p>}
        {action.kind === "reopen" && <fieldset disabled={actionBusy} className="space-y-3">
          <legend className="mb-2 text-sm font-semibold">Students allowed one submission during this reopening</legend>
          <label className="label">New submission deadline
            <input required type="datetime-local" className="field" data-dialog-initial-focus value={action.deadline}
              onChange={(event) => setAction({ ...action, deadline: event.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={action.allowFirstAttempt}
            onChange={(event) => setAction({ ...action, allowFirstAttempt: event.target.checked })} /> Students who have not submitted</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={action.allowRetake}
            onChange={(event) => setAction({ ...action, allowRetake: event.target.checked })} /> Students who already submitted</label>
        </fieldset>}
        {actionError && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button className="btn-neutral px-4 py-2 text-sm" data-dialog-initial-focus={action.kind !== "reopen" ? "" : undefined} disabled={actionBusy} onClick={() => setAction(null)} type="button">Cancel</button>
          <button className="btn-primary px-4 py-2 text-sm" disabled={actionBusy || (action.kind === "reopen" && !action.allowFirstAttempt && !action.allowRetake)} type="submit">{actionBusy ? "Saving…" : actionCopy[action.kind].title}</button>
        </div>
      </form>
    </ModalDialog>
  );
  const feedback = <>
    {notice && <p role="status" className="mb-4 rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    {message && <p role="alert" className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{message}</p>}
  </>;

  if (reviewLoading) return <LoadingState pageTitle="Assessment Editor" label="Loading assessment questions" />;
  if (review) {
    return (
      <div className="space-y-6" ref={assessmentPage} tabIndex={-1}>
      {actionModal}
      <PageHeader
        eyebrow="Assessment Builder"
        title={review.title || "Teacher Review Page"}
        description="Edit questions, assessment settings, and the submission schedule."
        actions={<StatusBadge value={statusOf(review)} />}
      />
      <Panel title="Assessment Editor" eyebrow="Teacher authority">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <button className="btn-neutral px-3 py-2 text-sm" onClick={() => { setReview(null); setInitialReview(null); }} type="button">Back</button>
          <button className="btn-secondary px-3 py-2 text-sm" onClick={() => setAdding(!adding)} type="button">Add Question</button>
          {review.status === "draft" && review.generationId && <button className="btn-neutral px-3 py-2 text-sm" disabled={editorDirty} onClick={restoreReview} type="button">Restore Original AI Version</button>}
          <button className="btn-primary px-3 py-2 text-sm" disabled={!editorDirty || adding || !!regeneratingId} onClick={() => askForAction("save", review)} type="button">Save Changes</button>
          {review.status === "draft" && <button className="btn-secondary px-3 py-2 text-sm" disabled={editorDirty || adding || publishing || confirmLoading} onClick={showPublishConfirm} type="button">{publishing ? "Publishing…" : confirmLoading ? "Preparing summary…" : "Publish Assessment"}</button>}
          {!editorDirty && lifecycleActions(review)}
        </div>
        {feedback}
        {adding && (
          <form className="mb-5 rounded-lg border border-[#FFE4CC] bg-[#FFF8F2] p-4" onSubmit={addQuestion}>
            <div className="grid items-end gap-3 md:grid-cols-4">
              <label className="label">Question type<select aria-label="Question type" className="field" value={newQuestion.type} onChange={(e) => updateNewQuestion({ type: e.target.value })}>
                <option value="multiple_choice">Multiple Choice</option>
                <option value="true_false">True/False</option>
                <option value="identification">Identification</option>
                <option value="essay">Essay</option>
                <option value="coding">Coding</option>
              </select></label>
              <label className="label">Points<input className="field" min="1" type="number" value={newQuestion.points} onChange={(e) => updateNewQuestion({ points: Number(e.target.value) })} /></label>
              <div className="flex flex-wrap gap-2 md:col-span-2">
                <button className="btn-primary px-3 py-2 text-sm" type="submit">Add Question</button>
                <button className="btn-neutral px-3 py-2 text-sm" onClick={() => setAdding(false)} type="button">Cancel</button>
              </div>
              <label className="label md:col-span-4">Question text<textarea className="field" rows="2" value={newQuestion.text} onKeyDown={keepTextEntryLocal} onChange={(e) => updateNewQuestion({ text: e.target.value })} /></label>
              <div className="md:col-span-4">
                {answerKeyControl(newQuestion, updateNewQuestion)}
              </div>
            </div>
          </form>
        )}
        {confirm && (
          <div className="mb-4 rounded border border-slate-300 bg-white p-4">
            <h3 className="font-semibold">Publish Confirmation</h3>
            <div className="mt-2 grid gap-2 text-sm md:grid-cols-2">
              <p>Title: {confirm.title}</p>
              <p>Type: {confirm.assessmentType}</p>
              <p>Questions: {confirm.numberOfQuestions}</p>
              <p>Subject: {review.subject}</p>
              <p>Due Date: {confirm.dueDate ? new Date(confirm.dueDate).toLocaleDateString() : "None"}</p>
            </div>
            <button className="btn-primary mt-3 px-4 py-2 text-sm" disabled={publishing} onClick={publish} type="button">{publishing ? "Publishing…" : "Confirm Publish"}</button>
          </div>
        )}
        <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
          <label className="label">Assessment title<input className="field" value={review.title} onChange={(event) => changeField("title", event.target.value)} /></label>
          <label className="label">Subject
            <select className="field" disabled={review.status !== "draft"} value={review.subjectRef?._id || review.subjectRef || ""} onChange={(event) => changeField("subjectRef", event.target.value)}>
              {(subjects.data || []).map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
            </select>
          </label>
          <label className="label md:col-span-2">Description<textarea className="field" rows="2" value={review.description || ""} onChange={(event) => changeField("description", event.target.value)} /></label>
          <label className="label md:col-span-2">Instructions<textarea className="field" rows="3" value={review.instructions || ""} onChange={(event) => changeField("instructions", event.target.value)} /></label>
          {[[ "dueDate", "Submission deadline" ], [ "startDate", "Available from" ], [ "endDate", "Late submission deadline" ]].map(([field, label]) =>
            <label className="label" key={field}>{label}<input className="field" type="datetime-local" value={localDateInput(review[field])} onChange={(event) => changeDate(field, event.target.value)} /></label>)}
          <label className="label">Duration (minutes)<input className="field" min="1" max="1440" type="number" value={review.durationMinutes ?? 30} onChange={(event) => changeField("durationMinutes", Number(event.target.value))} /></label>
          <label className="label">Attempt limit<select className="field" value={review.attemptLimit ?? 1} onChange={(event) => changeField("attemptLimit", Number(event.target.value))}>
            <option value="1">One Attempt</option><option value="2">Two Attempts</option><option value="3">Three Attempts</option><option value="0">Unlimited</option>
            {review.attemptLimit > 3 && <option value={review.attemptLimit}>{review.attemptLimit} Attempts</option>}
          </select></label>
          <label className="label">Passing mark (%)<input className="field" min="0" max="100" step="any" type="number" value={review.passingMark ?? 75} onChange={(event) => changeField("passingMark", Number(event.target.value))} /></label>
          <label className="label">Assessment type<select className="field capitalize" value={review.assessmentType} onChange={(event) => changeField("assessmentType", event.target.value)}>
            {assessmentTypes.map((type) => <option className="capitalize" key={type} value={type}>{type}</option>)}
          </select></label>
          <label className="label">Difficulty<select className="field capitalize" value={review.difficulty || "medium"} onChange={(event) => changeField("difficulty", event.target.value)}>
            {["easy", "medium", "hard"].map((level) => <option className="capitalize" key={level} value={level}>{level}</option>)}
          </select></label>
          {[[ "allowPreviousQuestions", "Allow previous questions" ], [ "lockPreviousQuestions", "Lock previous questions" ],
            [ "randomizeQuestions", "Randomize questions" ], [ "randomizeChoices", "Randomize choices" ], [ "allowAnswerReview", "Allow answer review" ]].map(([field, label]) => (
            <label className="flex items-center gap-2 rounded border px-3 py-2 text-sm" key={field}>
              <input checked={field === "lockPreviousQuestions" ? !!review[field] : review[field] !== false} onChange={(event) => changeField(field, event.target.checked)} type="checkbox" />
              {label}
            </label>
          ))}
        </div>
        <div className="mt-4 space-y-3">
          {review.questions.map((question, index) => {
            const draft = question;
            return (
              <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm" key={question._id || question._editorKey}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand-700">Question {index + 1}</p>
                    <p className="text-sm text-slate-500">{draft.points || 1} point(s)</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                  <button className="btn-neutral px-3 py-2 text-xs" disabled={index === 0} onClick={() => moveQuestion(index, -1)} type="button">Up</button>
                  <button className="btn-neutral px-3 py-2 text-xs" disabled={index === review.questions.length - 1} onClick={() => moveQuestion(index, 1)} type="button">Down</button>
                  <button className="btn-neutral px-3 py-2 text-xs" onClick={() => changeField("questions", [...review.questions, { ...question, _id: undefined, _editorKey: crypto.randomUUID(), text: question.text + " (Copy)" }])} type="button">Duplicate</button>
                  {review.status === "draft" && question._id && <button className="btn-neutral px-3 py-2 text-xs" disabled={editorDirty || !!regeneratingId || draft.type !== "multiple_choice"} onClick={() => regenerateQuestion(question._id)} type="button">
                    {regeneratingId === question._id ? "Regenerating…" : "Regenerate Question"}
                  </button>}
                  <button className="btn-neutral px-3 py-2 text-xs" onClick={() => changeField("questions", review.questions.filter((item) => item !== question))} type="button">Delete</button>
                  </div>
                </div>
                <div className="grid gap-2 md:grid-cols-4">
                  <label className="label">Question type<select aria-label="Question type" className="field" value={draft.type} onChange={(e) => updateQuestionDraft(question, { type: e.target.value })}>
                    <option value="multiple_choice">Multiple Choice</option>
                    <option value="true_false">True/False</option>
                    <option value="identification">Identification</option>
                    <option value="essay">Essay</option>
                    <option value="coding">Coding</option>
                  </select></label>
                  <label className="label">Points<input className="field" min="1" type="number" value={draft.points || 1} onChange={(e) => updateQuestionDraft(question, { points: Number(e.target.value) })} /></label>
                  <label className="label md:col-span-4">Question text<textarea className="field" rows="2" value={draft.text} onKeyDown={keepTextEntryLocal} onChange={(e) => updateQuestionDraft(question, { text: e.target.value })} /></label>
                  <div className="md:col-span-4">
                    {answerKeyControl(draft, (patch) => updateQuestionDraft(question, patch))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-6" ref={assessmentPage} tabIndex={-1}>
    {actionModal}
    <PageHeader
      eyebrow="Assessments"
      title="Assessment Management"
      description="Create drafts, review AI-generated assessments, publish work, and inspect submissions."
      actions={<StatusBadge value="AI Assisted" icon={<Sparkles size={13} />} />}
    />
    <Panel title="Create Assessment Draft" eyebrow="Manual setup">
      {deleteCandidate && <ModalDialog aria-labelledby="delete-assessment-title" aria-describedby="delete-assessment-description" fallbackFocusRef={assessmentPage}
        onDismiss={() => { if (!deletingId) setDeleteCandidate(null); }}>
          <h2 className="text-lg font-black text-slate-950" id="delete-assessment-title">Delete Assessment</h2>
          <p className="mt-3 text-sm text-slate-600" id="delete-assessment-description">Are you sure you want to delete this assessment?</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{deleteCandidate.title}</p>
          {message && <p className="mt-3 text-sm text-red-700" role="alert">{message}</p>}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button className="btn-neutral px-4 py-2 text-sm" data-dialog-initial-focus disabled={!!deletingId} onClick={() => setDeleteCandidate(null)} type="button">Cancel</button>
            <button className="rounded bg-red-700 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60" disabled={!!deletingId} onClick={deleteAssessment} type="button">{deletingId ? "Deleting..." : "Delete"}</button>
          </div>
      </ModalDialog>}
      <form className="mb-6 grid items-end gap-4 md:grid-cols-2 xl:grid-cols-3" onSubmit={create}>
        <label className="label">Title<input className="field" placeholder="Title" value={form.title} onKeyDown={keepTextEntryLocal} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></label>
        <label className="label">Assessment Type<select className="field" value={form.assessmentType} onChange={(e) => setForm({ ...form, assessmentType: e.target.value })}>
          <option value="quiz">Quiz</option>
          <option value="seatwork">Seatwork</option>
          <option value="assignment">Assignment</option>
          <option value="exam">Exam</option>
          <option value="activity">Activity</option>
          <option value="programming">Programming</option>
        </select></label>
        <label className="label">Subject<select className="field" value={form.subjectRef} onChange={(e) => setForm({ ...form, subjectRef: e.target.value })} required>
          <option value="">Select existing subject</option>
          {(subjects.data || []).map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
        </select></label>
        <label className="label">Submission Date<input className="field" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} required /></label>
        <label className="label">Duration (minutes)<input className="field" min="1" type="number" value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })} /></label>
        <label className="label">Attempt Limit<select className="field" value={form.attemptLimit} onChange={(e) => setForm({ ...form, attemptLimit: Number(e.target.value) })}>
          <option value="1">One Attempt</option>
          <option value="2">Two Attempts</option>
          <option value="3">Three Attempts</option>
          <option value="0">Unlimited</option>
        </select></label>
        <label className="flex items-center gap-2 rounded border px-3 py-2 text-sm">
          <input checked={form.lockPreviousQuestions} onChange={(e) => setForm({ ...form, lockPreviousQuestions: e.target.checked })} type="checkbox" />
          Lock Previous
        </label>
        <label className="flex items-center gap-2 rounded border px-3 py-2 text-sm">
          <input checked={form.randomizeQuestions} onChange={(e) => setForm({ ...form, randomizeQuestions: e.target.checked })} type="checkbox" />
          Randomize Questions
        </label>
        <label className="flex items-center gap-2 rounded border px-3 py-2 text-sm">
          <input checked={form.randomizeChoices} onChange={(e) => setForm({ ...form, randomizeChoices: e.target.checked })} type="checkbox" />
          Randomize Choices
        </label>
        <button className="btn-primary px-3 py-2" type="submit">Create Draft</button>
      </form>
      {feedback}
      <div className="mb-4 flex flex-wrap gap-2">
        {[["all", "All"], ["active", "Active"], ["draft", "Drafts"], ["closed", "Closed"], ["completed", "Completed"], ["ai_review", "AI Review"]].map(([value, label]) => <button className={`rounded-lg border px-3 py-2 text-sm font-bold ${assessmentFilter === value ? "border-[#FF6B00] bg-[#FFF3E8] text-brand-700" : "border-slate-200 text-slate-600"}`} key={value} onClick={() => { setPage(1); setAssessmentFilter(value); }} type="button">{label}</button>)}
      </div>
      <label className="label mb-4 max-w-sm">Filter assessments by subject<select className="field" value={subjectFilter} onChange={(e) => { setPage(1); setSubjectFilter(e.target.value); }}>
        <option value="">All subjects</option>
        {(subjects.data || []).map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
      </select></label>
      {assessments.loading ? <LoadingState label="Loading assessments" /> : assessments.error ? <LoadingState error={assessments.error} /> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibleAssessments.map((row) => {
          const isAiGenerated = Boolean(row.generationId || row.originalAiVersion);
          const deadline = row.endDate || row.dueDate;
          return <article className="premium-card p-5" key={row._id}>
            <div className="flex items-start justify-between gap-3"><div><h3 className="font-black text-slate-950">{row.title}</h3><p className="mt-1 text-sm text-slate-500">{row.subject}</p></div><StatusBadge value={statusOf(row)} /></div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-slate-500">Source</dt><dd className="font-semibold">{isAiGenerated ? "AI Generated" : "Manual"}</dd></div><div><dt className="text-slate-500">Questions</dt><dd className="font-semibold">{row.questions?.length || 0}</dd></div><div><dt className="text-slate-500">Created</dt><dd className="font-semibold">{row.createdAt ? new Date(row.createdAt).toLocaleDateString() : "None"}</dd></div><div><dt className="text-slate-500">Deadline</dt><dd className="font-semibold">{deadline ? new Date(deadline).toLocaleString() : "None"}</dd></div></dl>
            <div className="mt-5 flex flex-wrap gap-2"><button className="btn-secondary min-h-0 px-2 py-1 text-xs" onClick={() => openReview(row._id)} type="button">Edit</button>{lifecycleActions(row)}<button className="btn-neutral min-h-0 px-2 py-1 text-xs" onClick={() => onViewSubmissions?.(row._id)} type="button">Submissions</button><button className="rounded border border-red-300 px-2 py-1 text-xs text-red-700 disabled:cursor-not-allowed disabled:opacity-60" disabled={!!deletingId} onClick={() => requestDelete(row)} type="button">Delete</button></div>
          </article>;
        })}
      </div>}
      {!assessments.loading && !assessments.error && !visibleAssessments.length && <p className="text-sm text-slate-500">No assessments match the selected filters.</p>}
      <div className="mt-4 flex items-center gap-3">
        <button className="btn-neutral" disabled={page === 1 || assessments.loading} onClick={() => setPage((value) => value - 1)} type="button">Previous</button>
        <span className="text-sm text-slate-600">Page {page}</span>
        <button className="btn-neutral" disabled={!assessments.data?.hasMore || assessments.loading} onClick={() => setPage((value) => value + 1)} type="button">Next</button>
      </div>
    </Panel>
    </div>
  );
}
