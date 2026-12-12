const Subject = require("../models/Subject");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const Feedback = require("../models/Feedback");
const AssessmentSession = require("../models/AssessmentSession");
const { assessmentListFields, objectId } = require("../utils/queryOptions");
const { generateRecommendations } = require("../services/aiService");
const { studentAssessmentStatus } = require("../services/studentAssessmentStatus");
const { assessmentStartAccess } = require("../services/assessmentStartAccess");
const { assessmentDeadline, assessmentRound, attemptKey, latestAttempts, lifecycleStatus, visibleStatuses } = require("../services/assessmentAvailability");
const { assessmentForSession, assessmentVersion } = require("../services/assessmentEditing");
const { attemptGrade, assessmentGrade, gradeFields, id, subjectTotals } = require("../services/gradeReportData");
const { gradeFilters, matchesGrade, gradePage } = require("../utils/gradeReportFilters");
const studentQuestionFields = "type text choices points difficulty order programming.language programming.allowedLanguages programming.starterCode programming.sampleInput programming.sampleOutput programming.timeLimitSeconds";

function seededShuffle(items, seed) {
  const result = [...items];
  let state = Array.from(String(seed)).reduce((sum, char) => sum + char.charCodeAt(0), 0) || 1;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (state * 9301 + 49297) % 233280;
    const target = Math.floor((state / 233280) * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

async function assignedAssessmentFilter(studentId) {
  const subjects = await Subject.find({ students: studentId, archived: { $ne: true } }).select("_id");
  return {
    filter: { status: { $in: visibleStatuses }, subjectRef: { $in: subjects.map((item) => item._id) } },
  };
}

async function dashboard(req, res) {
  const { filter } = await assignedAssessmentFilter(req.user._id);
  const assessments = await Assessment.find(filter);
  const submissions = await Submission.find({ student: req.user._id }).populate("assessment", "title subject");
  const completed = latestAttempts(submissions.filter((item) => ["submitted", "graded"].includes(item.status)));
  const feedback = await Feedback.find({ student: req.user._id }).sort({ createdAt: -1 }).limit(5);
  const graded = latestAttempts(submissions.filter((item) => item.status === "graded"));
  const average = graded.length ? Math.round(graded.reduce((sum, item) => sum + item.percentage, 0) / graded.length) : 0;
  const recommendations = await generateRecommendations("weak topics", average);
  const trend = graded.length >= 2
    ? Number(graded[graded.length - 1].percentage || 0) - Number(graded[0].percentage || 0)
    : 0;
  const lowest = graded.reduce((low, item) => Number(item.percentage || 0) < Number(low?.percentage ?? 101) ? item : low, null);
  const academicStatus = average >= 75 ? "Passing" : "At Risk";

  res.json({
    currentAverage: average,
    academicStatus,
    performanceTrend: trend > 0 ? "Improving" : trend < 0 ? "Declining" : "Stable",
    aiRecommendation: academicStatus === "Passing"
      ? "Keep up the excellent performance."
      : `You are struggling${lowest?.assessment?.subject ? ` in ${lowest.assessment.subject}` : ""}. Complete the recommended remedial quiz.`,
    completedAssessments: completed.length,
    pendingAssessments: Math.max(assessments.length - completed.length, 0),
    recentFeedback: feedback,
    recommendations,
    scores: graded.map((item) => ({ title: item.assessment?.title, subject: item.assessment?.subject, percentage: item.percentage }))
  });
}

async function assignedAssessments(req, res) {
  const { filter } = await assignedAssessmentFilter(req.user._id);
  const summary = req.query.view === "instructions" || (req.query.view === "summary" && !req.params.id);
  if (req.params.id) filter._id = objectId(req.params.id, "assessment");
  const submissions = await Submission.find({ student: req.user._id, ...(filter._id ? { assessment: filter._id } : {}) }).select("assessment status score percentage finalScore finalPercentage totalPossiblePoints gradedPointsEarned gradedPossiblePoints gradedQuestionCount pendingQuestionCount submittedAt aiGradingStatus gradedBy attemptNumber reopenRound");
  const submissionByAssessment = submissions.reduce((map, item) => {
    const key = String(item.assessment);
    if (!map[key]) map[key] = [];
    map[key].push(item);
    return map;
  }, {});

  let assessmentQuery = Assessment.find(filter)
    .select(assessmentListFields + " instructions allowPreviousQuestions lockPreviousQuestions randomizeQuestions randomizeChoices allowAnswerReview")
    .populate("subjectRef", "name code")
    .sort({ publishedAt: -1, createdAt: -1 }).lean();
  if (!summary) assessmentQuery = assessmentQuery.populate("questions", studentQuestionFields);
  const assessments = await assessmentQuery;
  const now = new Date();

  const result = await Promise.all(assessments.map(async (assessment) => {
    const attempts = submissionByAssessment[String(assessment._id)] || [];
    const previousSubmission = latestAttempts(attempts)[0];
    const status = studentAssessmentStatus(assessment, attempts, now);
    if (!summary && req.params.id && status.canSubmit) {
      const session = await AssessmentSession.findOne(attemptKey(assessment, req.user._id));
      assessment = await assessmentForSession(assessment, session, studentQuestionFields);
    }
    const questions = assessment.randomizeQuestions
      ? seededShuffle(assessment.questions, `${assessment._id}:${req.user._id}:questions`)
      : assessment.questions;
    return {
      _id: assessment._id,
      title: assessment.title,
      assessmentType: assessment.assessmentType,
      subject: assessment.subject,
      subjectRef: assessment.subjectRef?._id || assessment.subjectRef || null,
      status: assessment.status,
      lifecycleStatus: lifecycleStatus(assessment, now),
      dueDate: assessment.dueDate,
      startDate: assessment.startDate,
      endDate: assessment.endDate,
      durationMinutes: assessment.durationMinutes,
      allowPreviousQuestions: assessment.allowPreviousQuestions,
      lockPreviousQuestions: assessment.lockPreviousQuestions,
      randomizeQuestions: assessment.randomizeQuestions,
      randomizeChoices: assessment.randomizeChoices,
      attemptLimit: assessment.attemptLimit,
      allowAnswerReview: assessment.allowAnswerReview !== false,
      serverNow: now,
      ...assessmentStartAccess(assessment, attempts, now),
      ...status,
      instructions: assessment.instructions,
      totalPoints: assessment.totalPoints || assessment.questions.reduce((sum, question) => sum + (question.points || 1), 0),
      numberOfQuestions: assessment.questions.length,
      previousSubmission: previousSubmission ? {
        _id: previousSubmission._id,
        status: previousSubmission.status,
        aiGradingStatus: previousSubmission.aiGradingStatus,
        gradedBy: previousSubmission.gradedBy,
        score: previousSubmission.finalScore ?? previousSubmission.score ?? null,
        percentage: previousSubmission.finalPercentage ?? previousSubmission.percentage ?? null,
        totalPossiblePoints: previousSubmission.totalPossiblePoints || 0,
        gradedPointsEarned: previousSubmission.gradedPointsEarned,
        gradedPossiblePoints: previousSubmission.gradedPossiblePoints,
        gradedQuestionCount: previousSubmission.gradedQuestionCount,
        pendingQuestionCount: previousSubmission.pendingQuestionCount,
        submittedAt: previousSubmission.submittedAt || null,
        attemptNumber: previousSubmission.attemptNumber ?? 1,
      } : null,
      questions: summary || !status.canSubmit ? undefined : questions.map((question) => {
        const plain = { ...question };
        if (plain.type === "multiple_choice" && assessment.randomizeChoices) {
          plain.choices = seededShuffle(plain.choices || [], `${assessment._id}:${req.user._id}:${question._id}:choices`);
        }
        return plain;
      })
    };
  }));
  if (req.params.id) return result[0] ? res.json(result[0]) : res.status(404).json({ message: "Assessment not found" });
  res.json(result);
}

async function startAssessment(req, res) {
  const { filter } = await assignedAssessmentFilter(req.user._id);
  filter._id = objectId(req.params.id, "assessment");
  const assessment = await Assessment.findOne(filter).select(assessmentListFields + " instructions passingMark allowPreviousQuestions lockPreviousQuestions randomizeQuestions randomizeChoices allowAnswerReview").lean();
  if (!assessment) return res.status(404).json({ message: "Assessment not found" });
  const key = attemptKey(assessment, req.user._id);
  if (assessmentRound(assessment) !== null && await AssessmentSession.exists({
    assessment: assessment._id, student: req.user._id, reopenRound: { $ne: assessmentRound(assessment) }, status: "submitting",
  })) {
    return res.status(409).json({ message: "A previous attempt is being finalized. Try again shortly." });
  }
  const submissions = await Submission.find({ assessment: assessment._id, student: req.user._id }).select("status reopenRound attemptNumber");
  const now = new Date();
  const access = assessmentStartAccess(assessment, submissions, now);
  // A deadline blocks new attempts, but an existing attempt must remain
  // recoverable so its saved answers can be finalized and results retrieved.
  if (!access.canStart && assessment.status === "published" && !submissions.some((submission) => (submission.reopenRound ?? null) === assessmentRound(assessment))
    && (!assessment.startDate || now >= new Date(assessment.startDate))) {
    const existing = await AssessmentSession.findOne(key);
    if (existing) return res.json(require("../services/assessmentAttemptService").snapshot(existing, assessment));
  }
  if (!access.canStart) return res.status(403).json({ message: access.startBlockedReason });
  const duration = Number(assessment.durationMinutes ?? 30);
  if (!Number.isFinite(duration) || duration <= 0) return res.status(400).json({ message: "The assessment duration is invalid. Contact your teacher." });
  let session;
  try {
    session = await AssessmentSession.findOneAndUpdate(key, { $setOnInsert: {
      ...key, startedAt: now, expiresAt: new Date(Math.min(now.getTime() + duration * 60000,
        assessmentDeadline(assessment) ? +new Date(assessmentDeadline(assessment)) : Infinity)),
      attemptNumber: Math.max(0, ...submissions.map((submission) => submission.attemptNumber ?? 1)) + 1,
      assessmentVersion: assessmentVersion(assessment),
    } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    session = await AssessmentSession.findOne(key);
    if (!session) throw error;
  }
  res.json(require("../services/assessmentAttemptService").snapshot(session, assessment));
}

async function gradeHistory(req, res) {
  if (req.query.view === "report") return gradeHistoryReport(req, res);
  const submissions = await Submission.find({ student: req.user._id, status: { $in: ["submitted", "graded"] } }).select("assessment score percentage finalScore finalPercentage totalPossiblePoints gradedPointsEarned gradedPossiblePoints gradedQuestionCount pendingQuestionCount aiGradingStatus gradedBy status submittedAt attemptNumber").populate("assessment", "title subject").sort({ submittedAt: -1 }).lean();
  const feedback = await Feedback.find({ student: req.user._id });
  res.json({ submissions, feedback });
}

async function gradeHistoryReport(req, res) {
  const filters = gradeFilters(req.query);
  const submissions = await Submission.find({ student: req.user._id, status: { $in: ["submitted", "graded"] } })
    .select(gradeFields).populate("assessment", "title subject subjectRef assessmentType status publishedAt isPublished")
    .sort({ submittedAt: -1, attemptNumber: -1, _id: -1 }).lean();
  const subjectOptions = new Map();
  const assessmentOptions = new Map();
  const selectedSubjectAttempts = new Map();
  const items = [];
  const match = matchesGrade(filters);
  for (const submission of submissions) {
    const assessment = submission.assessment;
    const subjectId = id(assessment?.subjectRef);
    if (subjectId) subjectOptions.set(subjectId, assessment.subject);
    if (assessment && (!filters.subject || filters.subject === subjectId)) {
      assessmentOptions.set(id(assessment), { _id: id(assessment), title: assessment.title });
    }
    if (filters.subject && filters.subject !== subjectId) continue;
    if (filters.subject) {
      const key = id(assessment);
      if (!selectedSubjectAttempts.has(key)) selectedSubjectAttempts.set(key, []);
      selectedSubjectAttempts.get(key).push(submission);
    }
    if (filters.assessment && filters.assessment !== id(assessment)) continue;
    if (filters.assessmentType && filters.assessmentType !== assessment?.assessmentType) continue;
    const grade = attemptGrade(submission);
    if (!match(grade.status, grade.submittedAt)) continue;
    items.push({ ...grade, title: assessment?.title || "Assessment", subject: assessment?.subject, assessmentId: id(assessment) });
  }
  const overall = filters.subject ? subjectTotals([...selectedSubjectAttempts.values()]
    .map((attempts) => assessmentGrade(attempts[0].assessment, attempts))) : null;
  res.set("Cache-Control", "private, no-store");
  res.json({ ...gradePage(items, req.query), overall, options: {
    subjects: [...subjectOptions].map(([_id, name]) => ({ _id, name })), assessments: [...assessmentOptions.values()],
  } });
}

module.exports = { dashboard, assignedAssessments, startAssessment, gradeHistory };
