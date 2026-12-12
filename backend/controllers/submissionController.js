const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const AssessmentSession = require("../models/AssessmentSession");
const Subject = require("../models/Subject");
const { submissionResult, refreshSavedTotals } = require("../services/submissionResults");
const {
  summarizeFinalSubmission,
  isAnswerGraded,
} = require("../services/submissionService");
const { notifySubmissionChanges } = require("../services/notificationEvents");
const logAction = require("../utils/audit");
const { sortStudents } = require("../utils/studentSort");
const { objectId } = require("../utils/queryOptions");
const { studentAssessmentStatus } = require("../services/studentAssessmentStatus");
const { attemptKey, assessmentRound, lifecycleStatus } = require("../services/assessmentAvailability");
const { assessmentForSession } = require("../services/assessmentEditing");
const attemptService = require("../services/assessmentAttemptService");
const { assessmentSubmissionRows } = require("../services/assessmentSubmissionRows");
const overallFeedback = require("../services/overallAssessmentFeedback");
const { attemptGrade } = require("../services/gradeReportData");

async function listSubmissions(req, res) {
  const filter = {};
  let owned = [];
  if (req.user.role === "student") filter.student = req.user._id;
  if (req.query.assessmentId) filter.assessment = objectId(req.query.assessmentId, "assessment");
  if (req.user.role === "teacher") {
    owned = await Assessment.find({ teacher: req.user._id, ...(filter.assessment ? { _id: filter.assessment } : {}) })
      .select("_id title subject teacher subjectRef assessmentType totalPoints")
      .populate({ path: "subjectRef", select: "name code students", populate: { path: "students", select: "name firstName lastName email studentNumber" } })
      .lean();
    filter.assessment = { $in: owned.map((item) => item._id) };
  }

  const items = await Submission.find(filter)
    .select("-answers -questionSequence -overallFeedback")
    .populate("student", "name firstName lastName email studentNumber")
    .populate({
      path: "assessment",
      select: "title subject teacher subjectRef assessmentType totalPoints",
      populate: { path: "subjectRef", select: "name code" },
    })
    .populate("gradedBy", "name")
    .sort({ submittedAt: -1, createdAt: -1 });

  const visible = req.user.role === "teacher"
    ? items.filter((item) => item.assessment && String(item.assessment.teacher) === String(req.user._id))
    : items;
  res.json(req.user.role === "teacher" ? assessmentSubmissionRows(visible, owned) : sortStudents(visible));
}

async function respondWithSubmission(req, res, retryFeedback = false, attempt = 0, gradeReport = false) {
  const query = Submission.findById(req.params.id)
    .populate("student", "name email studentNumber")
    .populate({
      path: "assessment",
      select: "title subject teacher subjectRef assessmentType totalPoints instructions allowAnswerReview passingMark",
      populate: { path: "subjectRef", select: "name code" },
    })
    .populate("answers.question")
    .populate("answers.plagiarismReport.matchingStudent", "name")
    .populate("gradedBy modifiedBy", "name");
  const submission = await (gradeReport ? query.lean() : query);

  if (!submission) return res.status(404).json({ message: "Submission not found" });
  if (req.user.role === "teacher" && String(submission.assessment?.teacher) !== String(req.user._id)) {
    return res.status(403).json({ message: "Not authorized to view this submission." });
  }
  if (req.user.role === "student" && String(submission.student?._id) !== String(req.user._id)) {
    return res.status(403).json({ message: "Not authorized to view this submission." });
  }

  if (!gradeReport && !await refreshSavedTotals(submission)) {
    if (attempt < 2) return respondWithSubmission(req, res, retryFeedback, attempt + 1);
    return res.status(409).json({ message: "Grading changed while loading results. Reload the saved results." });
  }
  const result = submissionResult(submission, submission.assessment || {}, req.user.role);
  if (gradeReport) {
    result.reportGrade = attemptGrade(submission);
    result.overallFeedback = overallFeedback.overallFeedbackState(submission, submission.assessment || {});
  }
  if (req.user.role === "student") {
    if (retryFeedback && !overallFeedback.readyForFeedback(submission)) return res.status(400).json({ message: "Overall feedback is available after grading and any required teacher review are complete." });
    result.overallFeedback = overallFeedback.queueOverallFeedback(submission, submission.assessment || {}, retryFeedback);
  }
  res.json(result);
}

