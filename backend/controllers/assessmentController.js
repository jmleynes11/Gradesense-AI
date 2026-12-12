const Assessment=require("../models/Assessment"),Subject=require("../models/Subject"),Submission=require("../models/Submission");
const {notifyStudents}=require("../services/notificationService"); const {deleteAssessmentCascade}=require("../services/assessmentService"); const {validateQuestionPayload}=require("../services/questionIntegrityService"); const logAction=require("../utils/audit"); const {sortStudents}=require("../utils/studentSort");
const {findTeacherSubject,httpError}=require("../utils/subjectReference");
const { assessmentSnapshot } = require("../services/assessmentSnapshot");
const { pagination, objectId, assessmentListFields, assessmentDetailExclusions } = require("../utils/queryOptions");
const { notifyAssessmentUpdated } = require("../services/notificationEvents");
const { lifecycleStatus, latestAttempts } = require("../services/assessmentAvailability");
const { editSettings, editQuestions, commitAssessment, pinLegacySessions, assessmentChanged, validateDate } = require("../services/assessmentEditing");
const { studentAssessmentStatus } = require("../services/studentAssessmentStatus");
const { detailedAnalytics } = require("../services/assessmentAnalytics");
const assessmentTypes=new Set(["quiz","seatwork","assignment","exam","activity","programming"]);
function validateAssessmentPayload(body,{partial=false}={}){const title=String(body.title||"").trim();if(!partial&&!title)throw httpError("Assessment title is required.",400,"MISSING_TITLE");if(!partial&&!body.dueDate)throw httpError("Submission date is required.",400,"MISSING_DUE_DATE");if(body.dueDate&&Number.isNaN(new Date(body.dueDate).getTime()))throw httpError("Submission date is invalid.",400,"INVALID_DUE_DATE");if(body.assessmentType&&!assessmentTypes.has(body.assessmentType))throw httpError("Assessment type is invalid.",400,"INVALID_ASSESSMENT_TYPE");}
async function assigned(teacher,body){return{subject:await findTeacherSubject(teacher,body.subjectRef)}}
async function listAssessments(req, res) {
  const isStaff = ["teacher", "admin"].includes(req.user.role);
  const filter = isStaff ? (req.user.role === "teacher" ? { teacher: req.user._id } : {}) : {
    status: "published", subjectRef: { $in: (await Subject.find({ students: req.user._id, archived: { $ne: true } }).select("_id").lean()).map((item) => item._id) },
  };
  if (req.query.subjectRef) {
    const subjectRef = objectId(req.query.subjectRef, "subject");
    filter.$and = [{ subjectRef }];
  }
  if (isStaff && req.query.status) {
    const status = req.query.status;
    if (!["draft", "active", "published", "closed", "completed", "archived", "ai_review"].includes(status)) {
      throw httpError("Invalid assessment status.", 400, "INVALID_STATUS");
    }
    const expired = { $expr: { $and: [
      { $ne: [{ $ifNull: ["$endDate", "$dueDate", null] }, null] },
      { $lt: [{ $ifNull: ["$endDate", "$dueDate", null] }, new Date()] },
    ] } };
    if (status === "closed") filter.$or = [{ status: "closed" }, { status: "published", ...expired }];
    else if (status === "completed") filter.status = { $in: ["completed", "archived"] };
    else if (status === "active" || status === "published") Object.assign(filter, { status: "published", $nor: [expired] });
    else filter.status = status === "ai_review" ? "draft" : status;
    if (status === "ai_review") filter.generationId = { $exists: true, $ne: null };
  }
  const summary = req.query.view === "summary";
  const page = pagination(req.query);
  let query = Assessment.find(filter).select(assessmentListFields).populate("subjectRef", "name code")
    .sort(req.user.role === "teacher" ? { status: 1, updatedAt: -1, _id: -1 } : { publishedAt: -1, createdAt: -1, _id: -1 }).lean();
  if (summary) query = query.skip(page.skip).limit(page.limit + 1);
  const rows = await query;
  const items = (summary ? rows.slice(0, page.limit) : rows).map((item) => ({ ...item, lifecycleStatus: lifecycleStatus(item), numberOfQuestions: item.questions?.length || 0 }));
  res.json(summary ? { items, page: page.page, limit: page.limit, hasMore: rows.length > page.limit } : items);
}
async function createAssessment(req,res){validateAssessmentPayload(req.body);const a=await assigned(req.user._id,req.body);const fields=["description","instructions","dueDate","assessmentType","difficulty","passingMark","startDate","endDate","durationMinutes","allowPreviousQuestions","lockPreviousQuestions","randomizeQuestions","randomizeChoices","attemptLimit","allowAnswerReview"];const payload=Object.fromEntries(fields.filter(key=>req.body[key]!==undefined).map(key=>[key,req.body[key]]));const item=await Assessment.create({...payload,title:req.body.title.trim(),subjectRef:a.subject._id,subject:a.subject.name,teacher:req.user._id,status:"draft",isPublished:false});await logAction(req,"create_assessment","assessments",item.title);res.status(201).json(item)}
function ownedAssessment(req) {
  return { _id: objectId(req.params.id, "assessment"), ...(req.user.role === "admin" ? {} : { teacher: req.user._id }) };
}

