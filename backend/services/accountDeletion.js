const { randomUUID } = require("node:crypto");
const User = require("../models/User");
const Subject = require("../models/Subject");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const Report = require("../models/Report");
const Student = require("../models/Student");
const Notification = require("../models/Notification");
const AuditLog = require("../models/AuditLog");
const Otp = require("../models/Otp");
const PendingAuth = require("../models/PendingAuth");
const { httpError } = require("../utils/subjectReference");
const { profilePhotoPath, reportFilePath, removeStoredFile } = require("../utils/storedFiles");

const existingAccount = { deletedAt: { $exists: false } };
const deletedName = "Deleted account";

async function invalidateReports(target, deletedAt, session) {
  const userId = target._id;
  const filters = [{ teacher: userId }, { student: userId }, { rosterStudentIds: userId }];
  // Older assessment exports record the assessment in the generated filename.
  if (target.role === "student") {
    const subjects = await Subject.distinct("_id", { students: userId }).session(session);
    const assessments = await Assessment.distinct("_id", { subjectRef: { $in: subjects } }).session(session);
    const submissions = await Submission.distinct("assessment", { student: userId }).session(session);
    const ids = [...new Set([...assessments, ...submissions].map(String))];
    if (ids.length) {
      filters.push({
        rosterStudentIds: { $exists: false },
        fileName: { $in: ids.map((id) => new RegExp("^assessment-" + id + "-")) },
      });
    }
  }
  const filter = { $or: filters, invalidatedAt: { $exists: false } };
  const reports = await Report.find(filter).select("filePath").session(session).lean();
  if (reports.length) {
    await Report.updateMany({ _id: { $in: reports.map((report) => report._id) } }, { $set: { invalidatedAt: deletedAt } }, { session });
  }
  return reports.map((report) => reportFilePath(report.filePath)).filter(Boolean);
}

async function permanentlyDeleteAccount(userId, actorId) {
  const files = await User.db.transaction(async (session) => {
    const target = await User.findOne({ _id: userId, ...existingAccount }).select("role email profileImage").session(session).lean();
    if (!target) throw httpError("User not found.", 404);

    // The requesting administrator must still be active when the deletion commits.
    const actor = await User.updateOne({
      _id: actorId, role: "admin", ...existingAccount,
      $or: [{ isActive: true }, { isActive: { $exists: false } }],
    }, { $inc: { __v: 1 } }, { session, timestamps: false });
    if (!actor.matchedCount) throw httpError("Your account is no longer an active administrator.", 403);

    const deletedAt = new Date();
    // Replace the full identity, retaining the key required by historical
    // records and their unique attempt and submission indexes.
    const replaced = await User.replaceOne({ _id: userId, ...existingAccount }, {
      name: deletedName, role: "deleted", isActive: false, deletedAt,
      email: randomUUID() + "@deleted.invalid",
    }, { session, timestamps: false, runValidators: true });
    if (!replaced.matchedCount) throw httpError("User not found.", 404);

    await Otp.deleteMany({ user: userId }, { session });
    await PendingAuth.deleteMany({ user: userId }, { session });
    await Notification.deleteMany({ student: userId }, { session });
    await Student.updateMany({ user: userId }, { $unset: { guardianName: 1 } }, { session, timestamps: false });
    await Submission.updateMany({ "answers.plagiarismReport.matchingStudent": userId },
      { $set: { "answers.$[answer].plagiarismReport.matchingStudentName": deletedName } },
      { arrayFilters: [{ "answer.plagiarismReport.matchingStudent": userId }], session, timestamps: false });
    await AuditLog.updateMany({ actor: userId }, { $unset: { details: 1, ipAddress: 1 } }, { session, timestamps: false });
    if (target.email) {
      await AuditLog.updateMany({ action: "create_user", details: "Created " + target.email },
        { $set: { details: "Created user " + userId } }, { session, timestamps: false });
    }
    const reportFiles = await invalidateReports(target, deletedAt, session);
    await AuditLog.create([{ actor: actorId, action: "delete_user", module: "admin", details: "Deleted user " + userId }], { session });
    return [profilePhotoPath(target.profileImage), ...reportFiles].filter(Boolean);
  });

  // Never remove files inside a transaction that MongoDB can retry or roll back.
  const cleanup = await Promise.allSettled([...new Set(files)].map(removeStoredFile));
  const cleanupPending = cleanup.some(({ status }) => status === "rejected");
  if (cleanupPending) console.warn("[Account deletion] Stored file cleanup incomplete", { userId: String(userId) });
  return { cleanupPending };
}

module.exports = { existingAccount, permanentlyDeleteAccount };
