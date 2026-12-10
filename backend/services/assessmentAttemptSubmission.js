// Shared by manual submission, violation enforcement, expiry, and recovery.
const Submission = require("../models/Submission");
const grading = require("./submissionGrading");
const { gradeAnswer, pendingEssayAnswer, summarizeSubmission, aiGradingStatus } = require("./submissionService");
const { attemptKey } = require("./assessmentAvailability");

async function storeSubmission(assessment, session, supportingDocument) {
  const rawAnswers = session.draftAnswers || [];
  const answerMap = Object.fromEntries(rawAnswers.map(item => [String(item.question), item.answer]));
  const answers = [];

  for (const question of assessment.questions) {
    const answer = answerMap[String(question._id)];
    answers.push(question.type === "essay" ? pendingEssayAnswer(question, answer) : await gradeAnswer(question, answer, {
      Submission,
      assessmentId: assessment._id,
      studentId: session.student,
      lessonContent: assessment.lessonContent,
      lessonSummary: assessment.lessonSummary,
      topicsIdentified: assessment.topicsIdentified,
      keyConcepts: assessment.keyConcepts,
    }));
  }

  const totals = summarizeSubmission(answers, assessment);


  const aiStatus = aiGradingStatus(answers);

  const submissionData = {
      ...totals,
      answers,
      supportingDocument: supportingDocument,
      score: totals.score,
      percentage: totals.percentage,
      aiScore: aiStatus === "completed" ? totals.score : null,
      aiPercentage: aiStatus === "completed" ? totals.percentage : null,
      aiGradingStatus: aiStatus,
      finalScore: totals.score,
      finalPercentage: totals.percentage,
      totalPossiblePoints: totals.totalPossiblePoints,
      passingMark: assessment.passingMark ?? 75,
      passStatus: totals.passStatus,
      attemptNumber: session.attemptNumber ?? 1,
      allowAnswerReview: assessment.allowAnswerReview !== false,
      questionSequence: rawAnswers.map((item) => String(item.question)),
      startedAt: session.startedAt,
      timeExpired: session.submissionReason === "time_expired",
      assessmentSession: session._id,
      violationCount: session.violationCount || 0,
      fullscreenExitCount: session.fullscreenExitCount || 0,
      violations: session.violations || [],
      submissionReason: session.submissionReason || "normal",
      status: totals.finalScore === null ? "submitted" : "graded",
      submittedAt: new Date(),
      gradedAt: totals.finalScore === null ? undefined : new Date()
  };

  let submission;
  try {
    submission = await Submission.create({
      ...attemptKey(assessment, session.student, session.reopenRound ?? null),
      ...submissionData,
    });
  } catch (error) {
    if (error.code === 11000) {
      const existing = await Submission.findOne(attemptKey(assessment, session.student, session.reopenRound ?? null));
      if (existing) return existing;
      throw Object.assign(new Error("You have already submitted this assessment."), { status: 403 });
    }
    throw error;
  }

  return submission;

}

function publishSubmission(submission, assessment) {
  if (submission.aiGradingStatus === "processing") grading.queueSubmissionGrading(submission._id);
  else void grading.publishResult(submission, assessment)
    .catch((error) => console.error("Submission feedback failed:", error.message));
}

module.exports = { storeSubmission, publishSubmission };