async function getSubmission(req, res) { return respondWithSubmission(req, res); }
async function getReportSubmission(req, res) { return respondWithSubmission(req, res, false, 0, true); }
async function retryOverallFeedback(req, res) { return respondWithSubmission(req, res, true); }

async function submitAssessment(req, res) {
  const assessment = await Assessment.findById(req.params.assessmentId).populate("questions");
  if (!assessment) return res.status(404).json({ message: "Assessment not found" });
  if (assessment.status !== "published") return res.status(400).json({ message: "Only published assessments can be submitted." });
  const enrolled = await Subject.exists({ _id: assessment.subjectRef, students: req.user._id, archived: { $ne: true } });
  if (!enrolled) return res.status(403).json({ message: "You are not assigned to this assessment's subject." });
  if (assessment.startDate && new Date() < new Date(assessment.startDate)) {
    return res.status(400).json({ message: "Assessment has not started yet." });
  }

  const key = attemptKey(assessment, req.user._id);
  const session = await AssessmentSession.findOne(key);
  if (!session && lifecycleStatus(assessment) === "closed") {
    return res.status(400).json({ message: "Assessment is already closed." });
  }
  const existingSubmission = await Submission.findOne(key);
  if (existingSubmission) {
    return res.status(403).json({ message: "You have already submitted during this assessment window.", submissionId: existingSubmission._id });
  }
  if (!session || session.status === "cancelled"
    || ((assessmentRound(assessment) !== null || req.body.attemptId) && String(session._id) !== req.body.attemptId)) {
    return res.status(403).json({ message: "Start the assessment from its instructions page before submitting." });
  }
  try {
    const attemptAssessment = await assessmentForSession(assessment, session);
    const submission = await attemptService.submit(attemptAssessment, session, req.body, req.file?.path, true);
    res.status(201).json({ ...submissionResult(submission, attemptAssessment), ...studentAssessmentStatus(assessment, [submission]),
      attemptsUsed: submission.attemptNumber ?? 1,
      totalPoints: submission.totalPossiblePoints,
      numberCorrect: submission.answers.filter(item => item.isCorrect).length,
      numberIncorrect: submission.answers.filter(item => item.isCorrect === false).length });
    require("../services/assessmentAttemptSubmission").publishSubmission(submission, assessment);
  } catch (error) {
    if (!error.status) throw error;
    res.status(error.status).json({ message: error.message, code: error.code });
  }
}

async function overrideScore(req, res) {
  const existing = await Submission.findById(req.params.id).populate("assessment", "title subjectRef teacher passingMark");
  if (!existing) return res.status(404).json({ message: "Submission not found" });
  if (String(existing.assessment.teacher) !== String(req.user._id)) {
    return res.status(403).json({ message: "Not authorized to update this submission." });
  }

  if (!["number", "string"].includes(typeof req.body.score) || !String(req.body.score).trim()) {
    return res.status(400).json({ message: "Enter a valid assessment score." });
  }
  const score = Number(req.body.score);
  if (existing.answers?.some((answer) => answer.questionType === "essay") && !Number.isSafeInteger(score)) {
    return res.status(400).json({ message: "Essay assessment scores must be whole numbers." });
  }
  if (existing.answers?.some((answer) => !isAnswerGraded(answer))) {
    return res.status(400).json({ message: "Grade each pending question before overriding the final assessment score." });
  }
  const possible = existing.answers.reduce((sum, answer) => sum + Number(answer.pointsPossible ?? 0), 0);
  if (!Number.isFinite(score) || score < 0 || score > possible) {
    return res.status(400).json({ message: "Score must be between zero and the assessment's total possible points." });
  }
  const percentage = possible > 0 ? (score / possible) * 100 : 0;

  const submission = await Submission.findByIdAndUpdate(
    req.params.id,
    { $set: {
      teacherOverrideScore: score,
      finalScore: score,
      finalPercentage: percentage,
      score,
      percentage,
      totalPossiblePoints: possible,
      passStatus: percentage >= (existing.passingMark ?? existing.assessment.passingMark ?? 75) ? "passed" : "failed",
      overrideReason: req.body.overrideReason,
      teacherComments: req.body.teacherComments,
      modifiedBy: req.user._id,
      gradedBy: req.user._id,
      modifiedAt: new Date(),
      gradedAt: new Date(),
      status: "graded"
    }, $inc: { __v: 1 }, $unset: { gradingLeaseUntil: 1, gradingLeaseOwner: 1 }
    },
    { returnDocument: 'after' }
  );
  await notifySubmissionChanges(existing, submission, existing.assessment);
  await logAction(req, "override_score", "submissions", `Submission ${req.params.id}`);
  res.json(submission);
}

