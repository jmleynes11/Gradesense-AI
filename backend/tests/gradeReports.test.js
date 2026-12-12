const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const express = require("express");
const ExcelJS = require("exceljs");
const { PDFParse } = require("pdf-parse");
const Subject = require("../models/Subject");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const User = require("../models/User");
const Report = require("../models/Report");
const RevokedToken = require("../models/RevokedToken");
const { signSession } = require("../services/authSession");
const { gradebookData, attemptGrade } = require("../services/gradeReportData");
const { feedbackInput } = require("../services/overallAssessmentFeedback");

const oid = (value) => value.toString(16).padStart(24, "0");
const teacher = { _id: oid(1), name: "Report Teacher", role: "teacher", isActive: true };
const otherTeacher = { ...teacher, _id: oid(2) };
const admin = { ...teacher, _id: oid(3), role: "admin" };
const amy = { _id: oid(4), name: "Amy Santos", studentNumber: "0001", role: "student", isActive: true };
const ben = { ...amy, _id: oid(5), name: "Ben Cruz" };
const outsider = { ...amy, _id: oid(6), name: "Former Student" };
const subject = { _id: oid(11), name: "Physical Science", teacher: teacher._id, students: [amy, ben] };
const otherSubject = { ...subject, _id: oid(12), teacher: otherTeacher._id, students: [outsider] };
const titles = ["Energy Quiz", "Electricity Lab", "Measurement Exam", "Circuit Quiz", "Essay", "Reflection", "Unsubmitted Quiz", "Draft Quiz"];
const assessments = titles.map((title, index) => ({ _id: oid(21 + index), title, assessmentType: index === 1 ? "activity" : index === 2 ? "exam" : "quiz",
  totalPoints: [10, 20, 20, 15, 10, 10, 10, 10][index], subjectRef: subject._id,
  teacher: teacher._id, subject: subject.name, status: index === 7 ? "draft" : index === 2 ? "archived" : "published",
  publishedAt: index === 7 ? undefined : new Date("2026-06-01Z") }));
const graded = (assessment, student, earned, possible, extra = {}) => ({ assessment: assessments[assessment]._id,
  student: student._id, _id: oid(40 + assessment), status: "graded", finalScore: earned, totalPossiblePoints: possible,
  attemptNumber: 1, submittedAt: new Date("2026-06-11T17:30Z"), ...extra });
const records = [
  graded(0, amy, 8, 10), graded(1, amy, 17, 20, { teacherOverrideScore: 18 }), graded(2, amy, 15, 20), graded(3, amy, 12, 15),
  graded(0, amy, 0, 10, { _id: oid(50), attemptNumber: 2, status: "submitted", aiGradingStatus: "processing", submittedAt: new Date("2026-06-13T17:30Z") }),
  graded(4, amy, 0, 10, { status: "submitted", aiGradingStatus: "processing" }),
  graded(5, amy, 0, 10, { status: "submitted", gradedQuestionCount: 1, pendingQuestionCount: 1 }),
  graded(1, outsider, 20, 20, { _id: oid(60) }),
];

test("the gradebook weighs saved points, retains pending retakes and reports participation separately", () => {
  const book = gradebookData(subject, assessments, records, true);
  assert.deepEqual(book.assessments.map((item) => item.title), titles);
  assert.deepEqual(book.rows.map(({ _id }) => _id), [amy._id, ben._id]);
  assert.deepEqual(book.summary, { students: 2, assessments: 8, studentsWithGrades: 1, average: 81.54 });
  const [row, empty] = book.rows;
  assert.deepEqual(row.totals, { earned: 53, possible: 65, percentage: 81.54, graded: 4, pending: 3, unsubmitted: 1, status: "partially_graded" });
  assert.deepEqual(row.results[0].history.map((attempt) => [attempt.attemptNumber, attempt.status]), [[2, "pending_grading"], [1, "graded"]]);
  assert.equal(row.results[0].contribution.earned, 8);
  assert.equal(row.results[5].status, "partially_graded");
  assert.equal(row.results[6].status, "not_submitted");
  assert.equal(row.results[7].status, "not_assigned");
  assert.equal(empty.totals.percentage, null);
  const updated = gradebookData(subject, assessments, [...records, graded(0, amy, 0, 10, { _id: oid(51), attemptNumber: 3 })]);
  assert.equal(updated.rows[0].totals.percentage, 69.23);
  assert.equal(updated.rows[0].results[0].contribution.earned, 0);
});