async function updateAssessment(req, res) {
  const body = req.body;
  if (body.status === "published" || body.status === "active" || body.isPublished === true) {
    throw httpError("Use the Publish Assessment or Reopen Assessment action.", 400, "EXPLICIT_PUBLISH_REQUIRED");
  }
  const item = await Assessment.findOne(ownedAssessment(req)).select(assessmentDetailExclusions).populate("questions").lean();
  if (!item) throw httpError("Assessment not found.", 404);
  if (body.expectedVersion !== undefined && body.expectedVersion !== (item.__v ?? 0)) throw assessmentChanged();
  const status = lifecycleStatus(item);
  if (body.status !== undefined) {
    const transitions = { active: ["closed", "completed", "archived"], closed: ["completed", "archived"], completed: ["archived"], draft: ["archived"] };
    if (!transitions[status]?.includes(body.status) || Object.keys(body).some((key) => !["status", "expectedVersion"].includes(key))) {
      throw httpError("Invalid assessment status change.", 400, "INVALID_STATUS");
    }
    const action = body.status === "completed" ? "assessment_completed" : "assessment_closed";
    const updated = await commitAssessment(item, { status: body.status, isPublished: false }, req.user._id, action);
    await logAction(req, action, "assessments", item.title);
    if (body.status === "closed") {
      await notifyAssessmentUpdated(updated, [updated.__v]).catch((error) => console.error("Assessment close notification failed:", error.message));
    }
    return res.json(updated);
  }
  const changes = await editSettings(item, body, status);
  const { questions, newQuestions } = body.questions === undefined
    ? { questions: item.questions, newQuestions: [] }
    : await editQuestions(item, body.questions, changes.subject || item.subject);
  if (body.questions !== undefined) {
    changes.questions = questions.map((question) => question._id);
    changes.totalPoints = questions.reduce((sum, question) => sum + Number(question.points || 0), 0);
  }
  // An expired publication can only become active through the reopen action.
  if (status === "closed" && item.status === "published") Object.assign(changes, { status: "closed", isPublished: false });
  if (item.status === "published") await pinLegacySessions(item);
  if (changes.passingMark !== undefined && changes.passingMark !== item.passingMark && item.status !== "draft") {
    await Submission.updateMany({ assessment: item._id, passingMark: null }, { $set: { passingMark: item.passingMark ?? 75 } });
  }
  if (changes.allowAnswerReview !== undefined && changes.allowAnswerReview !== item.allowAnswerReview && item.status !== "draft") {
    await Submission.updateMany({ assessment: item._id, allowAnswerReview: null }, { $set: { allowAnswerReview: item.allowAnswerReview !== false } });
  }
  const updated = await commitAssessment(item, changes, req.user._id, "assessment_updated", questions, newQuestions);
  if (status !== "draft") {
    await notifyAssessmentUpdated(updated, [updated.__v]).catch((error) => console.error("Assessment update notification failed:", error.message));
  }
  res.json(updated);
}

async function reopenAssessment(req, res) {
  const item = await Assessment.findOne(ownedAssessment(req)).select(assessmentDetailExclusions).populate("questions").lean();
  if (!item) throw httpError("Assessment not found.", 404);
  if (req.body.expectedVersion !== undefined && req.body.expectedVersion !== (item.__v ?? 0)) throw assessmentChanged();
  if (!["closed", "completed"].includes(lifecycleStatus(item))) throw httpError("Only closed or completed assessments can be reopened.", 409);
  const dueDate = validateDate(req.body.dueDate, "dueDate");
  const now = new Date();
  if (dueDate <= now) throw httpError("Set a submission deadline in the future.", 400);
  const { allowFirstAttempt, allowRetake } = req.body;
  if (typeof allowFirstAttempt !== "boolean" || typeof allowRetake !== "boolean" || (!allowFirstAttempt && !allowRetake)) {
    throw httpError("Select which students can submit during the reopening.", 400);
  }
  if (!item.questions.length) throw httpError("Add at least one question before reopening.", 400);
  for (const [index, question] of item.questions.entries()) {
    try { validateQuestionPayload(question); }
    catch (error) { throw httpError("Question " + (index + 1) + ": " + error.message, 400); }
  }
  const subject = await findTeacherSubject(item.teacher, item.subjectRef);
  const reopening = { round: (item.reopening?.round ?? 0) + 1, allowFirstAttempt, allowRetake };
  const changes = { status: "published", isPublished: true, publishedAt: now, startDate: now, endDate: null, dueDate, reopening };
  const updated = await commitAssessment(item, changes, req.user._id, "assessment_reopened");
  await notifyReopenedStudents(updated, subject).catch((error) => console.error("Assessment reopen notification failed:", error.message));
  await logAction(req, "reopen_assessment", "assessments", item.title);
  res.json(updated);
}