async function updateAnswerOverride(req, res, attempt = 0) {
  const submission = await Submission.findById(req.params.id).populate("assessment", "title subjectRef teacher passingMark");
  if (!submission) return res.status(404).json({ message: "Submission not found" });
  if (String(submission.assessment.teacher) !== String(req.user._id)) {
    return res.status(403).json({ message: "Not authorized to update this submission." });
  }
  const answer = submission.answers.find((item) => String(item.question) === String(req.params.questionId));
  if (!answer) return res.status(404).json({ message: "Answer not found" });

  const rawScore = Number(req.body.finalScore);
  if (req.body.finalScore == null || String(req.body.finalScore).trim() === "" || !Number.isFinite(rawScore)) {
    return res.status(400).json({ message: "Enter a valid score for this question." });
  }
  if (answer.questionType === "essay" && !Number.isSafeInteger(rawScore)) {
    return res.status(400).json({ message: "Essay scores must be whole numbers." });
  }
  const maxScore = Number(answer.pointsPossible || 0);
  const scoreLimit = answer.questionType === "essay" ? Math.floor(maxScore) : maxScore;
  const nextScore = maxScore > 0 ? Math.max(0, Math.min(scoreLimit, rawScore)) : Math.max(0, rawScore);
  const previous = submission.toObject();
  answer.finalScore = nextScore;
  answer.score = nextScore;
  answer.aiStatus = "teacher_reviewed";
  answer.rubricBreakdown = req.body.rubricBreakdown || answer.rubricBreakdown;
  answer.feedback = req.body.feedback ?? answer.feedback;
  answer.teacherFeedback = req.body.teacherFeedback ?? answer.teacherFeedback;
  answer.isCorrect = answer.questionType === "essay" ? nextScore >= Number(answer.pointsPossible || 1) * 0.6
    : answer.questionType === "coding" ? nextScore >= Math.ceil(Number(answer.pointsPossible || 1) * 0.6) : answer.isCorrect;

  summarizeFinalSubmission(submission);
  submission.overrideReason = req.body.overrideReason;
  submission.teacherComments = req.body.teacherComments;
  submission.modifiedBy = req.user._id;
  submission.gradedBy = req.user._id;
  submission.modifiedAt = new Date();
  submission.gradedAt = submission.status === "graded" ? new Date() : undefined;
  submission.teacherOverrideScore = undefined;
  // Apply only this question and recalculated totals against the version read.
  // Retry on a concurrent AI/teacher write instead of saving stale totals.
  const fields = ["score", "percentage", "finalScore", "finalPercentage", "totalPossiblePoints",
    "gradedPointsEarned", "gradedPossiblePoints", "gradedQuestionCount", "pendingQuestionCount",
    "aiGradingStatus", "status", "passStatus", "overrideReason", "teacherComments", "modifiedBy",
    "gradedBy", "modifiedAt"];
  const changes = Object.fromEntries(fields.filter((key) => submission[key] !== undefined).map((key) => [key, submission[key]]));
  changes.gradedAt = submission.status === "graded" ? submission.gradedAt : null;
  changes["answers.$"] = answer.toObject();
  const saved = await Submission.updateOne({ _id: submission._id, updatedAt: previous.updatedAt, __v: previous.__v,
    "answers.question": req.params.questionId }, { $set: changes, $inc: { __v: 1 },
    $unset: { teacherOverrideScore: 1, ...(submission.status === "graded" ? { gradingLeaseUntil: 1, gradingLeaseOwner: 1 } : {}) } });
  if (!saved.matchedCount) {
    if (attempt < 2) return updateAnswerOverride(req, res, attempt + 1);
    return res.status(409).json({ message: "Grading changed while saving. Reload the saved result and try again." });
  }

  await notifySubmissionChanges(previous, submission, submission.assessment);

  res.json(submission);
}

module.exports = { listSubmissions, getSubmission, getReportSubmission, retryOverallFeedback, submitAssessment, overrideScore, updateAnswerOverride };
