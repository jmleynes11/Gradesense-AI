const mongoose = require("mongoose");
const User = require("../models/User");
const Assessment = require("../models/Assessment");
const AssessmentSession = require("../models/AssessmentSession");
const Submission = require("../models/Submission");
const Subject = require("../models/Subject");
const Class = require("../models/Class");
const Student = require("../models/Student");
const Question = require("../models/Question");
const QuizGame = require("../models/QuizGame");
const QuizGameAttempt = require("../models/QuizGameAttempt");
const QuizGameQuestion = require("../models/QuizGameQuestion");
const Feedback = require("../models/Feedback");
const Report = require("../models/Report");
const Announcement = require("../models/Announcement");
const Notification = require("../models/Notification");
const AuditLog = require("../models/AuditLog");
const Otp = require("../models/Otp");
const PendingAuth = require("../models/PendingAuth");
const logAction = require("../utils/audit");
const { verifyConfiguration } = require("../services/openaiService");
const { validEmail } = require("../utils/emailVerification");

async function dashboard(req, res) {
  const [totalTeachers, totalStudents, totalUsers, totalAssessments, totalSubjects, totalQuizGames, totalSubmissions] = await Promise.all([
    User.countDocuments({ role: "teacher" }), User.countDocuments({ role: "student" }), User.countDocuments(),
    Assessment.countDocuments(), Subject.countDocuments(), QuizGame.countDocuments(), Submission.countDocuments(),
  ]);
  res.json({ totalTeachers, totalStudents, totalUsers, totalAssessments, totalSubjects, totalQuizGames, totalSubmissions });
}
async function users(req, res) {
  res.json(await User.find().select("-password").sort({ name: 1 }));
}

async function createUser(req, res) {
  const { password, role, subject, studentNumber, isActive = true } = req.body;
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const firstName = typeof req.body.firstName === "string" ? req.body.firstName.trim() : "";
  const lastName = typeof req.body.lastName === "string" ? req.body.lastName.trim() : "";
  if (!firstName || !lastName || !email || !password || !role) return res.status(400).json({ message: "First name, last name, email, password, and role are required" });
  if (!["admin", "teacher", "student"].includes(role)) return res.status(400).json({ message: "Invalid user role" });
  if (!validEmail(email)) return res.status(400).json({ message: "Enter a valid email address." });
  if (typeof password !== "string" || password.length < 8) return res.status(400).json({ message: "Password must be at least 8 characters." });
  if (role === "student" && !String(studentNumber || "").trim()) {
    return res.status(400).json({ message: "Student Number is required for student accounts" });
  }

  const exists = await User.findOne({ email });
  if (exists) return res.status(400).json({ message: "Email already exists" });

  const user = await User.create({ firstName, lastName, email, password, role, subject, studentNumber: role === "student" ? String(studentNumber).trim() : "", isActive });
  await logAction(req, "create_user", "admin", `Created ${email}`);
  res.status(201).json({
    _id: user._id,
    name: user.name,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    subject: user.subject,
    studentNumber: user.studentNumber,
    isActive: user.isActive
  });
}

async function updateUser(req, res) {
  const allowed = ["firstName", "lastName", "email", "role", "subject", "studentNumber", "isActive"];
  const updates = {};
  allowed.forEach((key) => {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  });
  for (const key of ["firstName", "lastName"]) {
    if (updates[key] !== undefined) {
      if (typeof updates[key] !== "string" || !updates[key].trim()) return res.status(400).json({ message: "First name and last name are required." });
      updates[key] = updates[key].trim();
    }
  }

  const user = await User.findById(req.params.id).select("+password");
  if (!user) return res.status(404).json({ message: "User not found" });
  if (updates.email !== undefined) {
    if (typeof updates.email !== "string" || !validEmail(updates.email.trim())) return res.status(400).json({ message: "Enter a valid email address." });
    updates.email = updates.email.trim().toLowerCase();
  }
  if (req.body.password !== undefined && (typeof req.body.password !== "string" || req.body.password.length < 8)) return res.status(400).json({ message: "Password must be at least 8 characters." });

  const nextRole = updates.role === undefined ? user.role : updates.role;
  const nextStudentNumber = updates.studentNumber === undefined ? user.studentNumber : updates.studentNumber;
  if (!["admin", "teacher", "student"].includes(nextRole)) return res.status(400).json({ message: "Invalid user role" });
  if (nextRole === "student" && !String(nextStudentNumber || "").trim()) {
    return res.status(400).json({ message: "Student Number is required for student accounts" });
  }
  if (nextRole !== "student") updates.studentNumber = "";
  if (updates.studentNumber !== undefined) updates.studentNumber = String(updates.studentNumber).trim();

  Object.assign(user, updates);
  if (req.body.password) user.password = req.body.password;
  await user.save();

  await logAction(req, "update_user", "admin", `Updated ${req.params.id}`);
  res.json({
    _id: user._id,
    name: user.name,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    subject: user.subject,
    studentNumber: user.studentNumber,
    isActive: user.isActive
  });
}

