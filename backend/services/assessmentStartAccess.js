const { studentAssessmentStatus } = require("./studentAssessmentStatus");
const { assessmentRound, lifecycleStatus } = require("./assessmentAvailability");

function assessmentStartAccess(assessment, submissions = [], now = new Date()) {
  const { canSubmit } = studentAssessmentStatus(assessment, submissions, now);
  let startBlockedReason = "";
  if (submissions.some((submission) => (submission.reopenRound ?? null) === assessmentRound(assessment))) {
    startBlockedReason = "You have already submitted during this assessment window.";
  } else if (assessment.status !== "published") startBlockedReason = "This assessment is closed.";
  else if (assessment.startDate && now < new Date(assessment.startDate)) {
    startBlockedReason = `This assessment is not yet available. Available from ${new Date(assessment.startDate).toISOString()}.`;
  } else if (lifecycleStatus(assessment, now) === "closed") {
    startBlockedReason = "The submission deadline has passed. This assessment is no longer accepting submissions.";
  } else if (!canSubmit) {
    startBlockedReason = submissions.length ? "Retakes are unavailable for this reopening." : "This reopening is for students who already submitted.";
  }
  else if (!assessment.questions?.length) startBlockedReason = "This assessment has no questions available.";
  return { canStart: canSubmit && !startBlockedReason, startBlockedReason };
}

module.exports = { assessmentStartAccess };
