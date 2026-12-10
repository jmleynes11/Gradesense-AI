const { isDeepStrictEqual } = require("node:util");
const Assessment = require("../models/Assessment");
const AssessmentSession = require("../models/AssessmentSession");
const Question = require("../models/Question");
const { httpError, findTeacherSubject } = require("../utils/subjectReference");
const { validateQuestionPayload } = require("./questionIntegrityService");
const { assessmentSnapshot } = require("./assessmentSnapshot");
const { assessmentDeadline, lifecycleStatus } = require("./assessmentAvailability");

const assessmentTypes = ["quiz", "seatwork", "assignment", "exam", "activity", "programming"];
const difficulties = ["easy", "medium", "hard"];
const textFields = ["title", "description", "instructions"];
const booleanFields = ["allowPreviousQuestions", "lockPreviousQuestions", "randomizeQuestions", "randomizeChoices", "allowAnswerReview"];
const numberFields = { passingMark: [0, 100], durationMinutes: [1, 1440], attemptLimit: [0, Number.MAX_SAFE_INTEGER] };
const dateFields = ["startDate", "endDate", "dueDate"];
const questionFields = ["type", "text", "choices", "answerKey", "acceptableAnswers", "explanation", "suggestedAnswer", "sourceEvidence", "points", "topic", "rubric", "programming", "difficulty"];
const questionTextFields = ["type", "text", "answerKey", "explanation", "suggestedAnswer", "sourceEvidence", "topic", "difficulty"];
const pick = (source, fields) => Object.fromEntries(fields.filter((field) => source[field] !== undefined).map((field) => [field, source[field]]));

function validateDate(value, field) {
  if (value === null && field !== "dueDate") return null;
  if (typeof value !== "string" || !value.trim() || !Number.isFinite(Date.parse(value))) {
    throw httpError(`Invalid ${field === "dueDate" ? "submission deadline" : field}.`, 400);
  }
  return new Date(value);
}

function assessmentVersion(assessment) {
  return {
    questions: assessment.questions.map((question) => question?._id || question),
    settings: pick(assessment, ["instructions", "durationMinutes", "passingMark", "totalPoints", ...booleanFields]),
  };
}

async function assessmentForSession(assessment, session, questionFields) {
  if (!session?.assessmentVersion?.settings) return assessment;
  const version = session.assessmentVersion;
  const ids = version.questions.map(String);
  const query = Question.find({ _id: { $in: ids }, assessment: assessment._id });
  if (questionFields) query.select(questionFields);
  const questions = new Map((await query.lean()).map((question) => [String(question._id), question]));
  if (questions.size !== ids.length) throw httpError("This attempt's questions are unavailable.", 409);
  return { ...(assessment.toObject?.() || assessment), ...version.settings, questions: ids.map((id) => questions.get(id)) };
}

async function editSettings(assessment, body, status) {
  const changes = {};
  for (const field of textFields) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== "string" || (field !== "description" && !body[field].trim())) throw httpError(`Enter a valid ${field}.`, 400);
    changes[field] = body[field].trim();
  }
  for (const field of dateFields) {
    if (body[field] !== undefined) changes[field] = validateDate(body[field], field);
  }
  if (dateFields.some((field) => field in changes)) {
    const schedule = { ...assessment, ...changes };
    if (schedule.endDate && schedule.dueDate && new Date(schedule.endDate) < new Date(schedule.dueDate)) {
      throw httpError("The late submission deadline must be on or after the submission deadline.", 400);
    }
    const deadline = assessmentDeadline(schedule);
    if (schedule.startDate && deadline && new Date(schedule.startDate) >= new Date(deadline)) {
      throw httpError("The assessment must open before its closing deadline.", 400);
    }
  }
  for (const field of booleanFields) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== "boolean") throw httpError(`Invalid ${field} setting.`, 400);
    changes[field] = body[field];
  }
  for (const [field, [min, max]] of Object.entries(numberFields)) {
    if (body[field] === undefined) continue;
    if (!Number.isFinite(body[field]) || body[field] < min || body[field] > max
      || (field !== "passingMark" && !Number.isSafeInteger(body[field]))) throw httpError(`Invalid ${field} setting.`, 400);
    changes[field] = body[field];
  }
  for (const [field, allowed] of Object.entries({ assessmentType: assessmentTypes, difficulty: difficulties })) {
    if (body[field] === undefined) continue;
    if (!allowed.includes(body[field])) throw httpError(`Invalid ${field}.`, 400);
    changes[field] = body[field];
  }
  if (body.subjectRef !== undefined && String(body.subjectRef) !== String(assessment.subjectRef)) {
    if (status !== "draft") throw httpError("Only drafts can be moved to another subject.", 400);
    const subject = await findTeacherSubject(assessment.teacher, body.subjectRef);
    changes.subjectRef = subject._id;
    changes.subject = subject.name;
  }
  return changes;
}

