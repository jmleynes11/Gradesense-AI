const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { analyticsData, questionMetrics } = require("../services/assessmentAnalytics");
const { gradebookData } = require("../services/gradeReportData");
const { signSession } = require("../services/authSession");
const User = require("../models/User");
const Subject = require("../models/Subject");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const Question = require("../models/Question");
const RevokedToken = require("../models/RevokedToken");

const oid = (number) => number.toString(16).padStart(24, "0");
const teacher = { _id: oid(1), role: "teacher", isActive: true };
const outsider = { _id: oid(2), role: "teacher", isActive: true };
const student = (number, name) => ({ _id: oid(number), name, role: "student", isActive: true });
const [amy, ben, cy, dev, former] = [student(10, "Amy"), student(11, "Ben"), student(12, "Cy"), student(13, "Dev"), student(14, "Former")];
const students = [amy, ben, cy, dev, former];
const subject = (number, name, roster, props = {}) => ({ _id: oid(number), teacher: teacher._id, name,
  students: roster.map((item) => item._id), ...props });
const science = subject(20, "Science", [amy, ben, cy]);
const computing = subject(21, "Computing", [amy, dev]);
const archived = subject(22, "Archived", [dev], { archived: true });
const foreign = subject(23, "Foreign", [former], { teacher: outsider._id });
const assessment = (number, subject, assessmentType, props = {}) => ({ _id: oid(number), teacher: subject.teacher,
  title: `${subject.name} ${assessmentType}`, subjectRef: subject._id, assessmentType, status: "published", passingMark: 75,
  createdAt: new Date(assessmentType === "quiz" ? "2026-01-10Z" : "2026-02-12Z"), questions: [], ...props });
const quiz = assessment(30, science, "quiz", { questions: [oid(50)], passingMark: 95 });
const exam = assessment(31, science, "exam");
const activity = assessment(32, computing, "activity");
const old = assessment(33, archived, "quiz", { status: "archived" });
const otherQuiz = assessment(34, foreign, "quiz");
const draft = assessment(35, science, "quiz", { title: "Draft assignment", status: "draft" });
const question = { _id: oid(50), assessment: quiz._id, teacher: teacher._id, text: "Which part protects the circuit?", type: "multiple_choice", topic: "Electricity" };
const answer = { question: question._id, questionText: question.text, questionType: question.type,
  answer: "A saved student answer", pointsPossible: 10, score: 9, isCorrect: true, aiStatus: "not_applicable" };
const attempt = (n, student, item, earned, possible, props = {}) => ({ _id: oid(n), student: student._id, assessment: item._id,
  status: "graded", score: earned, finalScore: earned, totalPossiblePoints: possible, attemptNumber: 1, submittedAt: item.createdAt, ...props });
const submissions = [
  attempt(70, amy, quiz, 9, 10, { passingMark: 90, answers: [answer] }),
  attempt(71, amy, quiz, null, 10, { status: "submitted", attemptNumber: 2, aiGradingStatus: "processing",
    answers: [{ ...answer, score: null, isCorrect: undefined, aiStatus: "processing" }] }),
  attempt(72, ben, quiz, 0, 10, { answers: [{ ...answer, answer: "", score: 0, isCorrect: false }] }),
  attempt(73, amy, exam, 10, 20, { teacherOverrideScore: 15 }),
  attempt(74, ben, exam, null, 20, { status: "submitted", pendingQuestionCount: 1, gradedQuestionCount: 1 }),
  attempt(75, amy, activity, 15, 30), attempt(76, dev, activity, 30, 30),
  attempt(77, former, quiz, 10, 10), attempt(78, former, quiz, 10, 10, { attemptNumber: 2 }),
  attempt(79, amy, draft, 10, 10), attempt(80, dev, old, 8, 10), attempt(81, former, otherQuiz, 10, 10),
];

