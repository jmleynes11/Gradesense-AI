const { sortStudents } = require("../utils/studentSort");

const submittedStatuses = ["submitted", "graded"];
const assessmentTypes = ["quiz", "seatwork", "assignment", "exam", "activity", "programming"];
const gradeStatuses = {
  graded: "Graded",
  pending_grading: "Pending Grading",
  partially_graded: "Partially Graded",
  not_submitted: "Not Submitted",
  not_assigned: "Not Assigned",
};
const assessmentFields = "title subject subjectRef assessmentType status publishedAt isPublished totalPoints";
const gradeFields = "assessment student status submittedAt createdAt attemptNumber reopenRound score finalScore teacherOverrideScore totalPossiblePoints gradedPointsEarned gradedPossiblePoints gradedQuestionCount pendingQuestionCount aiGradingStatus gradedBy answers.pointsPossible answers.score answers.finalScore answers.aiStatus";
const id = (value) => String(value?._id || value || "");
const gradeStudentName = (student) => student.name || [student.firstName, student.lastName].filter(Boolean).join(" ") || "Unknown";
const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const positive = (value) => Number.isFinite(value) && value > 0;
const pointTotal = (answers) => answers.reduce((total, answer) => total + answer.pointsPossible, 0);
const timestamp = (attempt) => new Date(attempt?.submittedAt || attempt?.createdAt || 0).getTime() || 0;
const waiting = (status) => ["processing", "pending_review", "failed"].includes(status);

function attemptGrade(attempt) {
  const answers = attempt.answers || [];
  const gradedAnswers = answers.filter((answer) => Number.isFinite(answer.finalScore ?? answer.score) && !waiting(answer.aiStatus));
  const answerPoints = answers.length && answers.every((answer) => Number.isFinite(answer.pointsPossible) && answer.pointsPossible >= 0)
    ? pointTotal(answers) : null;
  const possible = positive(attempt.totalPossiblePoints) ? attempt.totalPossiblePoints : positive(answerPoints) ? answerPoints : null;
  const score = attempt.teacherOverrideScore ?? attempt.finalScore ?? attempt.score;
  const pending = attempt.status !== "graded" || attempt.pendingQuestionCount > 0
    || (waiting(attempt.aiGradingStatus) && !attempt.gradedBy) || gradedAnswers.length < answers.length;
  const valid = !pending && possible !== null && Number.isFinite(score) && score >= 0 && score <= possible;
  const partial = pending && (attempt.gradedQuestionCount > 0 || gradedAnswers.length > 0);
  return {
    _id: id(attempt), attemptNumber: attempt.attemptNumber ?? 1,
    submittedAt: timestamp(attempt) ? new Date(timestamp(attempt)) : null,
    status: valid ? "graded" : partial ? "partially_graded" : "pending_grading",
    earned: valid ? score : null,
    possible,
    percentage: valid ? round(score / possible * 100) : null,
    aiGradingStatus: attempt.aiGradingStatus,
  };
}

function newestAttempt(left, right) {
  return (right.attemptNumber ?? 1) - (left.attemptNumber ?? 1)
    || (right.reopenRound ?? 0) - (left.reopenRound ?? 0)
    || timestamp(right) - timestamp(left) || id(right).localeCompare(id(left));
}

function assessmentIsAssigned(assessment, hasSubmission = false) {
  // Archived drafts were never assigned. Existing historical attempts confirm assignment for older records.
  return assessment.status !== "draft" && (assessment.status !== "archived"
    || Boolean(assessment.publishedAt) || assessment.isPublished === true || hasSubmission);
}

function assessmentGrade(assessment, submissions = [], includeHistory = false) {
  const history = submissions.filter((item) => submittedStatuses.includes(item.status)).sort(newestAttempt).map(attemptGrade);
  const assigned = assessmentIsAssigned(assessment, history.length > 0);
  const latest = assigned ? history[0] || null : null;
  const contribution = assigned ? history.find((attempt) => attempt.status === "graded") || null : null;
  return {
    _id: id(assessment), title: assessment.title, assessmentType: assessment.assessmentType,
    status: latest?.status || (assigned ? "not_submitted" : "not_assigned"), latest, contribution,
    possible: contribution?.possible ?? latest?.possible ?? (!latest && assigned && positive(assessment.totalPoints) ? assessment.totalPoints : null),
    ...(includeHistory && { history }),
  };
}

function subjectTotals(results) {
  let earned = 0, possible = 0, graded = 0, pending = 0, unsubmitted = 0;
  for (const result of results) {
    if (result.contribution) {
      earned += result.contribution.earned;
      possible += result.contribution.possible;
      graded += 1;
    }
    if (["pending_grading", "partially_graded"].includes(result.status)) pending += 1;
    if (result.status === "not_submitted") unsubmitted += 1;
  }
  return {
    earned: graded ? Number(earned.toPrecision(15)) : null, possible: graded ? Number(possible.toPrecision(15)) : null,
    percentage: graded ? round(earned / possible * 100) : null,
    graded, pending, unsubmitted,
    status: pending || (graded && unsubmitted) ? (graded ? "partially_graded" : "pending_grading")
      : graded ? "graded" : unsubmitted ? "not_submitted" : "not_assigned",
  };
}

function gradebookData(subject, assessments, submissions, includeHistory = false) {
  const attempts = new Map();
  for (const submission of submissions) {
    const key = `${id(submission.student)}:${id(submission.assessment)}`;
    if (!attempts.has(key)) attempts.set(key, []);
    attempts.get(key).push(submission);
  }
  const roster = (subject.students || []).filter((student) => student && !student.deletedAt && student.role !== "deleted");
  const students = sortStudents([...new Map(roster.map((student) => [id(student), student])).values()]);
  const rows = students.map((student) => {
    const results = assessments.map((assessment) => assessmentGrade(assessment, attempts.get(`${id(student)}:${id(assessment)}`), includeHistory));
    return { _id: id(student), student, results, totals: subjectTotals(results) };
  });
  const totals = subjectTotals(rows.flatMap((row) => row.results));
  return {
    subject: { _id: id(subject), name: subject.name },
    assessments: assessments.map((assessment) => ({ _id: id(assessment), title: assessment.title, assessmentType: assessment.assessmentType })),
    rows,
    summary: { students: rows.length, assessments: assessments.length,
      studentsWithGrades: rows.filter((row) => row.totals.graded > 0).length, average: totals.percentage },
  };
}

module.exports = { id, gradeStudentName, assessmentFields, gradeFields, submittedStatuses, assessmentTypes, gradeStatuses,
  attemptGrade, assessmentIsAssigned, assessmentGrade, gradebookData, subjectTotals };
