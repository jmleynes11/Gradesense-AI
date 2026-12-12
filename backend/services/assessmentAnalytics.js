const Assessment = require("../models/Assessment");
const Subject = require("../models/Subject");
const Submission = require("../models/Submission");
const Question = require("../models/Question");
const User = require("../models/User");
const { id, gradeStudentName, assessmentFields, gradeFields, submittedStatuses,
  assessmentGrade, assessmentIsAssigned, subjectTotals } = require("./gradeReportData");
const { isAnswerGraded } = require("./submissionService");
const { gradeFilters } = require("../utils/gradeReportFilters");
const { httpError } = require("../utils/subjectReference");

const limits = { subjects: 150, assessments: 400, students: 1500, attempts: 8000, questions: 12000, answers: 120000, opportunities: 25000 };
const objectiveTypes = new Set(["multiple_choice", "true_false", "identification"]);
const unclassified = "unclassified";
const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const percent = (count, total) => total ? round(100 * count / total) : null;
const rate = (count, total) => ({ count, total, percentage: percent(count, total) });
const unique = (values) => [...new Set(values.filter(Boolean))];
const assessmentProjection = `${assessmentFields} questions passingMark createdAt`;
const submissionProjection = `${gradeFields} passingMark answers.question answers.questionText answers.questionType`;

function scopeTooBroad() {
  return httpError("Too many records for one analytics view. Select a subject, assessment, student, or a shorter assessment date range.", 422, "ANALYTICS_SCOPE_TOO_BROAD");
}

async function bounded(query, max) {
  const rows = await query.limit(max + 1).maxTimeMS(15000).lean();
  if (rows.length > max) throw scopeTooBroad();
  return rows;
}

function filtersFor(query) {
  const { subject, assessment, student, assessmentType, dateFrom, dateTo } = gradeFilters(query, { allowStudent: true });
  const topic = query.topic ?? "";
  if (typeof topic !== "string" || topic.length > 166 || (topic && topic !== unclassified && !/^topic:.+$/u.test(topic))) {
    throw httpError("Select a valid topic.", 400, "INVALID_ANALYTICS_TOPIC");
  }
  return { subject, assessment, student, assessmentType, dateFrom, dateTo, topic };
}

