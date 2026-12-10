const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");
const router = require("../routes/adminRoutes");
const errorHandler = require("../middleware/errorHandler");
const { signSession } = require("../services/authSession");
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const Otp = require("../models/Otp");
const PendingAuth = require("../models/PendingAuth");
const RevokedToken = require("../models/RevokedToken");

function account(role) {
  return {
    _id: new mongoose.Types.ObjectId(), name: `Synthetic ${role}`, firstName: "Synthetic", lastName: role,
    email: `${role}@example.invalid`, password: "synthetic-password-hash", role, isActive: true, studentNumber: "TEST-001",
  };
}

test("administrator User Management HTTP routes with isolated database fixtures", async (t) => {
  const app = express();
  const assertionErrors = [];
  app.use(express.json());
  app.use("/api/admin", router);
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
    const headers = { "Content-Type": "application/json" };
    if (actor) headers.Authorization = `Bearer ${signSession(actor)}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/users${suffix}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (assertionErrors.length) throw assertionErrors.shift();
    return [response.status, await response.json()];
  }

  function fixtures(subtest, { linkedModel, linkedPath, failAudit, unsupported, actorChanged, extra = [] } = {}) {
    const users = new Map([admin, target, teacher, disabled, ...extra].map((user) => [String(user._id), { ...user }]));
    const audit = [{ actor: target._id, action: "login" }];
    const credentials = [id, id];
    const mock = subtest.mock;
    const transaction = mock.method(User.db, "transaction", async (work) => {
      if (unsupported) throw Object.assign(new Error("standalone"), { code: 20 });
      const previousUsers = new Map([...users].map(([key, value]) => [key, { ...value }]));
      const previousCredentials = [...credentials];
      const previousAuditLength = audit.length;
      try {
        await work(session);
      } catch (error) {
        users.clear();
        for (const [key, row] of previousUsers) users.set(key, row);
        credentials.splice(0, credentials.length, ...previousCredentials);
        audit.length = previousAuditLength;
        throw error;
      }
    });
    mock.method(RevokedToken.collection, "findOne", async () => null);
    mock.method(User.collection, "findOne", async ({ _id }) => users.get(String(_id)) ?? null);
    mock.method(User.collection, "find", (_filter, { projection }) => ({
      toArray: async () => [...users.values()].map((row) => {
        const { password, ...visible } = row;
        return projection?.password === 0 ? visible : { password, ...visible };
      }),
    }));
    mock.method(User.collection, "updateOne", async (filter, update, options) => {
      const row = users.get(String(filter._id));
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
    mock.method(User.collection, "deleteOne", async ({ _id }, options) => {
      assert.equal(options.session, session);
      return { deletedCount: Number(users.delete(String(_id))) };
    });
    for (const model of [Otp, PendingAuth]) {
      mock.method(model.collection, "deleteMany", async ({ user }, options) => {
        assert.equal(options.session, session);
        if (String(user) === id) credentials.pop();
        return { deletedCount: 1 };
      });
    }
    mock.method(AuditLog.collection, "insertOne", async (entry, options) => {
      if (entry.action === "delete_user") assert.equal(options.session, session);
      if (failAudit) throw new Error("private database failure");
      audit.push(entry);
      return { insertedId: entry._id };
    });
    for (const name of ["Subject", "Class", "Student", "Assessment", "AssessmentSession", "Submission", "Feedback", "Question", "QuizGame", "QuizGameAttempt", "QuizGameQuestion", "Report", "Announcement", "Notification"]) {
      mock.method(mongoose.model(name).collection, "findOne", async (filter, options) => {
        assert.equal(options.session, session);
        const conditions = filter.$or || [filter];
        return name === linkedModel && conditions.some((clause) => String(clause[linkedPath]) === id) ? { _id: target._id } : null;
      });
    }
    return { users, audit, transaction, credentials };
  }

  await t.test("permanently deletes an eligible account, retains history, and refreshes the list", async (subtest) => {
    const { audit, users, credentials } = fixtures(subtest);
    assert.deepEqual(await request("DELETE", `/${id}`), [200, { message: "User deleted." }]);
    assert.equal(users.has(id), false);
    assert.deepEqual(credentials, []);
    assert.equal(audit[0].action, "login");
    assert.equal(String(audit[0].actor), id);
    assert.equal(String(audit[1].actor), String(admin._id));
    assert.equal(audit[1].action, "delete_user");
    assert.equal(audit[1].details, `Deleted user ${id}`);
    assert.equal(audit[1].ipAddress, undefined);
    const [status, list] = await request("GET", "");
    assert.equal(status, 200);
    assert.ok(!list.some((user) => user._id === id));
    assert.equal((await request("DELETE", `/${id}`))[0], 404);
    assert.equal(audit.length, 2);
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
    assert.equal(users.has(String(other._id)), false);
    assert.equal(users.get(String(admin._id)).isActive, true);
  });

  await t.test("requires the requester to still be an active administrator at the database write", async (subtest) => {
    const { users, audit } = fixtures(subtest, { actorChanged: true });
    assert.equal((await request("DELETE", `/${id}`))[0], 403);
    assert.ok(users.has(id));
    assert.equal(audit.length, 1);
  });

  for (const [linkedModel, linkedPath] of [
    ["Subject", "students"], ["Assessment", "versionHistory.changedBy"], ["AssessmentSession", "student"],
    ["Submission", "gradedBy"], ["Submission", "answers.plagiarismReport.matchingStudent"], ["Feedback", "student"],
    ["QuizGameQuestion", "createdBy"], ["Report", "student"], ["Notification", "student"],
  ]) {
    await t.test(`blocks deletion for ${linkedModel}.${linkedPath}`, async (subtest) => {
      const { users, audit } = fixtures(subtest, { linkedModel, linkedPath });
      const [status, data] = await request("DELETE", `/${id}`);
      assert.equal(status, 409);
      assert.equal(data.code, "USER_HAS_PROTECTED_RECORDS");
      assert.match(data.message, /Disable/);
      assert.ok(users.has(id));
      assert.equal(audit.length, 1);
    });
  }

  await t.test("fails safely if the audit write fails or transactions are unavailable", async (subtest) => {
    await subtest.test("audit failure rolls back account and credential deletion", async (scenario) => {
      const { users, credentials } = fixtures(scenario, { failAudit: true });
      assert.deepEqual(await request("DELETE", `/${id}`), [500, { message: "Internal server error.", code: "INTERNAL_ERROR" }]);
      assert.equal(users.has(id), true);
      assert.equal(credentials.length, 2);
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
    fixtures(subtest);
    const [editStatus, updated] = await request("PUT", `/${id}`, admin, { firstName: "Edited" });
    assert.equal(editStatus, 200);
    assert.equal(updated.name, "Edited student");
    const [disableStatus, changed] = await request("PUT", `/${id}`, admin, { isActive: false });
    assert.equal(disableStatus, 200);
    assert.equal(changed.isActive, false);
    assert.equal((await request("DELETE", `/${teacher._id}`, target))[0], 401);
  });
});
