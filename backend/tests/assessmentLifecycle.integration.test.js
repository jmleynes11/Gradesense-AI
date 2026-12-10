const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const User = require("../models/User");
const Subject = require("../models/Subject");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const AssessmentSession = require("../models/AssessmentSession");
const { signSession } = require("../services/authSession");
const { ensureAssessmentAttemptIndexes } = require("../utils/assessmentAttemptIndexes");

test("assessment editing, reopening, and submission history over HTTP and MongoDB", {
  skip: process.env.RUN_ASSESSMENT_INTEGRATION !== "1", timeout: 90000,
}, async (t) => {
  require("dotenv").config({ path: require("node:path").join(__dirname, "../.env"), quiet: true });
  const dbName = "gs_lifecycle_" + randomUUID().replaceAll("-", "").slice(0, 24);
  const id = () => new mongoose.Types.ObjectId();
  let createdCollection = false;
  t.mock.method(require("../services/overallAssessmentFeedback"), "queueOverallFeedback", () => undefined);
  t.after(async () => {
    try {
      if (createdCollection && mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await mongoose.disconnect();
    }
  });
  await mongoose.connect(process.env.TEST_MONGO_URI || process.env.MONGO_URI, {
    dbName, autoIndex: false, serverSelectionTimeoutMS: 10000,
  });
  for (const model of [Submission, AssessmentSession]) {
    await model.collection.createIndex({ assessment: 1, student: 1 }, { unique: true });
    createdCollection = true;
  }
  await ensureAssessmentAttemptIndexes();
  for (const model of [Submission, AssessmentSession]) {
    const indexes = await model.collection.indexes();
    assert.ok(indexes.some((index) => index.unique && index.key.reopenRound === 1));
    assert.ok(indexes.every((index) => index.name !== "assessment_1_student_1"));
  }

  async function user(role, name) {
    return User.create({ firstName: name, lastName: "Assessment", role, email: name.toLowerCase() + "@example.invalid",
      password: randomUUID(), isActive: true });
  }
  const [teacher, otherTeacher, admin, firstStudent, secondStudent, thirdStudent, outsider] = await Promise.all([
    user("teacher", "Creator"), user("teacher", "Other"), user("admin", "Admin"),
    user("student", "First"), user("student", "Second"), user("student", "Third"), user("student", "Outsider"),
  ]);
  const subject = await Subject.create({ name: "Mathematics", code: "MATH", teacher: teacher._id,
    students: [firstStudent._id, secondStudent._id, thirdStudent._id] });
  const app = express();
  app.use(express.json());
  app.use("/assessments", require("../routes/assessmentRoutes"));
  app.use("/questions", require("../routes/questionRoutes"));
  app.use("/student", require("../routes/studentRoutes"));
  app.use("/submissions", require("../routes/submissionRoutes"));
  app.use(require("../middleware/errorHandler"));
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  try {
    async function api(actor, method, path, body, expected = 200) {
      const response = await fetch("http://127.0.0.1:" + server.address().port + path, {
        method, headers: { Authorization: "Bearer " + signSession(actor), "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const data = await response.json();
      assert.equal(response.status, expected, method + " " + path + " " + JSON.stringify(data));
      return data;
    }
    const later = (offset = 3600000) => new Date(Date.now() + offset).toISOString();
    const original = await api(teacher, "POST", "/assessments", {
      title: "Number Quiz", subjectRef: subject._id, assessmentType: "quiz", dueDate: later(),
    }, 201);
    const path = "/assessments/" + original._id;
    const studentPath = "/student/assessments/" + original._id;
    const submissionPath = "/submissions/" + original._id;
    const question = await api(teacher, "POST", "/questions", {
      assessment: original._id, type: "multiple_choice", text: "Which is even?", choices: ["1", "2", "3", "5"], answerKey: "2", points: 4,
    }, 201);
    await api(teacher, "POST", "/questions", { assessment: original._id, type: "true_false", text: "One is odd.", answerKey: "True" }, 201);
    assert.equal((await api(teacher, "POST", path + "/publish")).lifecycleStatus, "active");
    await api(outsider, "POST", studentPath + "/start", undefined, 404);
    const first = await api(firstStudent, "POST", studentPath + "/start");
    const abandoned = await api(secondStudent, "POST", studentPath + "/start");
    const activeQuestions = (await api(firstStudent, "GET", studentPath)).questions;
    assert.ok(activeQuestions.every((item) => item.answerKey === undefined));
    const initialAnswers = activeQuestions.map((item) => ({ question: item._id, answer: item.type === "true_false" ? "True" : "2" }));
    const initial = await api(firstStudent, "POST", submissionPath, { attemptId: first._id, answers: initialAnswers }, 201);
    assert.equal(initial.attemptNumber, 1);
    assert.equal(initial.finalScore, 5);
    await api(teacher, "PATCH", "/submissions/" + initial._id + "/override", { score: 4, teacherComments: "Saved original feedback." });
    // Existing records can omit the field entirely. They still occupy the original window.
    await Submission.updateOne({ _id: initial._id }, { $unset: { reopenRound: 1 } });
    await api(firstStudent, "POST", studentPath + "/start", undefined, 403);
    assert.equal((await api(teacher, "PUT", path, { status: "closed" })).lifecycleStatus, "closed");
    assert.equal((await api(secondStudent, "GET", studentPath)).questions, undefined);
    await api(secondStudent, "POST", submissionPath, { attemptId: abandoned._id, answers: initialAnswers }, 400);

    const prior = await api(teacher, "GET", path);
    const edit = {
      expectedVersion: prior.__v, title: "Revised Number Quiz", instructions: "Choose one answer.", passingMark: 90,
      dueDate: later(7200000), durationMinutes: 55, randomizeChoices: false,
      questions: [
        { _id: question._id, text: "Which is odd?", choices: ["2", "4", "6", "7"], answerKey: "7" },
        { type: "identification", text: "What is twice two?", answerKey: "4", points: 2 },
      ],
    };
    await api(otherTeacher, "PUT", path, edit, 404);
    await api(firstStudent, "PUT", path, edit, 403);
    await api(teacher, "PUT", path, { ...edit, questions: [{ _id: String(id()), type: "essay", text: "Invalid reference" }] }, 400);
    const revised = await api(teacher, "PUT", path, edit);
    assert.equal(revised._id, original._id);
    assert.equal(revised.totalPoints, 6);
    assert.equal(revised.questions.length, 2);
    assert.notEqual(revised.questions[0]._id, question._id);
    await api(teacher, "PUT", path, edit, 409);
    assert.equal(await Assessment.countDocuments({ teacher: teacher._id }), 1);
    const refreshed = await api(teacher, "GET", path);
    assert.equal(refreshed.title, edit.title);
    assert.equal(refreshed.instructions, edit.instructions);
    assert.equal(refreshed.durationMinutes, 55);
    assert.equal(refreshed.questions[0].answerKey, "7");
    await api(teacher, "POST", path + "/publish", undefined, 409);

    const reopenPath = path + "/reopen";
    const deadline = later(10800000);
    await api(otherTeacher, "POST", reopenPath, { dueDate: deadline, allowFirstAttempt: true, allowRetake: false }, 404);
    await api(teacher, "POST", reopenPath, { dueDate: later(-1000), allowFirstAttempt: true, allowRetake: false }, 400);
    await api(teacher, "POST", reopenPath, { dueDate: deadline, allowFirstAttempt: false, allowRetake: false }, 400);
    const reopened = await api(teacher, "POST", reopenPath, { dueDate: deadline, allowFirstAttempt: true, allowRetake: false });
    assert.equal(reopened._id, original._id);
    assert.equal(reopened.lifecycleStatus, "active");
    assert.equal(reopened.dueDate, deadline);
    const upcoming = (await api(secondStudent, "GET", "/student/dashboard")).upcomingAssessments;
    assert.equal(upcoming.find((item) => item._id === original._id).dueDate, deadline);
    assert.equal((await api(firstStudent, "GET", studentPath)).canStart, false);
    await api(firstStudent, "POST", studentPath + "/start", undefined, 403);
    const second = await api(secondStudent, "POST", studentPath + "/start");
    assert.notEqual(second._id, abandoned._id);
    await api(secondStudent, "POST", submissionPath, { attemptId: abandoned._id, answers: initialAnswers }, 403);
    const reopenedQuestions = (await api(secondStudent, "GET", studentPath)).questions;
    const correct = reopenedQuestions.map((item) => ({ question: item._id, answer: item.type === "multiple_choice" ? "7" : "4" }));
    assert.equal((await api(secondStudent, "POST", submissionPath, { attemptId: second._id, answers: correct }, 201)).finalScore, 6);

    assert.equal((await api(teacher, "PUT", path, { status: "completed" })).lifecycleStatus, "completed");
    await api(admin, "PUT", path, { description: "Reviewed by the administrator." });
    const newDeadline = later(14400000);
    await api(admin, "POST", reopenPath, { dueDate: newDeadline, allowFirstAttempt: false, allowRetake: true });
    assert.equal((await api(firstStudent, "GET", studentPath)).studentStatus, "Retake Available");
    assert.equal((await api(firstStudent, "GET", "/student/dashboard")).upcomingAssessments[0].dueDate, newDeadline);
    assert.equal((await api(thirdStudent, "GET", studentPath)).canStart, false);
    await api(thirdStudent, "POST", studentPath + "/start", undefined, 403);
    await api(outsider, "POST", studentPath + "/start", undefined, 404);
    const [retake, repeated] = await Promise.all([api(firstStudent, "POST", studentPath + "/start"), api(firstStudent, "POST", studentPath + "/start")]);
    assert.equal(retake._id, repeated._id);
    assert.notEqual(retake._id, first._id);
    assert.deepEqual(retake.draftAnswers, []);
    // Active edits affect new starts. This already-started retake keeps its questions and rubric.
    await api(teacher, "PUT", path, { questions: [{ _id: revised.questions[0]._id, points: 10 }, { _id: revised.questions[1]._id }] });
    assert.ok((await api(firstStudent, "GET", studentPath)).questions.some((item) => item._id === revised.questions[0]._id));
    const result = await api(firstStudent, "POST", submissionPath, { attemptId: retake._id, answers: correct }, 201);
    assert.equal(result.attemptNumber, 2);
    assert.equal(result.finalScore, 6);
    assert.notEqual(result._id, initial._id);
    await api(firstStudent, "POST", studentPath + "/start", undefined, 403);
    await api(firstStudent, "POST", submissionPath, { attemptId: retake._id, answers: correct }, 403);

    const history = await api(firstStudent, "GET", "/student/history");
    assert.deepEqual(history.submissions.map((item) => item.attemptNumber), [2, 1]);
    const rows = await api(teacher, "GET", "/submissions?assessmentId=" + original._id);
    assert.deepEqual(rows.filter((row) => row.student._id === String(firstStudent._id)).map((row) => row.attemptNumber).sort(), [1, 2]);
    const oldResult = await api(teacher, "GET", "/submissions/" + initial._id);
    assert.equal(oldResult.finalScore, 4);
    assert.equal(oldResult.teacherComments, "Saved original feedback.");
    assert.equal(oldResult.answers.find((answer) => answer.questionText === "Which is even?").correctAnswer, "2");
    assert.equal(oldResult.passingMark, 75);

    // An expired publication is displayed as closed and must use the reopen action.
    await Assessment.updateOne({ _id: original._id }, { dueDate: new Date(Date.now() - 1000) });
    assert.equal((await api(teacher, "GET", path)).lifecycleStatus, "closed");
    assert.equal((await api(teacher, "GET", "/assessments?status=closed")).length, 1);
    await api(teacher, "POST", reopenPath, { dueDate: later(), allowFirstAttempt: true, allowRetake: true });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