test("weighted totals, completion, pass rates, trends and historical participation use the right cohorts", () => {
  const { data } = analyticsData({ subjects: [science, computing], assessments: [quiz, exam, activity, draft], students, submissions, questions: [question], filters: {} });
  const { summary } = data;
  assert.deepEqual([summary.students, summary.assessments, summary.percentage, summary.meanPercentage], [4, 3, 69, 63]);
  assert.deepEqual(summary.passing, { count: 3, total: 5, percentage: 60 });
  assert.deepEqual(summary.failingRate, { count: 2, total: 5, percentage: 40 });
  assert.deepEqual(summary.completion, { count: 6, total: 8, percentage: 75 });
  assert.deepEqual(summary.atRisk, { count: 2, total: 3, percentage: 66.67 });
  assert.deepEqual(summary.historical, { students: 1, opportunities: 1, attempts: 2 });
  assert.deepEqual(data.trend.map((row) => [row.label, row.percentage, row.graded]), [["2026-01", 45, 2], ["2026-02", 75, 3]]);
  assert.deepEqual(data.distribution.map((band) => band.count), [1, 0, 1, 0, 1]);
  assert.deepEqual(data.students.map((row) => [row.name, row.percentage]), [["Amy", 65], ["Ben", 0], ["Cy", null], ["Dev", 100]]);
  assert.equal(data.assessments[0].graded, 2);
  assert.equal(data.assessments[0].completion.total, 3);
  assert.deepEqual([data.assessments[0].highest, data.assessments[0].lowest], [90, 0]);
  const report = gradebookData({ ...science, students: [amy, ben, cy] }, [quiz, exam], submissions);
  assert.equal(data.subjects[0].percentage, report.summary.average);
  assert.equal(data.subjects[1].percentage, 75);
});

test("question outcome partitions distinguish unanswered, pending, scored and historical unclassified responses", () => {
  const questions = [question,
    { ...question, _id: oid(51), text: "Statement", type: "true_false", topic: undefined },
    { ...question, _id: oid(52), text: "Essay prompt", type: "essay", topic: undefined },
    { ...question, _id: oid(53), text: "Program prompt", type: "coding", topic: undefined }];
  const item = { ...quiz, questions: questions.map((q) => q._id) };
  const at = (index, props = {}) => ({ ...answer, question: questions[index]._id, questionText: questions[index].text,
    questionType: questions[index].type, ...props });
  const testAttempts = [
    { assessment: quiz._id, answers: [at(0), at(0), at(1, { answer: "False" }), at(2, { aiStatus: "processing", score: null }), at(3, { answer: "", codeSubmission: "return 3", score: 3, aiStatus: "teacher_reviewed" })] },
    { assessment: quiz._id, answers: [at(0, { score: 0, isCorrect: false }), at(1, { answer: "", score: 0, isCorrect: false }), at(2, { score: 3, isCorrect: false, aiStatus: "graded" })] },
    { assessment: quiz._id, answers: [at(0, { score: null, isCorrect: undefined }), at(1, { questionText: "Older wording", score: 0, answer: " " }),
      { question: oid(60), score: 0 }] },
  ];
  const rows = questionMetrics(item, testAttempts, questions);
  const mc = rows.find((row) => row.text === question.text);
  assert.deepEqual([mc.samples, mc.answered, mc.correct, mc.incorrect, mc.unclassified, mc.classified, mc.correctPercentage, mc.incorrectPercentage], [3, 3, 1, 1, 1, 2, 50, 50]);
  const tf = rows.find((row) => row.text === "Statement");
  assert.deepEqual([tf.unanswered, tf.correctPercentage], [1, 100]);
  const essay = rows.find((row) => row.type === "essay");
  assert.deepEqual([essay.pending, essay.scored, essay.fullyGraded, essay.incorrect, essay.incorrectPercentage], [1, 1, 1, 0, null]);
  const coding = rows.find((row) => row.type === "coding");
  assert.deepEqual([coding.scored, coding.correct, coding.correctPercentage], [1, 0, null]);
  assert.equal(rows.find((row) => row.text === "Older wording").topic.label, "Unclassified");
  assert.equal(rows.find((row) => row.text === "Question text unavailable").unclassified, 1);
  assert.equal(questionMetrics(item, testAttempts, questions, "topic:electricity").length, 1);
});

test("empty results use null rates, and selected student histories retain grades and pending retakes", () => {
  const empty = analyticsData({ subjects: [], assessments: [], students: [], submissions: [], questions: [], filters: {} }).data;
  assert.deepEqual([empty.summary.percentage, empty.summary.passing.percentage, empty.summary.completion.percentage, empty.summary.atRisk.percentage], [null, null, null, null]);
  assert.ok(empty.distribution.every((row) => row.total === 0 && row.percentage === null));
  const { data } = analyticsData({ subjects: [science], assessments: [quiz], students, submissions, questions: [question], filters: { student: amy._id } });
  assert.equal(data.history.length, 2);
  assert.equal(data.history.find((row) => row.attemptNumber === 1).included, true);
  assert.equal(data.history.find((row) => row.attemptNumber === 2).included, false);
  assert.equal(data.students[0].percentage, 90);
});