test("legacy result points come from saved answers and incomplete grades stay pending", () => {
  const attempt = graded(0, amy, 0, 0, { answers: [{ score: 0, pointsPossible: 4 }] });
  assert.equal(attemptGrade(attempt).possible, 4);
  assert.equal(attemptGrade(attempt).percentage, 0);
  assert.equal(attemptGrade({ ...attempt, answers: [{ score: 0, aiStatus: "processing", pointsPossible: 4 }] }).percentage, null);
  assert.equal(attemptGrade({ ...attempt, answers: [] }).percentage, null);
});

test("overall feedback respects the saved answer-review setting after a later assessment edit", () => {
  const submission = { allowAnswerReview: false, teacherComments: "Protected comments", answers: [
    { question: "q1", questionText: "Protected question", answer: "Protected response", correctAnswer: "Protected key", score: 2, pointsPossible: 3 },
  ] };
  const input = feedbackInput(submission, { allowAnswerReview: true });
  assert.equal(input.answerReviewEnabled, false);
  assert.deepEqual(input.answers, [{ id: "q1", type: undefined, score: 2, pointsPossible: 3 }]);
  assert.ok(!JSON.stringify(input).includes("Protected"));
});

function query(value) {
  const result = { then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
  for (const method of ["select", "populate", "sort", "lean"]) result[method] = () => result;
  return result;
}

const matches = (item, filter) => Object.entries(filter).every(([key, value]) => {
  if (value?.$in) return value.$in.includes(item[key]);
  if (value?.$ne) return value.$ne !== item[key];
  return item[key] === value;
});

test("real report routes enforce roles, scope rows, filter history and generate matching PDF and Excel", async (t) => {
  const files = [];
  const relatedSubject = { ...subject, _id: oid(13), name: "Another subject" };
  const unrelatedAssessment = { ...assessments[0], _id: oid(30), title: "Outside Subject Quiz", subjectRef: relatedSubject._id };
  const allAssessments = [...assessments.map((assessment, index) => [2, 7].includes(index)
    ? { ...assessment, status: "archived", publishedAt: undefined } : assessment), unrelatedAssessment];
  const savedRecords = [...records, graded(0, amy, 10, 10, { _id: oid(70), assessment: unrelatedAssessment._id })];
  t.mock.method(RevokedToken, "exists", async () => null);
  t.mock.method(User, "findById", (id) => query([teacher, otherTeacher, admin, amy, ben].find((user) => id === user._id)));
  t.mock.method(User, "exists", async () => null);
  t.mock.method(Subject, "findOne", (filter) => query(structuredClone([subject, otherSubject, relatedSubject].find((item) => matches(item, filter)))));
  t.mock.method(Subject, "find", (filter) => query(structuredClone([subject, otherSubject, relatedSubject].filter((item) => matches(item, filter)))));
  t.mock.method(Assessment, "find", (filter) => query(allAssessments.filter((item) => matches(item, filter))));
  t.mock.method(Assessment, "findOne", (filter) => query(allAssessments.find((item) => matches(item, filter))));
  t.mock.method(Subject, "exists", ({ students, ...filter }) => query(matches(subject, filter) && subject.students.some((item) => item._id === students)));
  t.mock.method(Submission, "findOne", (filter) => query(records.find((item) => matches(item, filter))));
  t.mock.method(Submission, "distinct", (field, filter) => query([...new Set(savedRecords.filter((item) => matches(item, filter)).map((item) => item[field]))]));
  t.mock.method(Submission, "findById", (id) => {
    const record = records.find((item) => item._id === id);
    return query(record && { ...record, assessment: assessments.find((item) => item._id === record.assessment), student: amy,
      answers: [{ questionText: "Saved objective question", score: 8, pointsPossible: 10, correctAnswer: "Saved answer key" }] });
  });
  t.mock.method(Submission, "find", (filter) => query(savedRecords.filter((item) => matches(item, filter)).map((item) =>
    filter.student === amy._id ? { ...item, assessment: allAssessments.find((assessment) => assessment._id === item.assessment) } : item)));
  t.mock.method(Report, "create", async (fields) => { files.push(fields.filePath); return fields; });
  const app = express();
  app.use("/api/reports", require("../routes/reportRoutes"));
  app.use("/api/student", require("../routes/studentRoutes"));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ message: error.message }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await Promise.all(files.map((file) => fs.rm(file, { force: true })));
  });
  const get = (url, user) => fetch(`http://127.0.0.1:${server.address().port}/api${url}`,
    { headers: user ? { Authorization: `Bearer ${signSession(user)}` } : {} });
  const json = async (url, user) => {
    const response = await get(url, user);
    assert.equal(response.status, 200, `${url} returned ${response.status}`);
    return response.json();
  };
  const base = `/reports/subjects/${subject._id}/gradebook`;
  assert.equal((await get(base)).status, 401);
  for (const user of [amy, admin]) for (const path of [base, `${base}/export/pdf`, "/reports/grades", "/reports/grades/excel"])
    assert.equal((await get(path, user)).status, 403);
  assert.equal((await get(base, otherTeacher)).status, 404);
  assert.equal((await get(`/reports/grades?subject=${subject._id}`, otherTeacher)).status, 404);
  assert.equal((await get(`${base}/students/${outsider._id}/export/excel`, teacher)).status, 404);
  assert.equal((await get(`/reports/grades/submissions/${oid(60)}`, teacher)).status, 404);
  assert.equal((await get(`/reports/grades/submissions/${oid(40)}`, otherTeacher)).status, 404);
  const detail = await json(`/reports/grades/submissions/${oid(40)}`, teacher);
  assert.equal(detail.answers[0].correctAnswer, "Saved answer key");
  assert.equal(detail.reportGrade.percentage, 80);
  const book = await json(base, teacher);
  assert.equal(book.rows[0].totals.percentage, 81.54);
  assert.equal(book.rows[1].totals.percentage, null);
  const individual = await json(`${base}/students/${amy._id}`, teacher);
  assert.equal(individual.rows.length, 1);
  assert.equal(individual.rows[0].results[0].history.length, 2);
  const filters = `subject=${subject._id}&student=${amy._id}&assessment=${assessments[0]._id}&assessmentType=quiz&status=pending_grading&dateFrom=2026-06-14&dateTo=2026-06-14&timeZone=Asia%2FManila`;
  const central = await json(`/reports/grades?${filters}`, teacher);
  assert.equal(central.total, 1);
  assert.equal(central.items[0].assessment.contribution.earned, 8);
  assert.equal((await get("/reports/grades?dateFrom=2026-02-31", teacher)).status, 400);
  const history = await json(`/student/history?view=report&subject=${subject._id}&student=${ben._id}&limit=2`, amy);
  assert.equal(history.items.length, 2);
  assert.equal(history.total, 7);
  assert.ok(history.hasMore);
  assert.equal(history.overall.percentage, 81.54);
  assert.ok(!JSON.stringify(history).includes("Saved answer key"));
  assert.equal((await json(`/student/history?view=report&student=${amy._id}`, ben)).total, 0);

  const readExcel = async (path) => {
    const response = await get(path, teacher);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    return workbook;
  };
  const gradebook = await readExcel(`${base}/export/excel`);
  const sheet = gradebook.getWorksheet("Subject Gradebook");
  assert.equal(sheet.getCell("B1").value, titles[0]);
  assert.match(sheet.getCell("B2").value, /8\/10.*Pending Grading/);
  assert.equal(sheet.getCell("L2").value, book.rows[0].totals.percentage / 100);
  const individualExcel = await readExcel(`${base}/students/${amy._id}/export/excel`);
  assert.equal(individualExcel.getWorksheet("Attempt History").rowCount, 8);
  const centralExcel = await readExcel(`/reports/grades/excel?${filters}`);
  assert.equal(centralExcel.getWorksheet("Grade Reports").getCell("D2").value, 8);
  const reportView = "view=report";
  for (const [user, code] of [[amy, 403], [admin, 403], [otherTeacher, 404]]) {
    assert.equal((await get(`${base}?${reportView}`, user)).status, code);
    assert.equal((await get(`${base}/export/pdf?${reportView}&section=assessments`, user)).status, code);
  }
  const initialReport = await json(`${base}?${reportView}`, teacher);
  assert.deepEqual(initialReport.assessments.map((row) => row.title), titles.slice(0, -1));
  assert.deepEqual(initialReport.rows.map((row) => row.student.name), [amy.name, ben.name]);
  assert.equal(initialReport.summary.studentsWithCompletedGrading, 0);
  assert.deepEqual((await json(`${base}?${reportView}&status=not_submitted`, teacher)).rows.map((row) => row.student.name), [ben.name]);
  assert.equal((await get(`${base}?${reportView}&sort=bad`, teacher)).status, 400);
  assert.equal((await get(`${base}/export/excel?${reportView}&status=bad`, teacher)).status, 400);
  assert.equal((await get(`${base}/export/excel?${reportView}&section=bad`, teacher)).status, 400);

  savedRecords.push(...assessments.slice(0, -1).map((assessment, index) => graded(index, ben,
    assessment.totalPoints, assessment.totalPoints, { _id: oid(80 + index) })));
  const high = await json(`${base}?${reportView}&sort=high`, teacher);
  const low = await json(`${base}?${reportView}&sort=low`, teacher);
  assert.deepEqual(high.rows.map((row) => row.student.name), [ben.name, amy.name]);
  assert.deepEqual(low.rows.map((row) => row.student.name), [amy.name, ben.name]);
  const filteredQuery = `${reportView}&search=%20SANTOS%20&status=partially_graded&sort=high`;
  const filtered = await json(`${base}?${filteredQuery}`, teacher);
  assert.deepEqual(filtered.rows.map((row) => row.student.name), [amy.name]);
  assert.equal(filtered.rows[0].totals.percentage, 81.54);
  assert.deepEqual(filtered.summary, { students: 2, assessments: 7, studentsWithGrades: 2, average: 92.5, studentsWithCompletedGrading: 1 });
  const reportExcel = await readExcel(`${base}/export/excel?${filteredQuery}`);
  assert.equal(reportExcel.getWorksheet("Subject Gradebook").rowCount, 2);
  assert.equal(reportExcel.getWorksheet("Subject Gradebook").getCell("A2").value, amy.name);
  assert.equal(reportExcel.getWorksheet("Subject Gradebook").getCell("K2").value, 0.8154);
  assert.equal(reportExcel.getWorksheet("Report Information").getCell("B8").value, "92.50%");
  const sortedExcel = await readExcel(`${base}/export/excel?${reportView}&sort=high`);
  assert.equal(sortedExcel.getWorksheet("Subject Gradebook").getCell("A2").value, ben.name);
  const breakdown = await readExcel(`${base}/export/excel?${filteredQuery}&section=assessments`);
  assert.deepEqual(breakdown.worksheets.map((worksheet) => worksheet.name), ["Report Information", "Assessment Results"]);
  assert.equal(breakdown.getWorksheet("Assessment Results").rowCount, 8);
  assert.equal(breakdown.getWorksheet("Assessment Results").getCell("C2").value, 8);
  const individualReport = await readExcel(`${base}/students/${amy._id}/export/excel?${reportView}`);
  assert.equal(individualReport.getWorksheet("Subject Grades").getCell("D2").value, 0.8154);
  assert.equal(individualReport.getWorksheet("Assessment Results").rowCount, 8);
  for (const [url, text] of [[`${base}/export/pdf`, "81.54%"], [`${base}/students/${amy._id}/export/pdf`, "Attempt History"],
    [`/reports/grades/pdf?${filters}`, "80.00%"], [`${base}/export/pdf?${filteredQuery}`, "92.50%"],
    [`${base}/export/pdf?${filteredQuery}&section=assessments`, "Assessment Breakdown"],
    [`${base}/students/${amy._id}/export/pdf?${reportView}`, "Attempt History"]]) {
    const response = await get(url, teacher);
    assert.equal(response.status, 200);
    const parser = new PDFParse({ data: Buffer.from(await response.arrayBuffer()) });
    try {
      const pdf = await parser.getText();
      assert.ok(pdf.text.includes(text), pdf.text);
      assert.ok(pdf.text.includes(amy.name));
      assert.ok(pdf.text.includes(teacher.name));
      if (url.includes(reportView)) {
        assert.doesNotMatch(pdf.text, /Ben Cruz|Former Student|Draft Quiz|Outside Subject Quiz/);
        if (!url.includes("section=")) assert.match(pdf.text, /81\.54%/);
      }
    } finally { await parser.destroy(); }
  }
});
