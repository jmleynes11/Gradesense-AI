const visibleStatuses = ["published", "closed", "completed"];

function assessmentDeadline(assessment) {
  return assessment.endDate || assessment.dueDate;
}

function lifecycleStatus(assessment, now = new Date()) {
  if (assessment.status === "archived") return "completed";
  if (assessment.status !== "published") return assessment.status;
  const deadline = assessmentDeadline(assessment);
  return deadline && now > new Date(deadline) ? "closed" : "active";
}

function assessmentRound(assessment) {
  return assessment.reopening?.round ?? null;
}

function attemptKey(assessment, student, reopenRound = assessmentRound(assessment)) {
  return { assessment: assessment._id, student, reopenRound: reopenRound ?? null };
}

function latestAttempts(submissions) {
  const latest = new Map();
  for (const submission of submissions) {
    const key = [submission.assessment?._id || submission.assessment, submission.student?._id || submission.student].join(":");
    const current = latest.get(key);
    if (!current || (submission.attemptNumber ?? 1) > (current.attemptNumber ?? 1)) latest.set(key, submission);
  }
  return [...latest.values()];
}

module.exports = { visibleStatuses, assessmentDeadline, lifecycleStatus, assessmentRound, attemptKey, latestAttempts };