function matches(item, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (value?.$in) return value.$in.includes(item[key]);
    if (value?.$ne) return value.$ne !== item[key];
    if (value?.$exists !== undefined) return Object.hasOwn(item, key) === value.$exists;
    if (value?.$gte || value?.$lt) return (!value.$gte || item[key] >= value.$gte) && (!value.$lt || item[key] < value.$lt);
    return item[key] === value;
  });
}

function query(data) {
  let rows = data;
  const result = { then(resolve, reject) { return Promise.resolve(rows).then(resolve, reject); }, limit(max) { rows = rows.slice(0, max); return this; } };
  for (const method of ["select", "sort", "maxTimeMS", "lean", "populate"]) result[method] = () => result;
  return result;
}

test("mounted analytics endpoint is teacher-only and intersects owner, subject, assessment, type, student, date, and topic scopes", async (t) => {
  const accounts = [teacher, outsider, ...students];
  const allSubjects = [science, computing, archived, foreign];
  const allAssessments = [quiz, exam, activity, old, otherQuiz, draft];
  t.mock.method(RevokedToken, "exists", async () => false);
  t.mock.method(User, "findById", (key) => query(accounts.find((account) => account._id === key)));
  t.mock.method(Subject, "find", (filter) => query(allSubjects.filter((item) => matches(item, filter))));
  t.mock.method(Subject, "findOne", (filter) => query(allSubjects.find((item) => matches(item, filter))));
  t.mock.method(User, "find", (filter) => query(students.filter((item) => matches(item, filter))));
  t.mock.method(Assessment, "find", (filter) => query(allAssessments.filter((item) => matches(item, filter))));
  t.mock.method(Assessment, "findOne", (filter) => query(allAssessments.find((item) => matches(item, filter))));
  t.mock.method(Question, "find", (filter) => query([question].filter((item) => matches(item, filter))));
  const read = t.mock.method(Submission, "find", (filter) => query(submissions.filter((item) => matches(item, filter)).map((item) => {
    if (filter.status !== "graded") return item;
    const student = students.find((account) => account._id === item.student);
    return { ...item, student: { ...student, toObject: () => student } };
  })));
  const app = express();
  app.use("/api/assessments", require("../routes/assessmentRoutes"));
  app.use(require("../middleware/errorHandler"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  async function get(params = "", actor = teacher, status = 200, view = "?view=detail") {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/assessments/analytics${view}${params}`, {
      headers: actor ? { Authorization: `Bearer ${signSession(actor)}` } : {},
    });
    assert.equal(response.status, status);
    return response.json();
  }
  await get("", null, 401);
  await get("", amy, 403);
  await get(`&subject=${science._id}`, outsider, 404);
  await get(`&assessment=${otherQuiz._id}`, teacher, 404);
  await get(`&assessment=${draft._id}`, teacher, 404);
  await get(`&subject=${science._id}&student=${former._id}`, teacher, 404);
  await get("&dateFrom=2026-02-31", teacher, 400);
  await get("&topic=invalid", teacher, 400);
  assert.equal(read.mock.callCount(), 0);
  const overview = await get();
  assert.equal(overview.summary.percentage, 69);
  assert.deepEqual(overview.assessments.map((row) => row._id), [quiz._id, exam._id, activity._id]);
  assert.deepEqual(read.mock.calls[0].arguments[0].assessment.$in, [quiz._id, exam._id, activity._id]);
  assert.equal((await get(`&subject=${archived._id}`)).summary.percentage, 80);
  const detail = await get(`&subject=${science._id}&assessment=${quiz._id}&assessmentType=quiz&student=${amy._id}&dateFrom=2026-01-01&dateTo=2026-01-31&topic=topic%3Aelectricity`);
  assert.deepEqual([detail.summary.students, detail.summary.assessments, detail.summary.percentage], [1, 1, 90]);
  assert.equal(detail.questions[0].pending, 1);
  assert.equal(detail.questions[0].classified, 0);
  assert.equal(detail.history.length, 2);
  assert.ok(!JSON.stringify(detail).includes("saved student answer"));
  assert.deepEqual((await get("&assessmentType=exam&dateFrom=2026-02-01")).assessments.map((item) => item._id), [exam._id]);
  assert.equal((await get("&dateFrom=2027-01-01")).summary.percentage, null);
  const legacy = await get("", teacher, 200, "");
  assert.deepEqual(Object.keys(legacy), ["assessmentAverage", "classAverage", "highestScore", "lowestScore", "passingRate",
    "topStudents", "atRiskStudents", "averageStudents", "excellentStudents"]);
});