async function editQuestions(assessment, input, subject) {
  if (!Array.isArray(input) || (!input.length && assessment.status !== "draft")) {
    throw httpError("An assessment that has been published must have at least one question.", 400);
  }
  const existing = new Map(assessment.questions.map((question) => [String(question._id), question]));
  const used = new Set();
  const newQuestions = [];
  const questions = input.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw httpError(`Invalid question ${index + 1}.`, 400);
    const id = entry._id;
    const original = id && existing.get(String(id));
    if (id != null && (typeof id !== "string" || !original || used.has(id))) throw httpError(`Invalid question reference at question ${index + 1}.`, 400);
    used.add(id);
    for (const field of questionTextFields) {
      if (entry[field] != null && typeof entry[field] !== "string") throw httpError(`Invalid ${field} for question ${index + 1}.`, 400);
    }
    for (const field of ["choices", "acceptableAnswers"]) {
      if (entry[field] !== undefined && (!Array.isArray(entry[field]) || entry[field].some((value) => typeof value !== "string"))) {
        throw httpError(`Invalid answers for question ${index + 1}.`, 400);
      }
    }
    const fields = pick(entry, questionFields);
    const order = index + 1;
    if (original && isDeepStrictEqual(fields, pick(original, Object.keys(fields))) && original.order === order && original.subject === subject) return original;
    const draft = { ...pick(original || {}, questionFields), ...fields };
    if (draft.type !== "coding") delete draft.programming;
    if (draft.type !== "essay") delete draft.rubric;
    try {
      const question = new Question({ ...validateQuestionPayload(draft), order, subject, teacher: assessment.teacher, assessment: assessment._id });
      newQuestions.push(question);
      return question.toObject();
    } catch (error) {
      throw httpError(`Question ${order}: ${error.message}`, 400);
    }
  });
  await Promise.all(newQuestions.map(async (question) => {
    try { await question.validate(); } catch (error) { throw httpError(`Question ${question.order}: ${error.message}`, 400); }
  }));
  return { questions, newQuestions };
}

function assessmentChanged() {
  return httpError("Assessment changed while saving. Reload it before editing.", 409, "ASSESSMENT_CHANGED");
}

async function commitAssessment(assessment, changes, actor, action, questions = assessment.questions, newQuestions = []) {
  const snapshot = assessmentSnapshot({ ...assessment, ...changes, questions: questions.map((question) => question._id) });
  const filter = { _id: assessment._id, teacher: assessment.teacher ?? actor, status: assessment.status };
  if (assessment.updatedAt) filter.updatedAt = assessment.updatedAt;
  if (assessment.__v !== undefined) filter.__v = assessment.__v;
  const ids = newQuestions.map((question) => question._id);
  const updatedAt = new Date();
  if (ids.length) {
    try {
      await Question.insertMany(newQuestions);
    } catch (error) {
      await Question.deleteMany({ _id: { $in: ids } });
      throw error;
    }
  }
  // Questions are immutable once referenced. Commit their new IDs with the
  // settings in one write, after all new documents have been validated.
  const saved = await Assessment.updateOne(filter, {
    $set: { ...changes, updatedAt, teacherModifiedVersion: snapshot },
    $inc: { __v: 1 },
    $push: { versionHistory: { action, changedBy: actor, snapshot } },
  }, { runValidators: true, timestamps: false });
  if (!saved.matchedCount) {
    if (ids.length) await Question.deleteMany({ _id: { $in: ids } });
    throw assessmentChanged();
  }
  const { lessonContent, answerKey, ...updated } = { ...assessment, ...changes, questions };
  return { ...updated, updatedAt, __v: (assessment.__v ?? 0) + 1, lifecycleStatus: lifecycleStatus(updated) };
}

async function pinLegacySessions(assessment) {
  if (assessment.status !== "published") return;
  await AssessmentSession.updateMany({ assessment: assessment._id, "assessmentVersion.settings": { $exists: false },
    status: { $nin: ["submitted", "cancelled"] } }, { $set: { assessmentVersion: assessmentVersion(assessment) } });
}

module.exports = { assessmentVersion, assessmentForSession, editSettings, editQuestions, commitAssessment, pinLegacySessions, assessmentChanged, validateDate };