async function notifyReopenedStudents(assessment, subject) {
  const students = subject.students || [];
  if (!students.length) return;
  const submissions = await Submission.find({ assessment: assessment._id, student: { $in: students } })
    .select("student status reopenRound").lean();
  const attempts = new Map();
  for (const submission of submissions) {
    const student = String(submission.student);
    if (!attempts.has(student)) attempts.set(student, []);
    attempts.get(student).push(submission);
  }
  const recipients = students.filter((student) => studentAssessmentStatus(assessment, attempts.get(String(student))).canSubmit);
  await notifyStudents(recipients, {
    subject: subject._id, assessment: assessment._id, title: `Assessment reopened: ${assessment.title}`,
    message: `Your teacher reopened ${assessment.title} with a new submission deadline.`,
    type: "assessments", eventKey: `assessment:reopened:${assessment._id}:${assessment.reopening.round}`,
  });
}

async function submissionStatus(req, res) {
  const assessment = await Assessment.findOne({ _id: req.params.id, teacher: req.user._id })
    .select("title subject subjectRef").populate({ path: "subjectRef", select: "name students", populate: { path: "students", select: "name email studentNumber" } }).lean();
  if (!assessment) return res.status(404).json({ message: "Assessment not found" });
  const submissions = await Submission.find({ assessment: assessment._id })
    .select("assessment student status submittedAt score percentage finalScore finalPercentage aiGradingStatus gradedBy attemptNumber").lean();
  const by = new Map(latestAttempts(submissions).map((item) => [String(item.student?._id || item.student), item]));
  const students = sortStudents(assessment.subjectRef?.students || []).map((student) => {
    const submission = by.get(String(student._id));
    const done = submission && ["submitted", "graded"].includes(submission.status);
    const pending = submission?.status === "submitted" || (submission?.aiGradingStatus === "pending_review" && !submission?.gradedBy);
    return { student, status: done ? (pending ? "submitted" : submission.status) : "not_submitted",
      aiGradingStatus: submission?.aiGradingStatus, gradedBy: submission?.gradedBy,
      submittedAt: submission?.submittedAt || null, score: done && !pending ? (submission.finalScore ?? submission.score ?? 0) : null,
      percentage: done && !pending ? (submission.finalPercentage ?? submission.percentage ?? 0) : null, submissionId: submission?._id || null };
  });
  const done = students.filter((item) => item.status !== "not_submitted");
  const graded = students.filter((item) => item.status === "graded");
  res.json({ assessment: { _id: assessment._id, title: assessment.title, subject: assessment.subject },
    totalStudents: students.length, turnedIn: done.length, notSubmitted: students.length - done.length,
    averageScore: graded.length ? Math.round(graded.reduce((sum, item) => sum + Number(item.percentage || 0), 0) / graded.length) : null, students });
}
async function deleteAssessment(req,res){const result=await deleteAssessmentCascade(req.params.id,req.user._id);if(!result)return res.status(404).json({message:"Assessment not found"});await logAction(req,"delete_assessment","assessments",result.assessment.title);res.json({message:"Assessment deleted",deleted:result.deleted})}
async function analytics(req, res) {
  if (req.query?.view === "detail") {
    res.set("Cache-Control", "private, no-store");
    return res.json(await detailedAnalytics(req.user._id, req.query));
  }
  const assessments = await Assessment.find({ teacher: req.user._id }).select("_id").lean();
  const submissions = latestAttempts(await Submission.find({
    assessment: { $in: assessments.map((assessment) => assessment._id) }, status: "graded",
  }).select("assessment student percentage finalPercentage passingMark attemptNumber").populate("student", "name email"));
  const scores = submissions.map((submission) => Number(submission.finalPercentage ?? submission.percentage ?? 0));
  const average = (values) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
  const assessmentAverage = average(scores);
  const groups = new Map();
  for (const [index, submission] of submissions.entries()) {
    if (!submission.student) continue;
    const id = String(submission.student._id);
    if (!groups.has(id)) groups.set(id, { student: submission.student, scores: [] });
    groups.get(id).scores.push(scores[index]);
  }
  const students = sortStudents([...groups.values()].map(({ student, scores }) => ({ ...student.toObject(), average: average(scores) })));
  const passed = submissions.filter((submission, index) => scores[index] >= (submission.passingMark ?? 75)).length;
  res.json({
    assessmentAverage, classAverage: assessmentAverage,
    highestScore: scores.length ? Math.max(...scores) : 0, lowestScore: scores.length ? Math.min(...scores) : 0,
    passingRate: scores.length ? Math.round(passed * 100 / scores.length) : 0,
    topStudents: students.filter((student) => student.average >= 90),
    atRiskStudents: students.filter((student) => student.average < 75),
    averageStudents: students.filter((student) => student.average >= 75 && student.average < 90),
    excellentStudents: students.filter((student) => student.average >= 90),
  });
}
async function getAssessment(req,res){const item=await Assessment.findOne(ownedAssessment(req)).select(assessmentDetailExclusions).populate("questions").populate("subjectRef","name code").lean();if(!item)return res.status(404).json({message:"Assessment not found"});res.json({ ...item, lifecycleStatus: lifecycleStatus(item) })}
async function publishSummary(req,res){const item=await Assessment.findOne({_id:req.params.id,teacher:req.user._id}).select(assessmentListFields + " lockPreviousQuestions").lean();if(!item)return res.status(404).json({message:"Assessment not found"});res.json({title:item.title,assessmentType:item.assessmentType,numberOfQuestions:item.questions.length,difficulty:item.difficulty,subject:item.subject,dueDate:item.dueDate,startDate:item.startDate,endDate:item.endDate,durationMinutes:item.durationMinutes,attemptLimit:item.attemptLimit,lockPreviousQuestions:item.lockPreviousQuestions,status:item.status})}
async function publishAssessment(req, res) {
  const item = await Assessment.findOne({ _id: req.params.id, teacher: req.user._id })
    .select(assessmentDetailExclusions).populate("questions");
  if (!item) throw httpError("Assessment not found.", 404);
  const isRetry = item.status === "published" && !item.reopening?.round && lifecycleStatus(item) === "active";
  if (item.status !== "draft" && !isRetry) {
    throw httpError("Only draft assessments can be published. Use Reopen Assessment for closed assessments.", 409);
  }
  const subject = await findTeacherSubject(req.user._id, item.subjectRef);
  if (!isRetry) {
    if (!item.title?.trim()) throw httpError("Assessment title is required before publishing.", 400);
    if (!item.questions.length) throw httpError("Assessment must have questions before publishing.", 400);
    for (const [index, question] of item.questions.entries()) {
      try { validateQuestionPayload(question.toObject()); }
      catch (error) { throw httpError("Question " + (index + 1) + " cannot be published: " + error.message, 400); }
    }
    item.subjectRef = subject._id;
    item.subject = subject.name;
    item.status = "published";
    item.isPublished = true;
    item.publishedAt = new Date();
    try { await item.save(); }
    catch (error) {
      if (error.name === "VersionError") throw assessmentChanged();
      throw error;
    }
    await logAction(req, "publish_assessment", "assessments", item.title);
  }
  await notifyStudents((subject.students || []).map(String), {
    subject: subject._id, assessment: item._id, title: "New " + item.assessmentType + ": " + item.title,
    message: "Your teacher has assigned a new " + item.assessmentType + ": " + item.title + ".",
    type: "assessments", eventKey: "assessment:published:" + item._id,
  });
  res.json({ ...assessmentSnapshot(item), lifecycleStatus: lifecycleStatus(item) });
}
async function restoreOriginal(req, res) {
  const item = await Assessment.findOne({ _id: req.params.id, teacher: req.user._id }).select("originalAiVersion status").lean();
  if (!item) return res.status(404).json({ message: "Assessment not found" });
  if (!item.originalAiVersion) return res.status(400).json({ message: "No original AI version found." });
  await Assessment.updateOne({ _id: item._id, teacher: req.user._id }, { $set: { teacherModifiedVersion: assessmentSnapshot(item.originalAiVersion) } });
  res.json({ _id: item._id, status: item.status });
}
async function compareVersions(req,res){const item=await Assessment.findOne({_id:req.params.id,teacher:req.user._id});if(!item)return res.status(404).json({message:"Assessment not found"});res.json({originalAiVersion:item.originalAiVersion,teacherModifiedVersion:item.teacherModifiedVersion,versionHistory:item.versionHistory})}
module.exports={listAssessments,createAssessment,updateAssessment,reopenAssessment,deleteAssessment,analytics,getAssessment,publishSummary,publishAssessment,submissionStatus,restoreOriginal,compareVersions};
