const Submission = require("../models/Submission");
const Report = require("../models/Report");
const Assessment = require("../models/Assessment");
const User = require("../models/User");
const Subject = require("../models/Subject");
const { buildPdfReport, buildExcelReport } = require("../services/reportService");
const { gradeWorkbookData, buildGradePdf, buildGradeExcel } = require("../services/gradeReportExport");
const { assessmentReportData } = require("../services/assessmentReportData");
const { id, assessmentFields, assessmentIsAssigned, gradeFields, gradebookData, submittedStatuses } = require("../services/gradeReportData");
const { gradeFilters, matchesGrade, gradePage, reportTimeZone, subjectReportFilters, subjectReportView } = require("../utils/gradeReportFilters");
const { objectId } = require("../utils/queryOptions");
const { httpError } = require("../utils/subjectReference");
const { getReportSubmission } = require("./submissionController");
const path = require("node:path");
const { reportFilePath, removeStoredFile } = require("../utils/storedFiles");

async function sendReport(res, report) {
  const filePath = reportFilePath(report.filePath);
  if (!filePath || report.invalidatedAt) {
    throw httpError("Report not found.", 404, "REPORT_NOT_FOUND");
  }
  if (report.rosterStudentIds?.length && await User.exists({
    _id: { $in: report.rosterStudentIds }, role: "deleted",
  })) {
    await Report.updateOne({ _id: report._id }, { $set: { invalidatedAt: new Date() } });
    await removeStoredFile(filePath).catch(() => {
      console.warn("[Report download] Stored file cleanup incomplete", { reportId: String(report._id) });
    });
    throw httpError("Account details changed while this report was being prepared. Generate a new report.", 409, "REPORT_REGENERATION_REQUIRED");
  }
  res.set("Cache-Control", "private, no-store");
  res.download(filePath, path.basename(report.fileName));
}

async function downloadReport(req, res) {
  const reportId = objectId(req.params.id, "report");
  const report = await Report.findOne({ _id: reportId, teacher: req.user._id, invalidatedAt: { $exists: false } });
  if (!report) throw httpError("Report not found.", 404, "REPORT_NOT_FOUND");
  await sendReport(res, report);
}

async function dataForAssessment(req) {
  const assessmentId = objectId(req.query.assessmentId, "assessment");
  const timeZone = reportTimeZone(req.query.timeZone || undefined);
  const assessment = await Assessment.findOne({ _id: assessmentId, teacher: req.user._id })
    .select(assessmentFields)
    .populate({ path: "subjectRef", match: { teacher: req.user._id }, select: "name students",
      populate: { path: "students", select: "name firstName lastName studentNumber deletedAt" } })
    .lean();
  if (!assessment?.subjectRef) throw httpError("Assessment not found.", 404, "ASSESSMENT_NOT_FOUND");
  const submissions = await Submission.find({ assessment: assessment._id })
    .select(gradeFields)
    .sort({ submittedAt: -1, createdAt: -1 }).lean();
  return {
    data: assessmentReportData(assessment, submissions, timeZone),
    rosterStudentIds: (assessment.subjectRef?.students || []).filter((student) => student && !student.deletedAt).map((student) => student._id),
  };
}

async function createReport(req, res, type, buildFile) {
  const { data, rosterStudentIds } = await dataForAssessment(req);
  const reportFile = await buildFile(data);
  await saveAndSendReport(req, res, type, { rosterStudentIds }, reportFile);
}

async function saveAndSendReport(req, res, type, scope, reportFile) {
  let report;
  try {
    report = await Report.create({ teacher: req.user._id, type, ...scope, ...reportFile });
  } catch (error) {
    await removeStoredFile(reportFile.filePath).catch(() => {});
    throw error;
  }
  await sendReport(res, report);
}

async function pdfReport(req, res) {
  return createReport(req, res, "pdf", buildPdfReport);
}
async function excelReport(req, res) {
  return createReport(req, res, "excel", buildExcelReport);
}

const rosterPopulation = { path: "students", match: { role: "student", deletedAt: { $exists: false } },
  select: "name firstName lastName email studentNumber" };

async function readGrades(subjects, assessments) {
  const students = [...new Set(subjects.flatMap((subject) => subject.students.map(id)))];
  if (!assessments.length || !students.length) return [];
  return Submission.find({ assessment: { $in: assessments.map((assessment) => assessment._id) },
    student: { $in: students }, status: { $in: submittedStatuses } }).select(gradeFields).lean();
}

async function assignedReportAssessments(assessments) {
  const archivedIds = assessments.filter((assessment) => assessment.status === "archived" && !assessmentIsAssigned(assessment))
    .map((assessment) => assessment._id);
  if (!archivedIds.length) return assessments.filter((assessment) => assessmentIsAssigned(assessment));
  const submittedIds = await Submission.distinct("assessment", { assessment: { $in: archivedIds }, status: { $in: submittedStatuses } });
  const formerlyAssigned = new Set(submittedIds.map(id));
  return assessments.flatMap((assessment) => {
    if (assessmentIsAssigned(assessment)) return [assessment];
    return formerlyAssigned.has(id(assessment)) ? [{ ...assessment, isPublished: true }] : [];
  });
}