function assessmentDates({ dateFrom, dateTo }) {
  const dates = {};
  if (dateFrom) dates.$gte = new Date(`${dateFrom}T00:00:00Z`);
  if (dateTo) {
    const end = new Date(`${dateTo}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    dates.$lt = end;
  }
  return Object.keys(dates).length ? { createdAt: dates } : {};
}

function topicFor(question) {
  const label = typeof question?.topic === "string" ? question.topic.trim().normalize("NFC") : "";
  return label && label.length <= 160 ? { key: `topic:${label.toLowerCase()}`, label } : { key: unclassified, label: "Unclassified" };
}

function answerQuestion(answer, attempt, byQuestion) {
  const question = byQuestion.get(id(answer.question));
  const savedText = typeof answer.questionText === "string" ? answer.questionText.trim() : "";
  const matches = question && id(question.assessment) === id(attempt.assessment) && savedText === question.text?.trim()
    && (!answer.questionType || answer.questionType === question.type);
  const belongs = question && id(question.assessment) === id(attempt.assessment);
  const text = savedText || (belongs ? question.text : null) || "Question text unavailable";
  const type = answer.questionType || (matches ? question.type : null) || "unknown";
  const topic = topicFor(matches ? question : null);
  return { _id: id(answer.question), text, type, topic };
}

function distribution(values) {
  const bands = [{ label: "0–24.99%", upper: 25 }, { label: "25–49.99%", upper: 50 },
    { label: "50–74.99%", upper: 75 }, { label: "75–89.99%", upper: 90 }, { label: "90–100%", upper: Infinity }];
  const counts = bands.map(() => 0);
  for (const value of values) counts[bands.findIndex((band) => value < band.upper)] += 1;
  return bands.map(({ label }, index) => ({ label, ...rate(counts[index], values.length) }));
}

function averageOf(values) {
  return values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

function passed(grade, raw, assessment) {
  const mark = raw?.passingMark ?? assessment.passingMark ?? 75;
  const threshold = Number.isFinite(mark) ? mark : 75;
  return grade.earned / grade.possible * 100 >= threshold;
}

function metrics(pairs) {
  const totals = subjectTotals(pairs.map(({ result }) => result));
  const grades = pairs.filter(({ result }) => result.contribution);
  const values = grades.map(({ result }) => result.contribution.percentage);
  const passes = grades.filter(({ result, raw, assessment }) => passed(result.contribution, raw, assessment)).length;
  return { ...totals, meanPercentage: averageOf(values), passing: rate(passes, grades.length),
    completion: rate(pairs.filter(({ result }) => result.latest).length, pairs.length), failing: grades.length - passes,
    highest: values.length ? Math.max(...values) : null, lowest: values.length ? Math.min(...values) : null };
}

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const group = key(item);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(item);
  }
  return groups;
}

function analyticsData({ subjects, assessments, students, submissions, questions, filters }) {
  const studentById = new Map(students.map((student) => [id(student), student]));
  const subjectById = new Map(subjects.map((subject) => [id(subject), subject]));
  const submissionsByAssessment = groupBy(submissions, (submission) => id(submission.assessment));
  const questionById = new Map(questions.map((question) => [id(question), question]));
  const pairs = [];
  const topicOptions = new Map();
  const visibleAssessments = [];
  const history = [];
  const historicalStudents = new Set();
  let historicalAttempts = 0, historicalPairs = 0;

  for (const source of assessments) {
    const assessmentId = id(source);
    const subject = subjectById.get(id(source.subjectRef));
    const attempts = submissionsByAssessment.get(assessmentId) || [];
    if (!subject || !assessmentIsAssigned(source, attempts.length > 0)) continue;
    // Retain evidence that a legacy archived assessment was assigned for students who never submitted it.
    const assessment = assessmentIsAssigned(source) ? source : { ...source, isPublished: true };
    const roster = unique(subject.students.map(id)).filter((student) => studentById.has(student) && (!filters.student || student === filters.student));
    const rosterSet = new Set(roster);
    const topics = new Map();
    for (const questionId of assessment.questions || []) {
      const topic = topicFor(questionById.get(id(questionId)));
      topics.set(topic.key, topic);
    }
    for (const attempt of attempts) {
      if (!rosterSet.has(id(attempt.student))) continue;
      for (const answer of attempt.answers || []) {
        const { topic } = answerQuestion(answer, attempt, questionById);
        topics.set(topic.key, topic);
      }
    }
    for (const [key, topic] of topics) topicOptions.set(key, topic);
    if (filters.topic && !topics.has(filters.topic)) continue;
    visibleAssessments.push(assessment);
    const byStudent = groupBy(attempts, (attempt) => id(attempt.student));
    if (!filters.student) for (const [student, records] of byStudent) {
      if (rosterSet.has(student)) continue;
      historicalStudents.add(student);
      historicalAttempts += records.length;
      historicalPairs += 1;
    }
    for (const student of roster) {
      const records = byStudent.get(student) || [];
      const result = assessmentGrade(assessment, records, Boolean(filters.student));
      const raw = result.contribution && records.find((record) => id(record) === result.contribution._id);
      pairs.push({ student, subject, assessment, result, raw });
      for (const attempt of result.history || []) history.push({ ...attempt, title: assessment.title, subject: subject.name,
        assessment: assessmentId, included: attempt._id === result.contribution?._id,
        passed: attempt.status === "graded" ? passed(attempt, records.find((record) => id(record) === attempt._id), assessment) : null });
    }
  }

  const byAssessment = groupBy(pairs, ({ assessment }) => id(assessment));
  const byStudent = groupBy(pairs, ({ student }) => student);
  const bySubject = groupBy(pairs, ({ subject }) => id(subject));
  const assessmentsBySubject = groupBy(visibleAssessments, (assessment) => id(assessment.subjectRef));
  const compact = Boolean(filters.assessment || filters.assessmentType || filters.dateFrom || filters.dateTo || filters.topic);
  const visibleSubjects = subjects.filter((subject) => !compact || assessmentsBySubject.has(id(subject)));
  const visibleStudentIds = unique(visibleSubjects.flatMap((subject) => subject.students.map(id)))
    .filter((student) => studentById.has(student) && (!filters.student || student === filters.student));
  const studentRows = visibleStudentIds.map((student) => ({ _id: student, name: gradeStudentName(studentById.get(student)),
    ...metrics(byStudent.get(student) || []) })).sort((a, b) => a.name.localeCompare(b.name));
  const gradedStudents = studentRows.filter((student) => student.percentage !== null);
  const assessmentRows = visibleAssessments.map((assessment) => {
    const rows = byAssessment.get(id(assessment)) || [];
    return { _id: id(assessment), title: assessment.title, assessmentType: assessment.assessmentType,
      subject: subjectById.get(id(assessment.subjectRef)).name, enrolled: rows.length,
      ...metrics(rows), distribution: distribution(rows.flatMap(({ result }) => result.contribution ? [result.contribution.percentage] : [])) };
  });
  const subjectRows = visibleSubjects.map((subject) => ({ _id: id(subject), name: subject.name, archived: Boolean(subject.archived),
    enrolled: unique(subject.students.map(id)).filter((student) => studentById.has(student) && (!filters.student || student === filters.student)).length,
    assessments: assessmentsBySubject.get(id(subject))?.length || 0, ...metrics(bySubject.get(id(subject)) || []) }));
  const trend = [...groupBy(pairs.filter(({ result }) => result.contribution?.submittedAt),
    ({ result }) => result.contribution.submittedAt.toISOString().slice(0, 7))].sort(([left], [right]) => left.localeCompare(right))
    .map(([label, results]) => {
      const { percentage, earned, possible, graded } = subjectTotals(results.map(({ result }) => result));
      return { label, percentage, earned, possible, graded };
    });
  const summary = { students: studentRows.length, assessments: assessmentRows.length, ...metrics(pairs),
    atRisk: rate(gradedStudents.filter((student) => student.percentage < 75).length, gradedStudents.length),
    historical: { students: historicalStudents.size, opportunities: historicalPairs, attempts: historicalAttempts } };
  summary.failingRate = rate(summary.failing, summary.graded);
  return { pairs, visibleAssessments, data: { summary, students: studentRows, assessments: assessmentRows, subjects: subjectRows, trend,
    distribution: distribution(gradedStudents.map((student) => student.percentage)),
    history: history.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0)),
    topics: [...topicOptions.values()].sort((a, b) => a.label.localeCompare(b.label)) } };
}

function questionMetrics(assessment, attempts, questions, topicFilter) {
  const byQuestion = new Map(questions.map((question) => [id(question), question]));
  const groups = new Map();
  function getRow(question) {
    const key = JSON.stringify([question._id, question.text, question.type, question.topic.key]);
    if (!groups.has(key)) groups.set(key, { ...question, _id: String(groups.size), samples: 0, answered: 0, correct: 0,
      incorrect: 0, unanswered: 0, pending: 0, unclassified: 0, scored: 0 });
    return groups.get(key);
  }
  for (const questionId of assessment.questions || []) {
    const question = byQuestion.get(id(questionId));
    if (question) getRow({ _id: id(question), text: question.text, type: question.type, topic: topicFor(question) });
  }
  for (const attempt of attempts) {
    const seen = new Set();
    for (const answer of attempt.answers || []) {
      const details = answerQuestion(answer, attempt, byQuestion);
      const answerId = details._id || JSON.stringify([details.text, details.type]);
      if (seen.has(answerId)) continue;
      seen.add(answerId);
      const row = getRow(details);
      row.samples += 1;
      const response = details.type === "coding" ? answer.codeSubmission || answer.answer : answer.answer;
      if (typeof response !== "string" && response != null) { row.unclassified += 1; continue; }
      if (response === undefined && !answer.questionType && !answer.questionText) { row.unclassified += 1; continue; }
      if (!response?.trim()) { row.unanswered += 1; continue; }
      row.answered += 1;
      if (["processing", "pending_review", "failed"].includes(answer.aiStatus)) { row.pending += 1; continue; }
      if (!isAnswerGraded(answer)) { row.unclassified += 1; continue; }
      if (objectiveTypes.has(details.type) && typeof answer.isCorrect === "boolean") row[answer.isCorrect ? "correct" : "incorrect"] += 1;
      else if (["essay", "coding"].includes(details.type)) row.scored += 1;
      else row.unclassified += 1;
    }
  }
  return [...groups.values()].filter((row) => !topicFilter || row.topic.key === topicFilter).map((row) => {
    const classified = row.correct + row.incorrect;
    return { ...row, classified, fullyGraded: classified + row.scored,
      correctPercentage: percent(row.correct, classified), incorrectPercentage: percent(row.incorrect, classified) };
  }).sort((a, b) => (b.incorrectPercentage ?? -1) - (a.incorrectPercentage ?? -1) || b.incorrect - a.incorrect || a.text.localeCompare(b.text));
}

async function detailedAnalytics(teacher, query) {
  const filters = filtersFor(query);
  let selectedSubject = filters.subject;
  if (filters.assessment) {
    const assessment = await Assessment.findOne({ _id: filters.assessment, teacher, status: { $ne: "draft" } })
      .select("subjectRef").maxTimeMS(15000).lean();
    if (!assessment?.subjectRef || (selectedSubject && selectedSubject !== id(assessment.subjectRef))) throw httpError("Assessment not found.", 404);
    selectedSubject = id(assessment.subjectRef);
  }
  let subjectOptions, subjects;
  if (selectedSubject) {
    const subject = await Subject.findOne({ teacher, _id: selectedSubject }).select("name archived students").maxTimeMS(15000).lean();
    if (!subject) throw httpError("Subject not found.", 404);
    subjects = [subject];
    subjectOptions = await Subject.find({ teacher }).select("name archived").sort({ name: 1, _id: 1 }).limit(limits.subjects).maxTimeMS(15000).lean();
    if (!subjectOptions.some((item) => id(item) === selectedSubject)) subjectOptions.push(subject);
  } else {
    subjectOptions = await bounded(Subject.find({ teacher }).select("name archived students").sort({ name: 1, _id: 1 }), limits.subjects);
    subjects = subjectOptions.filter((subject) => !subject.archived);
  }
  const rosterIds = unique(subjects.flatMap((subject) => subject.students.map(id)));
  if (rosterIds.length > limits.students) throw scopeTooBroad();
  const [students, assessments] = await Promise.all([
    rosterIds.length ? bounded(User.find({ _id: { $in: rosterIds }, role: "student", deletedAt: { $exists: false } }).select("name firstName lastName"), limits.students) : [],
    subjects.length ? bounded(Assessment.find({ teacher, subjectRef: { $in: subjects.map((subject) => subject._id) }, status: { $ne: "draft" },
      ...(filters.assessmentType && { assessmentType: filters.assessmentType }), ...assessmentDates(filters) }).select(assessmentProjection).sort({ createdAt: 1, _id: 1 }), limits.assessments) : [],
  ]);
  if (filters.student && !students.some((student) => id(student) === filters.student)) throw httpError("Student is not enrolled in the selected subjects.", 404);
  const selected = filters.assessment ? assessments.filter((assessment) => id(assessment) === filters.assessment) : assessments;
  const scope = filters.student ? subjects.filter((subject) => subject.students.some((student) => id(student) === filters.student)) : subjects;
  const rosterSizes = new Map(scope.map((subject) => [id(subject), filters.student ? 1 : subject.students.length]));
  const scopedAssessments = selected.filter((assessment) => rosterSizes.has(id(assessment.subjectRef)));
  const opportunities = scopedAssessments.reduce((sum, assessment) => sum + rosterSizes.get(id(assessment.subjectRef)), 0);
  if (opportunities > limits.opportunities) throw scopeTooBroad();
  const submissions = scopedAssessments.length ? await bounded(Submission.find({ assessment: { $in: scopedAssessments.map((item) => item._id) },
    status: { $in: submittedStatuses }, ...(filters.student && { student: filters.student }) }).select(submissionProjection), limits.attempts) : [];
  if (submissions.reduce((sum, submission) => sum + (submission.answers?.length || 0), 0) > limits.answers) throw scopeTooBroad();
  const questionIds = unique([...scopedAssessments.flatMap((assessment) => (assessment.questions || []).map(id)),
    ...submissions.flatMap((submission) => (submission.answers || []).map((answer) => id(answer.question)))]);
  if (questionIds.length > limits.questions) throw scopeTooBroad();
  const questions = questionIds.length ? await bounded(Question.find({ _id: { $in: questionIds }, teacher,
    assessment: { $in: scopedAssessments.map((item) => item._id) } }).select("assessment type text topic"), limits.questions) : [];
  const { pairs, data, visibleAssessments } = analyticsData({ subjects: scope, assessments: scopedAssessments, students, submissions, questions, filters });
  let items = [];
  if (filters.assessment && visibleAssessments.length) {
    const latestIds = pairs.flatMap(({ result }) => result.latest ? [result.latest._id] : []);
    const responses = latestIds.length ? await bounded(Submission.find({ _id: { $in: latestIds }, assessment: filters.assessment })
      .select("assessment student answers.question answers.questionType answers.questionText answers.answer answers.codeSubmission answers.isCorrect answers.score answers.finalScore answers.aiStatus"), limits.students) : [];
    items = questionMetrics(visibleAssessments[0], responses, questions, filters.topic);
  }
  return { ...data, questions: items, options: {
    subjects: subjectOptions.map((subject) => ({ _id: id(subject), name: subject.name, archived: Boolean(subject.archived) })),
    assessments: assessments.map((assessment) => ({ _id: id(assessment), title: assessment.title, subject: id(assessment.subjectRef) })),
    students: students.map((student) => ({ _id: id(student), name: gradeStudentName(student) })).sort((a, b) => a.name.localeCompare(b.name)),
  } };
}

module.exports = { detailedAnalytics, analyticsData, questionMetrics };
