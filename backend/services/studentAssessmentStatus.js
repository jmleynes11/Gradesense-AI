const { assessmentDeadline, assessmentRound } = require("./assessmentAvailability");

function studentAssessmentStatus(assessment, attempts = [], now = new Date()) {
  const completed = attempts.some((attempt) => ["submitted", "graded"].includes(attempt.status));
  const overdue = Boolean(assessment.dueDate && now > new Date(assessment.dueDate));
  const notStarted = Boolean(assessment.startDate && now < new Date(assessment.startDate));
  const deadline = assessmentDeadline(assessment);
  const ended = Boolean(deadline && now > new Date(deadline));
  const reopening = assessment.reopening;
  const currentRoundUsed = attempts.some((attempt) => (attempt.reopenRound ?? null) === assessmentRound(assessment));
  const allowedGroup = !reopening?.round || (completed ? reopening.allowRetake : reopening.allowFirstAttempt);
  const canSubmit = assessment.status === "published" && !notStarted && !ended && allowedGroup && !currentRoundUsed;

  return {
    studentStatus: canSubmit && completed ? "Retake Available" : completed ? "Completed" : overdue ? "Missing" : !canSubmit ? "Closed" : "Not Started",
    attemptsUsed: attempts.length,
    canSubmit,
    ...(reopening?.round ? { reopeningRound: reopening.round } : {}),
  };
}

module.exports = { studentAssessmentStatus };
