const { assessmentGrade, id, gradeStatuses } = require("./gradeReportData");

// Match Student Submission Management's name and grade display without changing the table.
function studentName(student) {
  const name = String(student?.name || "").trim();
  if (student?.deletedAt) return name;
  const comma = name.indexOf(",");
  const words = name.split(/\s+/);
  const lastName = student?.lastName?.trim() || (comma >= 0 ? name.slice(0, comma).trim() : words.at(-1));
  let firstName = student?.firstName?.trim() || (comma >= 0 ? name.slice(comma + 1).trim() : words.slice(0, -1).join(" "));
  const suffix = ` ${lastName}`;
  const fullGivenNames = comma >= 0 ? name.slice(comma + 1).trim()
    : lastName && name.toLocaleLowerCase().endsWith(suffix.toLocaleLowerCase()) ? name.slice(0, -suffix.length).trim() : "";
  if (fullGivenNames && (!firstName || fullGivenNames === firstName || fullGivenNames.startsWith(`${firstName} `))) firstName = fullGivenNames;
  return [lastName, firstName].filter(Boolean).join(", ") || "Unknown";
}

function assessmentReportData(assessment, submissions, timeZone = "Asia/Manila") {
  const roster = (assessment.subjectRef?.students || []).filter((student) => student && !student.deletedAt);
  const submissionsByStudent = new Map();
  for (const submission of submissions) {
    const studentId = id(submission.student);
    if (id(submission.assessment) !== id(assessment)) continue;
    if (!submissionsByStudent.has(studentId)) submissionsByStudent.set(studentId, []);
    submissionsByStudent.get(studentId).push(submission);
  }
  const rows = roster.map((student) => {
    const result = assessmentGrade(assessment, submissionsByStudent.get(id(student)));
    const { latest, contribution } = result;
    const missing = !latest;
    const score = contribution?.earned ?? null;
    const possible = contribution?.possible ?? latest?.possible ?? null;
    const percent = contribution?.percentage ?? null;
    const scoreText = latest?.aiGradingStatus === "processing" ? "Pending essay grading"
      : possible === null ? "Score unavailable" : "Pending teacher review";
    const status = !missing && contribution && contribution !== latest
      ? `${gradeStatuses[result.status]} (previous grade used)` : gradeStatuses[result.status];
    return {
      student: studentName(student), studentNumber: student.studentNumber || "None",
      subject: assessment.subject || assessment.subjectRef?.name || "Unassigned", assessment: assessment.title,
      submittedAt: latest?.submittedAt || null, status, submitted: Boolean(latest),
      score, totalPoints: possible, percentage: percent,
      scoreText: missing ? (result.status === "not_assigned" ? "Not assigned" : "Not submitted") : score === null ? scoreText : `${score}/${possible}`,
      percentageText: missing ? (result.status === "not_assigned" ? "Not assigned" : "Not submitted")
        : percent === null ? (scoreText === "Score unavailable" ? "Percentage unavailable" : scoreText) : `${percent}%`,
    };
  }).sort((left, right) => left.student.localeCompare(right.student, undefined, { sensitivity: "base" }));
  const graded = rows.filter((row) => row.percentage !== null);
  const submitted = rows.filter((row) => row.submitted).length;
  return {
    assessment: { _id: id(assessment), title: assessment.title, subject: assessment.subject || assessment.subjectRef?.name || "Unassigned" },
    timeZone, rows,
    summary: {
      totalStudents: roster.length, submitted, notSubmitted: rows.filter((row) => row.status === "Not Submitted").length,
      averageScore: graded.length ? Math.round(graded.reduce((sum, row) => sum + row.percentage, 0) / graded.length) : null,
    },
  };
}

module.exports = { assessmentReportData };
