const AssessmentSession = require("../models/AssessmentSession");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const { storeSubmission, publishSubmission } = require("./assessmentAttemptSubmission");
const { assessmentDeadline, assessmentRound, attemptKey } = require("./assessmentAvailability");
const { assessmentForSession } = require("./assessmentEditing");

function failure(message, status = 409, code = "ATTEMPT_CHANGED") {
  return Object.assign(new Error(message), { status, code });
}

function deadline(assessment, session) {
  const closing = assessmentDeadline(assessment);
  return new Date(Math.min(+new Date(session.expiresAt), closing ? +new Date(closing) : Infinity));
}

function reason(assessment, session, now = new Date()) {
  return session.submissionReason || (session.violationCount >= 1 ? "tab_switch_limit"
    : session.fullscreenExitCount >= 3 ? "fullscreen_limit" : now >= deadline(assessment, session) ? "time_expired" : "normal");
}

function version(field, value) {
  return { $or: [{ [field]: value || 0 }, { [field]: { $exists: false } }] };
}

function activeFilter(session) {
  return { _id: session._id, student: session.student, assessment: session.assessment,
    status: { $nin: ["submitting", "submitted", "cancelled"] },
    $and: [version("draftRevision", session.draftRevision), version("violationCount", session.violationCount), version("fullscreenExitCount", session.fullscreenExitCount)] };
}

function parseAnswers(assessment, input) {
  let answers;
  try { answers = typeof input === "string" ? JSON.parse(input) : input; } catch { /* Validate below. */ }
  if (!Array.isArray(answers)) throw failure("Submitted answers must be a list.", 400, "INVALID_ANSWERS");
  const questions = new Set(assessment.questions.map(item => String(item._id || item)));
  const seen = new Set();
  return answers.map(item => {
    const id = String(item?.question || "");
    if (!questions.has(id) || seen.has(id)) throw failure("Invalid or duplicate answer question.", 400, "INVALID_ANSWERS");
    seen.add(id);
    const rawAnswer = item.answer ?? "";
    const answer = typeof rawAnswer === "boolean" || (typeof rawAnswer === "number" && Number.isFinite(rawAnswer)) ? String(rawAnswer) : rawAnswer;
    if (typeof answer !== "string" && !(answer && typeof answer === "object" && !Array.isArray(answer)
      && typeof answer.code === "string" && (answer.language == null || typeof answer.language === "string"))) {
      throw failure("Invalid answer value.", 400, "INVALID_ANSWERS");
    }
    return { question: id, answer: typeof answer === "string" ? answer : { code: answer.code, language: answer.language } };
  });
}

function snapshot(session, assessment) {
  return { _id: session._id, startedAt: session.startedAt, expiresAt: deadline(assessment, session),
    serverNow: new Date(), status: session.status || "active", reopenRound: session.reopenRound ?? null,
    draftAnswers: session.draftAnswers || [],
    draftRevision: session.draftRevision || 0, violationCount: session.violationCount || 0,
    fullscreenExitCount: session.fullscreenExitCount || 0, fullscreenWarningUntil: session.fullscreenWarningUntil,
    submissionReason: session.submissionReason, submissionId: session.submission };
}

async function finish(assessment, session, supportingDocument, deferPublish = false) {
  const key = attemptKey(assessment, session.student, session.reopenRound ?? null);
  let submission = await Submission.findOne(key);
  if (!submission) {
    submission = await storeSubmission(assessment, session, supportingDocument);
    if (!deferPublish) publishSubmission(submission, assessment);
  }
  await AssessmentSession.updateOne({ _id: session._id }, { $set: { status: "submitted", submission: submission._id } });
  return submission;
}

async function submit(assessment, session, body = {}, supportingDocument, deferPublish = false) {
  if (["submitting", "submitted"].includes(session.status)) return finish(assessment, session, supportingDocument, deferPublish);
  if (session.status === "cancelled") throw failure("This assessment attempt is closed.", 403);
  const submissionReason = reason(assessment, session);
  let draftAnswers = session.draftAnswers || [];
  if (submissionReason === "normal") {
    // Normal submissions still require every question, as before.
    draftAnswers = parseAnswers(assessment, body.answers ?? draftAnswers);
    const byId = new Map(draftAnswers.map(item => [String(item.question), item.answer]));
    const missing = assessment.questions.filter(question => {
      const value = byId.get(String(question._id));
      return !String(typeof value === "object" && value !== null ? value.code || value.answer || "" : value ?? "").trim();
    });
    if (missing.length) throw failure(`Answer all required questions before submitting. Missing: ${missing.length}`, 400, "MISSING_ANSWERS");
  }
  // Auto-submission grades the persisted snapshot, never late or forged answers.
  const frozen = await AssessmentSession.findOneAndUpdate(activeFilter(session), {
    $set: { status: "submitting", submissionReason, draftAnswers }, $inc: { draftRevision: 1 },
  }, { returnDocument: "after" });
  if (!frozen) throw failure("The attempt changed. Synchronize it before submitting.");
  return finish(assessment, frozen, supportingDocument, deferPublish);
}

