const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const express = require("express");
const User = require("../models/User");
const Subject = require("../models/Subject");
const Assessment = require("../models/Assessment");
const Question = require("../models/Question");
const Session = require("../models/AssessmentSession");
const Submission = require("../models/Submission");
const { signSession } = require("../services/authSession");

test("regular assessment integrity: authenticated HTTP and MongoDB persistence", {
  skip: process.env.RUN_ASSESSMENT_INTEGRATION !== "1", timeout: 120000,
}, async t => {
  require("dotenv").config({ path: require("node:path").join(__dirname, "../.env"), quiet: true });
  const run = `assessment-integrity-${randomUUID()}`;
  const userIds = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
  const subjectId = new mongoose.Types.ObjectId();
  const assessmentIds = [], questionIds = [];
  let server;
  // Keep this database test deterministic and avoid external AI calls or messages.
  mock.method(require("../services/submissionGrading"), "publishResult", async () => {});
  mock.method(require("../services/overallAssessmentFeedback"), "queueOverallFeedback", () => ({ status: "completed" }));
  try {
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, serverSelectionTimeoutMS: 10000 });
    await Session.createIndexes(); await Submission.createIndexes();
    const users = [];
    for (const [index, role] of ["teacher", "student", "student"].entries()) {
      users.push(await User.create({ _id: userIds[index], firstName: "Integrity", lastName: `Fixture ${index}`,
        email: `${run}-${index}@example.invalid`, password: randomUUID(), role, isActive: true }));
    }
    const [teacher, student, outsider] = users;
    await Subject.create({ _id: subjectId, name: run, code: run, teacher: teacher._id, students: [student._id] });
    const app = express();
    app.use(express.json());
    app.use("/student", require("../routes/studentRoutes"));
    app.use("/submissions", require("../routes/submissionRoutes"));
    app.use(require("../middleware/errorHandler"));
    server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function api(method, path, body, user = student, expected = 200) {
      const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${signSession(user)}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const data = await response.json();
      if (expected != null) assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
      return { ...data, httpStatus: response.status };
    }
    async function createAttempt() {
      const id = new mongoose.Types.ObjectId(); assessmentIds.push(id);
      const questions = await Question.create([
        { teacher: teacher._id, assessment: id, type: "identification", text: "Two plus two?", answerKey: "4", points: 5 },
        { teacher: teacher._id, assessment: id, type: "true_false", text: "Four is even.", answerKey: "true", points: 3 },
      ]);
      questionIds.push(...questions.map(value => value._id));
      await Assessment.create({ _id: id, teacher: teacher._id, subjectRef: subjectId, subject: run, title: run, assessmentType: "exam",
        status: "published", isPublished: true, durationMinutes: 30, questions: questions.map(value => value._id), totalPoints: 8 });
      const attempt = await api("POST", `/student/assessments/${id}/start`);
      return { id, questions, attempt, path: `/student/assessments/${id}/attempt`,
        answers: [{ question: String(questions[0]._id), answer: "4" }, { question: String(questions[1]._id), answer: "true" }] };
    }

    await t.test("authentication and enrollment precede all attempt mutations", async () => {
      const f = await createAttempt();
      const body = { attemptId: f.attempt._id, eventId: randomUUID(), expectedCount: 0 };
      await api("POST", `${f.path}/violations`, body, null, 401);
      await api("POST", `${f.path}/violations`, body, teacher, 403);
      await api("POST", `${f.path}/violations`, body, outsider, 403);
      await api("POST", `${f.path}/violations`, { ...body, attemptId: String(new mongoose.Types.ObjectId()) }, student, 403);
      assert.equal((await Session.findById(f.attempt._id)).violationCount, 0);
    });

    await t.test("refresh, draft retries, concurrent events, first-departure grading, teacher visibility and duplicate submission", async () => {
      const f = await createAttempt();
      const draft = { attemptId: f.attempt._id, saveId: randomUUID(), draftRevision: 0, answers: f.answers };
      const saved = await api("PUT", `${f.path}/draft`, draft);
      assert.equal(saved.draftRevision, 1);
      assert.equal((await api("PUT", `${f.path}/draft`, draft)).draftRevision, 1);
      const submitted=await api("POST",f.path+"/violations",{attemptId:f.attempt._id,eventId:randomUUID(),expectedCount:0});
      const stored = await Submission.findById(submitted.submissionId);
      assert.equal(stored.score, 8);
      assert.equal(stored.violationCount, 1);
      assert.equal(stored.submissionReason, "tab_switch_limit");
      assert.equal(stored.violations.length, 1);
      assert.equal(await Submission.countDocuments({ assessment: f.id, student: student._id }), 1);
      assert.equal((await Session.findById(f.attempt._id)).status, "submitted");
      await api("POST", `/submissions/${f.id}`, { answers: f.answers }, student, 403);
      const review = await api("GET", `/submissions/${stored._id}`, undefined, teacher);
      assert.equal(review.student.name, student.name);
      assert.equal(review.assessment.title, run);
      assert.equal(review.violationCount, 1);
      assert.equal(review.submissionReason, "tab_switch_limit");
    });

    await t.test("expiry uses saved answers, grades unanswered items normally, and rejects late replacements", async () => {
      const f = await createAttempt();
      await api("PUT", `${f.path}/draft`, { attemptId: f.attempt._id, saveId: randomUUID(), draftRevision: 0, answers: [f.answers[0]] });
      await Session.updateOne({ _id: f.attempt._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      const response = await api("PUT", `${f.path}/draft`, { attemptId: f.attempt._id, saveId: randomUUID(), draftRevision: 1, answers: f.answers });
      const stored = await Submission.findById(response.submissionId);
      assert.equal(stored.score, 5);
      assert.equal(stored.totalPossiblePoints, 8);
      assert.equal(stored.timeExpired, true);
      assert.equal(stored.submissionReason, "time_expired");
      assert.equal((await api("GET", f.path)).submissionId, response.submissionId);
      assert.equal(await Submission.countDocuments({ assessment: f.id }), 1);
    });

    await t.test("fullscreen strikes survive resume and third exit submits once through authenticated MongoDB routes", async () => {
      const f = await createAttempt();
      let state = f.attempt;
      for (let count = 0; count < 3; count++) {
        const body = { attemptId: state._id, kind: "fullscreen", eventId: randomUUID(), expectedCount: count,
          draftRevision: state.draftRevision, answers: f.answers };
        state = await api("POST", `${f.path}/violations`, body);
        const retried = await api("POST", `${f.path}/violations`, body);
        assert.equal(retried.fullscreenExitCount, count + 1);
        if (count < 2) {
          assert.equal(state.status, "active");
          assert.equal(await Submission.countDocuments({ assessment: f.id }), 0);
          const resumed = await api("POST", `/student/assessments/${f.id}/start`);
          assert.equal(resumed.fullscreenExitCount, count + 1);
          assert.equal(resumed.expiresAt, f.attempt.expiresAt);
        }
      }
      const saved = await Submission.findById(state.submissionId);
      assert.equal(saved.score, 8); assert.equal(saved.fullscreenExitCount, 3);
      assert.equal(saved.violationCount, 0); assert.equal(saved.submissionReason, "fullscreen_limit");
      assert.equal(await Submission.countDocuments({ assessment: f.id }), 1);
    });

    await t.test("normal submission retains scoring and active attempts remain open without a violation", async () => {
      const f = await createAttempt();
      const state = await api("GET", f.path);
      assert.equal(state.violationCount, 0);
      assert.equal(state.status, "active");
      assert.equal(await Submission.countDocuments({ assessment: f.id }), 0);
      const submission = await api("POST", `/submissions/${f.id}`, { answers: f.answers, timeExpired: true, violationCount: 3 }, student, 201);
      assert.equal(submission.score, 8);
      assert.equal(submission.submissionReason, "normal");
      assert.equal(submission.violationCount, 0);
    });

    await t.test("interrupted first-departure finalization persists its lock and safely resumes", async () => {
      const f = await createAttempt();
      await api("PUT", `${f.path}/draft`, { attemptId: f.attempt._id, saveId: randomUUID(), draftRevision: 0, answers: f.answers });
      const original = Submission.create;
      const createMock = mock.method(Submission, "create", async () => { throw new Error("Simulated temporary write interruption"); });
      const body = { attemptId: f.attempt._id, eventId: randomUUID(), expectedCount: 0 };
      await api("POST", `${f.path}/violations`, body, student, 500);
      assert.equal((await Session.findById(f.attempt._id)).status, "submitting");
      createMock.mock.restore();
      assert.equal(Submission.create, original);
      const recovered = await api("POST", `${f.path}/violations`, body);
      assert.equal(recovered.violationCount, 1);
      assert.equal((await Submission.findById(recovered.submissionId)).score, 8);
      assert.equal(await Submission.countDocuments({ assessment: f.id }), 1);
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.readyState === 1) {
      // Cleanup is limited to the exact disposable IDs allocated in this test.
      await Submission.deleteMany({ assessment: { $in: assessmentIds } });
      await Session.deleteMany({ assessment: { $in: assessmentIds } });
      await Question.deleteMany({ _id: { $in: questionIds } });
      await Assessment.deleteMany({ _id: { $in: assessmentIds } });
      await Subject.deleteOne({ _id: subjectId });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    await mongoose.disconnect();
    mock.restoreAll();
  }
});