async function hasUserReferences(userId, session) {
  const references = [
    [Subject, ["teacher", "students"]],
    [Class, ["teacher", "students"]],
    [Student, ["user"]],
    [Assessment, ["teacher", "versionHistory.changedBy"]],
    [AssessmentSession, ["student"]],
    [Submission, ["student", "gradedBy", "modifiedBy", "answers.plagiarismReport.matchingStudent"]],
    [Feedback, ["student"]],
    [Question, ["teacher"]],
    [QuizGame, ["teacher"]],
    [QuizGameAttempt, ["student"]],
    [QuizGameQuestion, ["createdBy"]],
    [Report, ["teacher", "student"]],
    [Announcement, ["teacher", "students"]],
    [Notification, ["student"]],
  ];
  // Run sequentially because MongoDB does not support parallel operations in a transaction.
  for (const [model, fields] of references) {
    const [field] = fields;
    const filter = fields.length === 1 ? { [field]: userId } : { $or: fields.map((path) => ({ [path]: userId })) };
    if (await model.exists(filter).session(session)) return true;
  }
  return false;
}

async function deleteUser(req, res) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid user ID.", code: "INVALID_ID" });
  }
  const userId = new mongoose.Types.ObjectId(req.params.id);
  if (userId.equals(req.user._id)) {
    return res.status(409).json({ message: "You cannot delete your own administrator account.", code: "SELF_DELETE" });
  }

  try {
    await User.db.transaction(async (session) => {
      const target = await User.exists({ _id: userId }).session(session);
      if (!target) throw Object.assign(new Error("User not found."), { status: 404 });
      if (await hasUserReferences(userId, session)) {
        throw Object.assign(new Error("This account is linked to academic or activity records. Use Disable to preserve those records."), {
          status: 409, code: "USER_HAS_PROTECTED_RECORDS",
        });
      }

      // Lock the active administrator who is making the request. They must remain
      // eligible at commit, even if two administrators try to delete each other.
      const actor = await User.updateOne({
        _id: req.user._id,
        role: "admin",
        $or: [{ isActive: true }, { isActive: { $exists: false } }],
      }, { $inc: { __v: 1 } }, { session, timestamps: false });
      if (!actor.matchedCount) {
        throw Object.assign(new Error("Your account is no longer an active administrator."), { status: 403 });
      }

      const deletion = await User.deleteOne({ _id: userId }, { session });
      if (!deletion.deletedCount) throw Object.assign(new Error("User not found."), { status: 404 });
      await Otp.deleteMany({ user: userId }, { session });
      await PendingAuth.deleteMany({ user: userId }, { session });
      // Preserve earlier audit events and identify the deleted account by ID only.
      await AuditLog.create([{ actor: req.user._id, action: "delete_user", module: "admin", details: `Deleted user ${userId}` }], { session });
    });
  } catch (error) {
    if (error.code === 20) {
      return res.status(503).json({ message: "Account deletion requires a MongoDB deployment that supports transactions.", code: "DELETE_UNAVAILABLE" });
    }
    throw error;
  }
  res.json({ message: "User deleted." });
}

async function monitoring(req, res) {
  res.json({
    loginActivity: await AuditLog.find({ action: "login" }).sort({ createdAt: -1 }).limit(20).populate("actor", "name email"),
    totalAssessmentsCreated: await Assessment.countDocuments(),
    totalSubmissions: await Submission.countDocuments()
  });
}

async function aiDiagnostic(req, res) {
  res.json(await verifyConfiguration());
}

async function logs(req, res) {
  res.json(await AuditLog.find().sort({ createdAt: -1 }).limit(100).populate("actor", "name email role"));
}

async function backup(req, res) {
  res.json({ message: "Mock backup completed", createdAt: new Date() });
}

async function restore(req, res) {
  res.json({ message: "Mock restore completed", createdAt: new Date() });
}

module.exports = { dashboard, users, createUser, updateUser, deleteUser, monitoring, aiDiagnostic, logs, backup, restore };
