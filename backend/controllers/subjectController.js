const Subject=require("../models/Subject"),Assessment=require("../models/Assessment"),Submission=require("../models/Submission"),Feedback=require("../models/Feedback"),User=require("../models/User");const {sortStudents}=require("../utils/studentSort");
const normalize=p=>({name:String(p.name||"").trim(),code:String(p.code||"").trim().toUpperCase(),description:String(p.description||"").trim(),academicYear:String(p.academicYear||"").trim()});
const { notifySubjectMembership } = require("../services/notificationEvents");
const QuizGame = require("../models/QuizGame");
const { latestAttempts, lifecycleStatus, visibleStatuses } = require("../services/assessmentAvailability");
const { studentAssessmentStatus } = require("../services/studentAssessmentStatus");
const { gradebookData, gradeFields, assessmentFields, id } = require("../services/gradeReportData");
async function allowed(req){const s=await Subject.findById(req.params.id).populate("teacher","name email");if(!s)return null;return req.user.role==="teacher"?String(s.teacher._id)===String(req.user._id)?s:null:(s.students||[]).some(x=>String(x)===String(req.user._id))?s:null}
async function listSubjects(req, res) {
  const filter = req.user.role === "teacher" ? { teacher: req.user._id, archived: { $ne: true } } : { students: req.user._id, archived: { $ne: true } };
  const subjects = await Subject.find(filter).populate("teacher", "name email").sort({ name: 1 }).lean();
  const assessments = await Assessment.find({ subjectRef: { $in: subjects.map((subject) => subject._id) }, ...(req.user.role === "student" ? { status: { $in: visibleStatuses } } : {}) }).select("_id subjectRef").lean();
  const submissions = req.user.role === "student" ? await Submission.find({ student: req.user._id, assessment: { $in: assessments.map((item) => item._id) } }).select("assessment status percentage attemptNumber").lean() : [];
  const assessmentSubjects = new Map(assessments.map((item) => [String(item._id), String(item.subjectRef)]));
  const metrics = new Map();
  for (const assessment of assessments) {
    const key = String(assessment.subjectRef);
    const row = metrics.get(key) || { assessmentCount: 0, completed: 0, graded: 0, score: 0 };
    row.assessmentCount += 1;
    metrics.set(key, row);
  }
  for (const submission of latestAttempts(submissions.filter((item) => ["submitted", "graded"].includes(item.status)))) {
    const row = metrics.get(assessmentSubjects.get(String(submission.assessment)));
    if (!row) continue;
    row.completed += 1;
  }
  for (const submission of latestAttempts(submissions.filter((item) => item.status === "graded"))) {
    const row = metrics.get(assessmentSubjects.get(String(submission.assessment)));
    if (row) { row.graded += 1; row.score += Number(submission.percentage || 0); }
  }
  res.json(subjects.map((subject) => {
    const row = metrics.get(String(subject._id));
    return { ...subject, studentCount: subject.students.length, assessmentCount: row?.assessmentCount || 0, completedAssessments: row?.completed || 0, averageScore: row?.graded ? Math.round(row.score / row.graded) : null };
  }));
}
async function addStudent(req, res) {
  const student = await User.findOne({ _id: req.body.studentId, role: "student" }).select("name email studentNumber");
  if (!student) return res.status(404).json({ message: "Student account not found." });
  const previous = await Subject.findOneAndUpdate({ _id: req.params.id, teacher: req.user._id }, { $addToSet: { students: student._id } }, { returnDocument: 'before' });
  if (!previous) return res.status(404).json({ message: "Subject not found." });
  if (!previous.students.some((id) => String(id) === String(student._id))) await notifySubjectMembership(previous, student._id, "assigned");
  const subject = await Subject.findById(previous._id).populate("students", "name email studentNumber");
  subject.students = sortStudents(subject.students);
  res.json(subject);
}
async function listStudents(req,res){res.json(sortStudents(await User.find({role:"student"}).select("name firstName lastName email studentNumber")))}
async function removeStudent(req, res) {
  const previous = await Subject.findOneAndUpdate({ _id: req.params.id, teacher: req.user._id }, { $pull: { students: req.params.studentId } }, { returnDocument: 'before' });
  if (!previous) return res.status(404).json({ message: "Subject not found." });
  if (previous.students.some((id) => String(id) === String(req.params.studentId))) await notifySubjectMembership(previous, req.params.studentId, "removed");
  const subject = await Subject.findById(previous._id).populate("students", "name email studentNumber");
  subject.students = sortStudents(subject.students);
  res.json(subject);
}
async function createSubject(req,res){const v=normalize(req.body);if(!v.name||!v.code)return res.status(400).json({message:"Subject name and subject code are required."});try{res.status(201).json(await Subject.create({...v,teacher:req.user._id}))}catch(e){if(e.code===11000)return res.status(400).json({message:"A subject with this name or code already exists."});throw e}}
async function updateSubject(req,res){const s=await Subject.findOne({_id:req.params.id,teacher:req.user._id});if(!s)return res.status(404).json({message:"Subject not found."});const v=normalize(req.body);if(!v.name||!v.code)return res.status(400).json({message:"Subject name and subject code are required."});try{const old=s.name;Object.assign(s,v);await s.save();if(old!==s.name)await Assessment.updateMany({subjectRef:s._id},{subject:s.name});res.json(s)}catch(e){if(e.code===11000)return res.status(400).json({message:"A subject with this name or code already exists."});throw e}}
async function archiveSubject(req,res){const s=await Subject.findOneAndUpdate({_id:req.params.id,teacher:req.user._id},{archived:true},{returnDocument: 'after'});if(!s)return res.status(404).json({message:"Subject not found."});res.json(s)}
async function deleteSubject(req,res){const s=await Subject.findOne({_id:req.params.id,teacher:req.user._id});if(!s)return res.status(404).json({message:"Subject not found."});if(await Assessment.exists({subjectRef:s._id}))return res.status(400).json({message:"Subject has assessments and cannot be deleted."});if(await QuizGame.exists({subjectRef:s._id}))return res.status(400).json({message:"Subject has quiz games and cannot be deleted."});await s.deleteOne();res.json({message:"Subject deleted."})}
async function subjectDetails(req, res) {
  const subject = await allowed(req);
  if (!subject) return res.status(404).json({ message: "Subject not found." });
  const isStudent = req.user.role === "student";
  const populated = await Subject.findById(subject._id).populate("students", "name firstName lastName email studentNumber deletedAt");
  const filter = { subjectRef: subject._id, ...(isStudent ? { status: { $in: [...visibleStatuses, "archived"] } } : { teacher: req.user._id }) };
  const allAssessments = await Assessment.find(filter).select(`${assessmentFields} dueDate questions createdAt startDate endDate reopening`)
    .sort({ dueDate: -1, createdAt: -1 }).lean();
  const allSubmissions = await Submission.find({ assessment: { $in: allAssessments.map((item) => item._id) },
    ...(isStudent && { student: req.user._id }) }).select(`${gradeFields} percentage finalPercentage`)
    .populate("student", "name email studentNumber").sort({ createdAt: -1 }).lean();
  const roster = populated.students.filter(Boolean).map((student) => student.toObject());
  const gradeRoster = isStudent ? roster.filter((student) => id(student) === id(req.user)) : roster;
  const book = gradebookData({ _id: subject._id, name: subject.name, students: gradeRoster }, allAssessments, allSubmissions);
  const grades = new Map(book.rows.map((row) => [row._id, row.totals]));
  const students = sortStudents(roster.map((student) => ({ ...student, averageScore: grades.get(id(student))?.percentage ?? null })));
  const assessments = isStudent ? allAssessments.filter((item) => item.status !== "archived") : allAssessments;
  const visible = new Set(assessments.map(id));
  const submissions = allSubmissions.filter((item) => visible.has(id(item.assessment)));
  const feedback = isStudent ? await Feedback.find({ student: req.user._id, assessment: { $in: assessments.map((item) => item._id) } })
    .populate("assessment", "title").sort({ createdAt: -1 }) : [];
  res.json({
    subject, directStudentIds: roster.map(id), students,
    assessments: assessments.map((item) => ({ ...item, lifecycleStatus: lifecycleStatus(item),
      ...(isStudent && studentAssessmentStatus(item, submissions.filter((row) => id(row.assessment) === id(item)))),
    })),
    submissions: submissions.map(({ answers, ...item }) => ({ ...item, answers: answers?.map(({ pointsPossible }) => ({ pointsPossible })) })), feedback,
    summary: { studentCount: students.length, assessmentCount: assessments.length,
      completedCount: latestAttempts(submissions.filter((item) => ["submitted", "graded"].includes(item.status))).length,
      averageScore: book.summary.average, ...(isStudent && { grade: grades.get(id(req.user)) || null }) },
  });
}
module.exports={listSubjects,createSubject,updateSubject,archiveSubject,deleteSubject,addStudent,removeStudent,listStudents,subjectDetails};