async function subjectGradeData(req) {
  const subjectId = objectId(req.params.subjectId, "subject");
  const studentId = req.params.studentId === undefined ? null : objectId(req.params.studentId, "student");
  const isReport = req.query.view === "report";
  const reportFilters = isReport && !studentId ? subjectReportFilters(req.query) : null;
  const subject = await Subject.findOne({ _id: subjectId, teacher: req.user._id })
    .select("name students").populate(rosterPopulation).lean();
  if (!subject) throw httpError("Subject not found.", 404, "SUBJECT_NOT_FOUND");
  if (studentId) {
    subject.students = subject.students.filter((student) => id(student) === studentId);
    if (!subject.students.length) throw httpError("Student is not enrolled in this subject.", 404, "STUDENT_NOT_ENROLLED");
  }
  const subjectAssessments = await Assessment.find({ teacher: req.user._id, subjectRef: subject._id })
    .select(assessmentFields).sort({ createdAt: 1, _id: 1 }).lean();
  const assessments = isReport ? await assignedReportAssessments(subjectAssessments) : subjectAssessments;
  const submissions = await readGrades([subject], assessments);
  const book = gradebookData(subject, assessments, submissions, Boolean(studentId));
  return { ...(reportFilters ? subjectReportView(book, reportFilters) : book), teacher: req.user.name, studentId };
}

async function gradebook(req, res) {
  res.set("Cache-Control", "private, no-store");
  res.json(await subjectGradeData(req));
}

async function centralGradeData(req) {
  const filters = gradeFilters(req.query, { allowStudent: true });
  const subjects = await Subject.find({ teacher: req.user._id }).select("name students")
    .populate(rosterPopulation).sort({ name: 1, _id: 1 }).lean();
  const selectedSubjects = filters.subject ? subjects.filter((subject) => id(subject) === filters.subject) : subjects;
  if (filters.subject && !selectedSubjects.length) throw httpError("Subject not found.", 404, "SUBJECT_NOT_FOUND");
  const assessmentOptions = await Assessment.find({ teacher: req.user._id,
    subjectRef: { $in: selectedSubjects.map((subject) => subject._id) }, status: { $ne: "draft" } })
    .select(assessmentFields).sort({ title: 1, _id: 1 }).lean();
  if (filters.assessment && !assessmentOptions.some((assessment) => id(assessment) === filters.assessment)) {
    throw httpError("Assessment not found.", 404, "ASSESSMENT_NOT_FOUND");
  }
  const studentOptions = [...new Map(selectedSubjects.flatMap((subject) => subject.students).map((student) => [id(student), student])).values()];
  if (filters.student && !studentOptions.some((student) => id(student) === filters.student)) {
    throw httpError("Student is not enrolled in the selected subjects.", 404, "STUDENT_NOT_ENROLLED");
  }
  const scopedSubjects = filters.student ? selectedSubjects.map((subject) => ({ ...subject,
    students: subject.students.filter((student) => id(student) === filters.student) })) : selectedSubjects;
  const assessments = assessmentOptions.filter((assessment) => (!filters.assessment || id(assessment) === filters.assessment)
    && (!filters.assessmentType || assessment.assessmentType === filters.assessmentType));
  const submissions = await readGrades(scopedSubjects, assessments);
  const match = matchesGrade(filters);
  const rows = [];
  for (const subject of scopedSubjects) {
    const book = gradebookData(subject, assessments.filter((assessment) => id(assessment.subjectRef) === id(subject)), submissions);
    for (const row of book.rows) {
      for (const assessment of row.results) {
        if (assessment.status === "not_assigned" || !match(assessment.status, assessment.latest?.submittedAt)) continue;
        rows.push({ _id: `${id(row.student)}:${assessment._id}`, student: row.student, subject: book.subject, assessment });
      }
    }
  }
  return { rows, teacher: req.user.name, timeZone: filters.timeZone,
    options: { subjects: subjects.map(({ _id, name }) => ({ _id, name })),
      assessments: assessmentOptions.map(({ _id, title, subjectRef }) => ({ _id, title, subjectRef })),
      students: studentOptions.map(({ _id, name, studentNumber }) => ({ _id, name, studentNumber })) } };
}

async function grades(req, res) {
  const { rows, options } = await centralGradeData(req);
  res.set("Cache-Control", "private, no-store");
  res.json({ ...gradePage(rows, req.query), options });
}

async function gradeSubmission(req, res) {
  const submissionId = objectId(req.params.id, "submission");
  const submission = await Submission.findOne({ _id: submissionId, status: { $in: submittedStatuses } })
    .select("assessment student").lean();
  const assessment = submission && await Assessment.findOne({ _id: submission.assessment, teacher: req.user._id }).select("subjectRef").lean();
  if (!assessment || !await Subject.exists({ _id: assessment.subjectRef, teacher: req.user._id, students: submission.student })) {
    throw httpError("Submission not found for an enrolled student.", 404, "REPORT_SUBMISSION_NOT_FOUND");
  }
  res.set("Cache-Control", "private, no-store");
  return getReportSubmission(req, res);
}

async function gradeExport(req, res) {
  const { format, subjectId, studentId } = req.params;
  if (!["pdf", "excel"].includes(format)) throw httpError("Select PDF or Excel.");
  const { section } = req.query;
  if (section !== undefined && (!subjectId || section !== "assessments")) throw httpError("Invalid report export section.");
  const timeZone = reportTimeZone(req.query.timeZone || undefined);
  const data = subjectId ? await subjectGradeData(req) : await centralGradeData(req);
  const workbook = gradeWorkbookData(data, { timeZone, individual: Boolean(studentId), section });
  const file = await (format === "pdf" ? buildGradePdf : buildGradeExcel)(workbook);
  const rosterStudentIds = [...new Set(data.rows.map((row) => id(row.student)))];
  await saveAndSendReport(req, res, format, { subject: subjectId, student: studentId, rosterStudentIds }, file);
}

module.exports = { pdfReport, excelReport, downloadReport, gradebook, grades, gradeSubmission, gradeExport };
