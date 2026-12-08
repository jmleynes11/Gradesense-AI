const { test, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const Session = require("../models/AssessmentSession");
const Submission = require("../models/Submission");
const Assessment = require("../models/Assessment");
const Subject = require("../models/Subject");
const attempts = require("../services/assessmentAttemptService");
const controller = require("../controllers/assessmentAttemptController");
const grading = require("../services/submissionGrading");

const ids = { assessment: "507f1f77bcf86cd799439011", student: "507f1f77bcf86cd799439012", session: "507f1f77bcf86cd799439013", question: "507f1f77bcf86cd799439014" };
const assessment = { _id: ids.assessment, subjectRef: "507f1f77bcf86cd799439015", status: "published", durationMinutes: 30,
  questions: [{ _id: ids.question, type: "identification", text: "Two plus two?", answerKey: "4", points: 5 }] };
const clone = value => structuredClone(value);

function matches(doc, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === "$and") return condition.every(value => matches(doc, value));
    if (key === "$or") return condition.some(value => matches(doc, value));
    const actual = key === "violations.eventId" ? doc.violations.map(value => value.eventId) : doc[key];
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      return Object.entries(condition).every(([op, value]) => {
        if (op === "$exists") return (actual !== undefined) === value;
        if (op === "$ne") return Array.isArray(actual) ? !actual.includes(value) : actual !== value;
        if (op === "$nin") return !value.includes(actual);
        if (op === "$in") return value.includes(actual);
        if (op === "$gt") return actual > value;
        if (op === "$gte") return actual >= value;
        if (op === "$lte") return actual <= value;
        throw new Error(`Unhandled operator: ${op}`);
      });
    }
    return String(actual) === String(condition);
  });
}

function fixture(overrides = {}) {
  let saved = { _id: ids.session, assessment: ids.assessment, student: ids.student, status: "active", draftAnswers: [],
    startedAt: new Date(Date.now() - 10000), expiresAt: new Date(Date.now() + 600000), draftRevision: 0, violationCount: 0, violations: [], ...overrides };
  let submission, creates = 0;
  function apply(update) {
    Object.assign(saved, update.$set);
    for (const [key, value] of Object.entries(update.$inc || {})) saved[key] = (saved[key] || 0) + value;
    for (const [key, value] of Object.entries(update.$push || {})) saved[key].push(value);
  }
  mock.method(Session, "findOne", async filter => matches(saved, filter) ? clone(saved) : null);
  mock.method(Session, "findOneAndUpdate", async (filter, update) => {
    if (!matches(saved, filter)) return null;
    apply(update); return clone(saved);
  });
  mock.method(Session, "updateOne", async (filter, update) => {
    if (!matches(saved, filter)) return { matchedCount: 0 };
    apply(update); return { matchedCount: 1 };
  });
  mock.method(Submission, "findOne", async () => submission || null);
  mock.method(Submission, "create", async data => {
    if (submission) throw Object.assign(new Error("duplicate"), { code: 11000 });
    creates++;
    submission = new Submission(data);
    await submission.validate();
    return submission;
  });
  mock.method(grading, "publishResult", async () => {});
  mock.method(grading, "queueSubmissionGrading", () => {});
  return { get session() { return clone(saved); }, get submission() { return submission; }, get creates() { return creates; },
    async violation(index, eventId = `departure-event-${index}`) {
      return attempts.recordViolation(assessment, clone(saved), { eventId, expectedCount: index - 1 });
    } };
}
afterEach(() => mock.restoreAll());

test("fullscreen strikes persist independently, retry idempotently and submit saved answers only on strike three", async () => {
  const f = fixture();
  const startedAt = f.session.startedAt, expiresAt = f.session.expiresAt;
  for (let count = 0; count < 3; count++) {
    const body = { kind: "fullscreen", eventId: `fullscreen-event-${count}`, expectedCount: count,
      draftRevision: f.session.draftRevision, answers: [{ question: ids.question, answer: "4" }] };
    const result = await attempts.recordViolation(assessment, f.session, body);
    await attempts.recordViolation(assessment, f.session, body);
    assert.equal(f.session.fullscreenExitCount, count + 1);
    assert.equal(f.session.violationCount, 0);
    assert.deepEqual(f.session.startedAt, startedAt); assert.deepEqual(f.session.expiresAt, expiresAt);
    if (count < 2) {
      assert.equal(result.status, "active"); assert.equal(f.creates, 0);
      assert.ok(+new Date(result.fullscreenWarningUntil) > Date.now());
      assert.equal((await attempts.state(assessment, f.session)).fullscreenExitCount, count + 1);
    }
  }
  assert.equal(f.creates, 1); assert.equal(f.submission.score, 5);
  assert.equal(f.submission.fullscreenExitCount, 3); assert.equal(f.submission.submissionReason, "fullscreen_limit");
});

test("tab departure still submits immediately following a fullscreen warning", async () => {
  const f = fixture();
  await attempts.recordViolation(assessment, f.session, { kind: "fullscreen", eventId: "fullscreen-event-1", expectedCount: 0 });
  await f.violation(1);
  assert.equal(f.creates, 1); assert.equal(f.submission.submissionReason, "tab_switch_limit");
  assert.equal(f.submission.fullscreenExitCount, 1);
});