async function state(assessment, session) {
  if (session.status === "cancelled") throw failure("This assessment attempt is closed.", 403);
  if (session.status === "submitted") return snapshot(session, assessment);
  if (session.status === "submitting" || reason(assessment, session) !== "normal") {
    const submission = await submit(assessment, session);
    return { ...snapshot(session, assessment), status: "submitted", submissionId: submission._id,
      submissionReason: submission.submissionReason };
  }
  // Enroll resumed legacy sessions without sweeping all historical sessions.
  await AssessmentSession.updateOne({ _id: session._id, status: { $exists: false } }, { $set: { status: "active", expiresAt: deadline(assessment, session) } });
  return snapshot(session, assessment);
}

async function saveDraft(assessment, session, body) {
  if (session.status === "submitting" || session.status === "submitted" || reason(assessment, session) !== "normal") return state(assessment, session);
  if (body.saveId && session.lastDraftSaveId === body.saveId) return snapshot(session, assessment);
  if (body.draftRevision !== (session.draftRevision || 0)) throw failure("Answers changed in another page. Reload the saved attempt.", 409, "DRAFT_CONFLICT");
  const draftAnswers = parseAnswers(assessment, body.answers);
  const saved = await AssessmentSession.findOneAndUpdate({ ...activeFilter(session), expiresAt: { $gt: new Date() } },
    { $set: { status: "active", draftAnswers, lastDraftSaveId: typeof body.saveId === "string" ? body.saveId.slice(0, 80) : undefined }, $inc: { draftRevision: 1 } }, { returnDocument: "after" });
  if (!saved) throw failure("The attempt changed while saving. Synchronize it before continuing.");
  return snapshot(saved, assessment);
}

async function recordViolation(assessment, session, body) {
  if (typeof body.eventId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(body.eventId)
    || !Number.isInteger(body.expectedCount) || body.expectedCount < 0 || body.expectedCount > 2) {
    throw failure("Invalid violation request.", 400, "INVALID_VIOLATION");
  }
  if (body.kind !== undefined && !["fullscreen", "tab_hidden"].includes(body.kind)) throw failure("Invalid activity type.", 400, "INVALID_VIOLATION");
  const fullscreen = body.kind === "fullscreen";
  const counter = fullscreen ? "fullscreenExitCount" : "violationCount";
  // A lost response can be retried with the same ID without adding a departure.
  if (session.violations?.some(event => event.eventId === body.eventId)) return state(assessment, session);
  if (["submitting", "submitted"].includes(session.status) || reason(assessment, session) !== "normal") return state(assessment, session);
  if (body.expectedCount !== (session[counter] || 0)) throw failure("Violation sequence changed. Synchronize this attempt.", 409, "VIOLATION_CONFLICT");
  let draft = {};
  if (body.answers !== undefined) {
    if (body.draftRevision !== (session.draftRevision || 0)) throw failure("Answers changed while leaving. Retry synchronization.", 409, "DRAFT_CONFLICT");
    draft = { draftAnswers: parseAnswers(assessment, body.answers) };
  }
  const saved = await AssessmentSession.findOneAndUpdate({ ...activeFilter(session), expiresAt: { $gt: new Date() },
    "violations.eventId": { $ne: body.eventId } }, {
    $inc: { [counter]: 1, ...(body.answers !== undefined ? { draftRevision: 1 } : {}) },
    $push: { violations: { eventId: body.eventId, recordedAt: new Date(), kind: fullscreen ? "fullscreen" : "tab_hidden" } },
    $set: { ...draft, ...(!fullscreen || body.expectedCount === 2
      ? { status: "submitting", submissionReason: fullscreen ? "fullscreen_limit" : "tab_switch_limit" }
      : { fullscreenWarningUntil: new Date(Date.now() + 5000) }) },
  }, { returnDocument: "after" });
  if (!saved) throw failure("The attempt changed while recording the departure. Synchronize it before continuing.");
  return state(assessment, saved);
}

async function recoverDueAttempts() {
  // Persistent state makes interrupted finalization safe across requests, restarts,
  // and multiple backend processes. Submission's unique key is the final arbiter.
  const rows = await AssessmentSession.find({ status: { $in: ["active", "submitting"] }, $or: [
    { expiresAt: { $lte: new Date() } }, { violationCount: { $gte: 1 } }, { fullscreenExitCount: { $gte: 3 } }, { status: "submitting" },
  ] }).sort({ expiresAt: 1 }).limit(100);
  for (const session of rows) {
    try {
      const assessment = await Assessment.findById(session.assessment).populate("questions");
      if (!assessment) continue;
      if (session.status === "active" && (assessment.status !== "published"
        || (session.reopenRound ?? null) !== assessmentRound(assessment))) {
        await AssessmentSession.updateOne({ _id: session._id, status: "active" }, { $set: { status: "cancelled" } });
        continue;
      }
      await state(await assessmentForSession(assessment, session), session);
    } catch (error) { console.error("Assessment finalization retry failed:", error.message); }
  }
}

function startAssessmentAttemptRecovery() {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try { await recoverDueAttempts(); } catch (error) { console.error("Assessment recovery failed:", error.message); }
    finally { running = false; }
  }
  void run();
  const timer = setInterval(run, 5000);
  timer.unref();
}

module.exports = { deadline, reason, snapshot, parseAnswers, submit, state, saveDraft, recordViolation, recoverDueAttempts, startAssessmentAttemptRecovery };
