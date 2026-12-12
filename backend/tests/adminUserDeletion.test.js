const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const router = require("../routes/adminRoutes");
const errorHandler = require("../middleware/errorHandler");
const { signSession } = require("../services/authSession");
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const Otp = require("../models/Otp");
const PendingAuth = require("../models/PendingAuth");
const RevokedToken = require("../models/RevokedToken");
const Subject = require("../models/Subject");
const Class = require("../models/Class");
const Student = require("../models/Student");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const QuizGame = require("../models/QuizGame");
const QuizGameAttempt = require("../models/QuizGameAttempt");
const Report = require("../models/Report");
const Notification = require("../models/Notification");

const testPassword = "synthetic-password";
const testHash = bcrypt.hashSync(testPassword, 4);

function account(role) {
  return {
    _id: new mongoose.Types.ObjectId(), name: `Synthetic ${role}`, firstName: "Synthetic", lastName: role,
    email: `${role}@example.invalid`, password: testHash, role, isActive: true, studentNumber: "TEST-001",
  };
}

test("administrator User Management HTTP routes with isolated database fixtures", async (t) => {
  const app = express();
  const assertionErrors = [];
  app.use(express.json());
  app.use("/api/admin", router);
  app.use("/api/auth", require("../routes/authRoutes"));
  app.use((error, req, res, next) => {
    if (error.code === "ERR_ASSERTION") assertionErrors.push(error);
    next(error);
  });
  app.use(errorHandler);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.on("error", reject);
  });
  t.after(() => server.close());

  const admin = account("admin");
  const target = account("student");
  const teacher = account("teacher");
  const disabled = { ...account("admin"), isActive: false };
  const id = String(target._id);
  const client = new mongoose.mongo.MongoClient("mongodb://127.0.0.1:27017");
  const session = client.startSession();
  t.after(() => client.close());

  async function request(method, suffix, actor = admin, body) {
    return apiRequest(method, "/api/admin/users" + suffix, actor, body);
  }

  async function apiRequest(method, url, actor, body) {
    const headers = { "Content-Type": "application/json" };
    if (actor) headers.Authorization = `Bearer ${signSession(actor)}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (assertionErrors.length) throw assertionErrors.shift();
    return [response.status, await response.json()];
  }

  function fixtures(subtest, { failAudit, unsupported, actorChanged, extra = [] } = {}) {
    const users = new Map([admin, target, teacher, disabled, ...extra].map((user) => [String(user._id), { ...user }]));
    const audit = [{ actor: target._id, action: "login", details: target.email, ipAddress: "192.0.2.1" },
      { actor: admin._id, action: "create_user", details: "Created " + target.email }];
    const credentials = [id, id];
    const row = (fields) => ({ _id: new mongoose.Types.ObjectId(), ...fields });
    const subject = row({ teacher: teacher._id, students: [target._id] });
    const classItem = row({ teacher: teacher._id, students: [target._id] });
    const assessment = row({ teacher: teacher._id, subjectRef: subject._id, title: "Synthetic assessment", status: "published",
      versionHistory: [{ changedBy: target._id }] });
    const submission = row({ student: target._id, assessment: assessment._id, gradedBy: teacher._id, finalScore: 18, status: "graded",
      answers: [{ plagiarismReport: { matchingStudent: target._id, matchingStudentName: target.name, similarityPercentage: 75 } },
        { plagiarismReport: { matchingStudent: teacher._id, matchingStudentName: teacher.name, similarityPercentage: 30 } }] });
    const game = row({ teacher: teacher._id, subjectRef: subject._id, title: "Synthetic quiz", status: "completed" });
    const attempt = row({ student: target._id, quizGame: game._id, score: 900, status: "completed" });
    const studentProfile = row({ user: target._id, section: "Section 1", guardianName: "Synthetic guardian" });
    const exports = [row({ teacher: teacher._id, rosterStudentIds: [target._id] }),
      row({ teacher: teacher._id, fileName: "assessment-" + assessment._id + "-synthetic.xlsx" }),
      row({ teacher: teacher._id, rosterStudentIds: [teacher._id] })];
    const notices = [row({ student: target._id, title: "Synthetic notification" })];
    const mutableRows = [studentProfile, ...exports, ...submission.answers.map((answer) => answer.plagiarismReport)];
    function inIds(value, list) { return list.some((item) => String(item) === String(value)); }
    function hasAccount(row, filter) { return row && (!filter.deletedAt || !row.deletedAt); }
    const mock = subtest.mock;
    const transaction = mock.method(User.db, "transaction", async (work) => {
      if (unsupported) throw Object.assign(new Error("standalone"), { code: 20 });
      const previousUsers = new Map([...users].map(([key, value]) => [key, { ...value }]));
      const previousCredentials = [...credentials];
      const previousAudit = audit.map((entry) => ({ ...entry }));
      const previousNotices = [...notices];
      const previousRows = mutableRows.map((entry) => ({ ...entry }));
      try {
        return await work(session);
      } catch (error) {
        users.clear();
        for (const [key, row] of previousUsers) users.set(key, row);
        credentials.splice(0, credentials.length, ...previousCredentials);
        audit.splice(0, audit.length, ...previousAudit);
        notices.splice(0, notices.length, ...previousNotices);
        mutableRows.forEach((entry, index) => {
          for (const key of Object.keys(entry)) delete entry[key];
          Object.assign(entry, previousRows[index]);
        });
        throw error;
      }
    });
    mock.method(RevokedToken.collection, "findOne", async () => null);
    mock.method(User.collection, "findOne", async (filter) => {
      const result = filter.email ? [...users.values()].find((user) => user.email === filter.email) : users.get(String(filter._id));
      return hasAccount(result, filter) ? result : null;
    });
    mock.method(User.collection, "find", (filter, { projection }) => ({
      toArray: async () => [...users.values()].filter((user) => hasAccount(user, filter)
        && (!filter._id?.$in || inIds(user._id, filter._id.$in))).map((row) => {
        const { password, ...visible } = row;
        return projection?.password === 0 ? visible : { password, ...visible };
      }),
    }));
    mock.method(User.collection, "updateOne", async (filter, update, options) => {
      const row = users.get(String(filter._id));
      if (!hasAccount(row, filter)) return { matchedCount: 0 };
      if (options?.session) {
        assert.equal(options.session, session);
        assert.equal(String(filter._id), String(admin._id));
        assert.equal(filter.role, "admin");
        assert.deepEqual(filter.$or, [{ isActive: true }, { isActive: { $exists: false } }]);
        if (actorChanged) return { matchedCount: 0 };
      }
      Object.assign(row, update.$set);
      return { matchedCount: 1 };
    });
    mock.method(User.collection, "replaceOne", async (filter, replacement, options) => {
      assert.equal(options.session, session);
      if (!hasAccount(users.get(String(filter._id)), filter)) return { matchedCount: 0 };
      users.set(String(filter._id), { ...replacement, _id: filter._id });
      return { matchedCount: 1 };
    });
    for (const model of [Otp, PendingAuth]) {
      mock.method(model.collection, "deleteMany", async ({ user }, options) => {
        assert.equal(options.session, session);
        if (String(user) === id) credentials.pop();
        return { deletedCount: 1 };
      });
    }
    mock.method(Notification.collection, "deleteMany", async ({ student }, options) => {
      assert.equal(options.session, session);
      if (String(student) === id) notices.length = 0;
      return { deletedCount: 1 };
    });
    mock.method(Student.collection, "updateMany", async (filter, update, options) => {
      assert.equal(options.session, session);
      if (String(filter.user) === id && update.$unset.guardianName) delete studentProfile.guardianName;
      return { matchedCount: 1 };
    });
    mock.method(Submission.collection, "updateMany", async (_filter, update, options) => {
      assert.equal(options.session, session);
      const studentId = options.arrayFilters[0]["answer.plagiarismReport.matchingStudent"];
      for (const { plagiarismReport: report } of submission.answers) {
        if (String(report.matchingStudent) === String(studentId)) report.matchingStudentName = update.$set["answers.$[answer].plagiarismReport.matchingStudentName"];
      }
      return { matchedCount: 1 };
    });
    mock.method(AuditLog.collection, "updateMany", async (filter, update, options) => {
      assert.equal(options.session, session);
      for (const entry of audit) {
        if (filter.actor && String(entry.actor) !== String(filter.actor)) continue;
        if (filter.action && (entry.action !== filter.action || entry.details !== filter.details)) continue;
        for (const key of Object.keys(update.$unset || {})) delete entry[key];
        Object.assign(entry, update.$set);
      }
      return { matchedCount: 1 };
    });
    mock.method(AuditLog.collection, "insertOne", async (entry, options) => {
      if (entry.action === "delete_user") assert.equal(options.session, session);
      if (failAudit) throw new Error("private database failure");
      audit.push(entry);
      return { insertedId: entry._id };
    });
    mock.method(Subject.collection, "distinct", async (_field, filter, options) => {
      assert.equal(options.session, session);
      return inIds(filter.students, subject.students) ? [subject._id] : [];
    });
    mock.method(Assessment.collection, "distinct", async (_field, filter, options) => {
      assert.equal(options.session, session);
      return inIds(assessment.subjectRef, filter.subjectRef.$in) ? [assessment._id] : [];
    });
    mock.method(Submission.collection, "distinct", async (_field, filter, options) => {
      assert.equal(options.session, session);
      return String(filter.student) === id ? [assessment._id] : [];
    });
    mock.method(Report.collection, "find", (filter, options) => {
      assert.equal(options.session, session);
      return { toArray: async () => exports.filter((report) => filter.$or.some((match) => (
        (match.teacher && String(match.teacher) === String(report.teacher))
        || (match.rosterStudentIds && report.rosterStudentIds && inIds(match.rosterStudentIds, report.rosterStudentIds))
        || (!report.rosterStudentIds && match.fileName?.$in.some((pattern) => pattern.test(report.fileName)))
      ))) };
    });
    mock.method(Report.collection, "updateMany", async ({ _id }, update, options) => {
      assert.equal(options.session, session);
      for (const report of exports) if (inIds(report._id, _id.$in)) Object.assign(report, update.$set);
      return { matchedCount: 1 };
    });
    for (const [model, record] of [[Class, classItem], [Subject, subject], [Assessment, assessment], [Submission, submission], [QuizGame, game], [QuizGameAttempt, attempt]]) {
      mock.method(model.collection, "findOne", async (filter) => String(filter._id) === String(record._id) ? record : null);
    }
    return { users, audit, transaction, credentials, classItem, subject, assessment, submission, game, attempt, studentProfile, notices, exports };
  }

  await t.test("permanently deletes personal data and preserves linked records under an anonymous reference", async (subtest) => {
    const { audit, users, credentials, classItem, subject, assessment, submission, game, attempt, studentProfile, notices, exports } = fixtures(subtest);
    const cachedAccount = await User.findById(target._id);
    assert.deepEqual(await request("DELETE", `/${id}`), [200, { message: "User deleted." }]);
    const retained = users.get(id);
    assert.equal(retained.name, "Deleted account");
    assert.equal(retained.role, "deleted");
    assert.equal(retained.isActive, false);
    assert.ok(retained.deletedAt instanceof Date);
    assert.match(retained.email, /@deleted\.invalid$/);
    for (const field of ["password", "firstName", "lastName", "studentNumber", "profileImage"]) assert.ok(!retained[field]);
    assert.deepEqual(credentials, []);
    assert.deepEqual(notices, []);
    assert.equal(studentProfile.guardianName, undefined);
    assert.equal(studentProfile.section, "Section 1");
    assert.equal(audit[0].details, undefined);
    assert.equal(audit[0].ipAddress, undefined);
    assert.equal(audit[0].action, "login");
    assert.equal(String(audit[0].actor), id);
    assert.equal(audit[1].details, "Created user " + id);
    assert.equal(String(audit[2].actor), String(admin._id));
    assert.equal(audit[2].action, "delete_user");
    assert.equal(audit[2].details, "Deleted user " + id);
    assert.equal(audit[2].ipAddress, undefined);
    assert.equal((await Class.findById(classItem._id).populate("students"))?.students[0].name, "Deleted account");
    assert.equal((await Subject.findById(subject._id).populate("students"))?.students[0].name, "Deleted account");
    assert.equal((await Assessment.findById(assessment._id).populate("versionHistory.changedBy")).versionHistory[0].changedBy.name, "Deleted account");
    const saved = await Submission.findById(submission._id).populate("student");
    assert.equal(saved.student.name, "Deleted account");
    assert.equal(saved.finalScore, 18);
    assert.deepEqual(saved.answers.map((answer) => answer.plagiarismReport.matchingStudentName), ["Deleted account", teacher.name]);
    assert.equal((await QuizGame.findById(game._id)).status, "completed");
    const played = await QuizGameAttempt.findById(attempt._id).populate("student");
    assert.equal(played.student.name, "Deleted account");
    assert.equal(played.score, 900);
    assert.ok(exports[0].invalidatedAt && exports[1].invalidatedAt);
    assert.equal(exports[2].invalidatedAt, undefined);
    cachedAccount.email = "stale@example.invalid";
    await assert.rejects(cachedAccount.save(), { name: "DocumentNotFoundError" });
    assert.equal((await request("PUT", `/${id}`, admin, { isActive: true }))[0], 404);
    assert.equal((await apiRequest("GET", "/api/auth/me", target))[0], 401);
    assert.equal((await apiRequest("POST", "/api/auth/login", null, { email: target.email, password: testPassword }))[0], 401);
    assert.equal((await apiRequest("POST", "/api/auth/login", null, { email: retained.email, password: testPassword }))[0], 401);
    const [status, list] = await request("GET", "");
    assert.equal(status, 200);
    assert.ok(!list.some((user) => user._id === id));
    assert.equal((await request("DELETE", `/${id}`))[0], 404);
    assert.equal(audit.length, 3);
  });

  await t.test("rejects missing authentication, non-admins, and disabled administrators", async (subtest) => {
    const { transaction } = fixtures(subtest);
    for (const [actor, status] of [[null, 401], [teacher, 403], [target, 403], [disabled, 401]]) {
      assert.equal((await request("DELETE", `/${id}`, actor))[0], status);
    }
    assert.equal(transaction.mock.callCount(), 0);
  });

  await t.test("rejects invalid IDs and self-deletion by the last active administrator", async (subtest) => {
    const { users, transaction } = fixtures(subtest);
    assert.equal((await request("DELETE", "/malformed-id"))[0], 400);
    const [status, data] = await request("DELETE", `/${String(admin._id).toUpperCase()}`);
    assert.equal(status, 409);
    assert.equal(data.code, "SELF_DELETE");
    assert.ok(users.has(String(admin._id)));
    assert.equal(transaction.mock.callCount(), 0);
  });

  await t.test("allows deleting another administrator while preserving the active requester", async (subtest) => {
    const other = account("admin");
    const { users } = fixtures(subtest, { extra: [other] });
    assert.equal((await request("DELETE", `/${other._id}`))[0], 200);
    assert.equal(users.get(String(other._id)).role, "deleted");
    assert.equal(users.get(String(admin._id)).isActive, true);
  });

  await t.test("a deleted teacher still resolves as the anonymous owner of academic records", async (subtest) => {
    const { classItem, subject, assessment, game } = fixtures(subtest);
    assert.equal((await request("DELETE", "/" + teacher._id))[0], 200);
    for (const [Model, record] of [[Class, classItem], [Subject, subject], [Assessment, assessment], [QuizGame, game]]) {
      const preserved = await Model.findById(record._id).populate("teacher");
      assert.equal(preserved.teacher.name, "Deleted account");
      assert.equal(String(preserved.teacher._id), String(teacher._id));
    }
    assert.equal((await apiRequest("GET", "/api/auth/me", teacher))[0], 401);
  });

  await t.test("invalidated exports and the account's public photo are removed after commit", async (subtest) => {
    const { users, exports } = fixtures(subtest);
    const photoName = "synthetic-delete-" + randomUUID() + ".png";
    const photo = path.resolve(__dirname, "../uploads/profile-photos", photoName);
    const report = path.resolve(__dirname, "../private/reports", "synthetic-delete-" + randomUUID() + ".pdf");
    for (const file of [photo, report]) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, "Synthetic deletion fixture");
      subtest.after(() => fs.unlink(file).catch((error) => { if (error.code !== "ENOENT") throw error; }));
    }
    users.get(id).profileImage = "/uploads/profile-photos/" + photoName;
    exports[0].filePath = report;
    assert.equal((await request("DELETE", "/" + id))[0], 200);
    await assert.rejects(fs.access(photo), { code: "ENOENT" });
    await assert.rejects(fs.access(report), { code: "ENOENT" });
    assert.ok(exports[0].invalidatedAt);
  });

  await t.test("requires the requester to still be an active administrator at the database write", async (subtest) => {
    const { users, audit } = fixtures(subtest, { actorChanged: true });
    assert.equal((await request("DELETE", `/${id}`))[0], 403);
    assert.ok(users.has(id));
    assert.equal(audit.length, 2);
  });

  await t.test("fails safely if the audit write fails or transactions are unavailable", async (subtest) => {
    await subtest.test("audit failure rolls back account and credential deletion", async (scenario) => {
      const { users, credentials, studentProfile, exports, audit } = fixtures(scenario, { failAudit: true });
      assert.deepEqual(await request("DELETE", `/${id}`), [500, { message: "Internal server error.", code: "INTERNAL_ERROR" }]);
      assert.equal(users.get(id).email, target.email);
      assert.equal(credentials.length, 2);
      assert.equal(studentProfile.guardianName, "Synthetic guardian");
      assert.equal(exports[0].invalidatedAt, undefined);
      assert.equal(audit[0].details, target.email);
    });
    await subtest.test("unsupported MongoDB topology returns a readable 503", async (scenario) => {
      const { users } = fixtures(scenario, { unsupported: true });
      const [status, data] = await request("DELETE", `/${id}`);
      assert.equal(status, 503);
      assert.equal(data.code, "DELETE_UNAVAILABLE");
      assert.equal(users.has(id), true);
    });
  });

  await t.test("existing Edit and Disable operations still persist", async (subtest) => {
    const { users, credentials, studentProfile, submission, attempt, classItem, exports } = fixtures(subtest);
    const [editStatus, updated] = await request("PUT", `/${id}`, admin, { firstName: "Edited" });
    assert.equal(editStatus, 200);
    assert.equal(updated.name, "Edited student");
    const [disableStatus, changed] = await request("PUT", `/${id}`, admin, { isActive: false });
    assert.equal(disableStatus, 200);
    assert.equal(changed.isActive, false);
    assert.equal(users.get(id).email, target.email);
    assert.equal(users.get(id).password, testHash);
    assert.equal(credentials.length, 2);
    assert.equal(studentProfile.guardianName, "Synthetic guardian");
    assert.equal(submission.finalScore, 18);
    assert.equal(attempt.score, 900);
    assert.equal(String(classItem.students[0]), id);
    assert.equal(exports[0].invalidatedAt, undefined);
    assert.equal((await apiRequest("POST", "/api/auth/login", null, { email: target.email, password: testPassword }))[0], 401);
    assert.equal((await apiRequest("GET", "/api/auth/me", target))[0], 401);
    assert.equal((await request("DELETE", `/${teacher._id}`, target))[0], 401);
  });
});