test("first departure atomically saves current answers and submits only once",async()=>{
 const f=fixture(); const body={eventId:"first-departure-event",expectedCount:0,draftRevision:0,answers:[{question:ids.question,answer:"4"}]};
 const result=await attempts.recordViolation(assessment,f.session,body); assert.equal(result.status,"submitted"); assert.equal(f.submission.score,5);
 await attempts.recordViolation(assessment,f.session,body); assert.equal(f.creates,1); assert.equal(f.session.violationCount,1);
});
test("stale drafts and unknown or duplicate question IDs are rejected", async () => {
  const f = fixture({ draftRevision: 2 });
  await assert.rejects(attempts.saveDraft(assessment, f.session, { draftRevision: 1, answers: [] }), { code: "DRAFT_CONFLICT" });
  for (const answers of [[{ question: ids.student, answer: "x" }], [{ question: ids.question, answer: "4" }, { question: ids.question, answer: "3" }]]) {
    await assert.rejects(attempts.saveDraft(assessment, f.session, { draftRevision: 2, answers }), { code: "INVALID_ANSWERS" });
  }
  assert.equal(f.session.draftRevision, 2);
});

test("automatic expiry grades the saved snapshot, permits unanswered items, and cannot be forged by the client", async () => {
  let f = fixture();
  await assert.rejects(attempts.submit(assessment, f.session, { answers: [], timeExpired: true, submissionReason: "tab_switch_limit" }), { code: "MISSING_ANSWERS" });
  assert.equal(f.creates, 0);
  mock.restoreAll();
  f = fixture({ expiresAt: new Date(Date.now() - 1) });
  const result = await attempts.submit(assessment, f.session, { answers: [{ question: ids.question, answer: "4" }] });
  assert.equal(result.submissionReason, "time_expired");
  assert.equal(result.timeExpired, true);
  assert.equal(result.score, 0);
  assert.equal(result.answers[0].isCorrect, false);
  assert.equal(f.session.status, "submitted");
});

test("submitted attempts ignore further drafts and departures and return one existing submission", async () => {
  const f = fixture({ draftAnswers: [{ question: ids.question, answer: "4" }] });
  await f.violation(1);
  await attempts.submit(assessment, f.session, { answers: [] });
  await attempts.saveDraft(assessment, f.session, { draftRevision: 0, answers: [] });
  await attempts.recordViolation(assessment, f.session, { eventId: "another-departure-id", expectedCount: 2 });
  assert.equal(f.creates, 1);
  assert.equal(f.session.violationCount, 1);
  assert.equal(f.submission.score, 5);
});

test("a network/database failure after the first departure retains a frozen attempt and retries safely", async () => {
  const f = fixture({ draftAnswers: [{ question: ids.question, answer: "4" }] });
  const create = Submission.create;
  Submission.create = async () => { throw new Error("Database temporarily unavailable"); };
  await assert.rejects(f.violation(1), /temporarily unavailable/);
  assert.equal(f.session.status, "submitting");
  assert.equal(f.session.violationCount, 1);
  Submission.create = create;
  await Promise.all([attempts.state(assessment, f.session), attempts.state(assessment, f.session)]);
  assert.equal(f.creates, 1);
  assert.equal(f.session.status, "submitted");
});

test("expired attempts finalize without recording additional violations", async () => {
  const f = fixture({ expiresAt: new Date(Date.now() - 1000), violationCount: 0 });
  await attempts.recordViolation(assessment, f.session, { eventId: "late-departure-id-2", expectedCount: 0 });
  assert.equal(f.session.violationCount, 0);
  assert.equal(f.submission.submissionReason, "time_expired");
});

test("backend recovery submits expired attempts without a connected browser and does not submit open attempts", async () => {
  const f = fixture();
  mock.method(Session, "find", filter => {
    const result = Promise.resolve(matches(f.session, filter) ? [f.session] : []);
    result.sort = () => result; result.limit = () => result;
    return result;
  });
  mock.method(Assessment, "findById", () => ({ populate: async () => assessment }));
  await attempts.recoverDueAttempts();
  assert.equal(f.creates, 0);
  mock.restoreAll();
  const expired = fixture({ expiresAt: new Date(Date.now() - 1000), draftAnswers: [{ question: ids.question, answer: "4" }] });
  mock.method(Session, "find", filter => {
    const result = Promise.resolve(matches(expired.session, filter) ? [expired.session] : []);
    result.sort = () => result; result.limit = () => result;
    return result;
  });
  mock.method(Assessment, "findById", () => ({ populate: async () => assessment }));
  await attempts.recoverDueAttempts();
  assert.equal(expired.creates, 1);
  assert.equal(expired.submission.submissionReason, "time_expired");
  assert.equal(expired.submission.score, 5);
});

test("attempt endpoints bind all mutations to the authenticated enrolled student and exact attempt", async () => {
  const f = fixture();
  mock.method(Assessment, "findById", () => ({ populate: async () => assessment }));
  mock.method(Subject, "exists", async () => true);
  const response = () => ({ status(code) { this.code = code; return this; }, json(body) { this.body = body; } });
  for (const [student, attemptId] of [[ids.question, ids.session], [ids.student, ids.question]]) {
    const res = response();
    await controller.recordViolation({ method: "POST", params: { id: ids.assessment }, user: { _id: student },
      body: { attemptId, eventId: "valid-departure-id", expectedCount: 0 } }, res);
    assert.equal(res.code, 403);
  }
  Subject.exists.mock.mockImplementation(async () => false);
  const denied = response();
  await controller.state({ method: "GET", params: { id: ids.assessment }, user: { _id: ids.student }, body: {} }, denied);
  assert.equal(denied.code, 403);
  assert.equal(f.session.violationCount, 0);
});
