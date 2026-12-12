const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");
const Assessment = require("../models/Assessment");
const Submission = require("../models/Submission");
const Report = require("../models/Report");
const { signSession } = require("../services/authSession");
const { verifySessionToken } = require("../services/sessionRevocation");
const { initNotifications } = require("../services/notificationService");

const owner = "507f1f77bcf86cd799439011";
const foreign = "507f1f77bcf86cd799439012";
const student = "507f1f77bcf86cd799439013";
const assessmentId = "507f1f77bcf86cd799439014";
const reportId = "507f1f77bcf86cd799439015";
let revoked, reports, photos, files, server, base;
function query(value) {
  const result = { then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
  for (const method of ["select", "populate", "lean", "sort"]) result[method] = () => result;
  return result;
}
const headers = (token) => token ? { Authorization: `Bearer ${token}` } : {};
const get = (url, token, options) => fetch(`${base}${url}`, { ...options, headers: headers(token) });
const account = (id) => ({ _id: id, role: id === student ? "student" : "teacher", isActive: true, name: "Synthetic test account" });

beforeEach(async () => {
  // No dotenv, database connection, background workers, or existing report reads.
  revoked = new Map(); reports = new Map(); photos = new Set(); files = [];
  mock.method(RevokedToken, "exists", async ({ _id }) => revoked.has(_id) ? { _id } : null);
  mock.method(RevokedToken, "updateOne", async (filter, update, options) => {
    assert.equal(options.upsert, true);
    if (!revoked.has(filter._id)) revoked.set(filter._id, { _id: filter._id, ...update.$setOnInsert });
    return { acknowledged: true };
  });
  mock.method(User, "findById", (id) => query([owner, foreign, student].includes(id) ? account(id) : null));
  mock.method(User, "exists", async (filter) => photos.has(filter.profileImage) ? { _id: owner } : null);
  mock.method(Assessment, "findOne", (filter) => query(filter._id === assessmentId && String(filter.teacher) === owner
    ? { _id: assessmentId, title: "Synthetic assessment", subject: "Synthetic subject", subjectRef: { students: [] }, totalPoints: 10 } : null));
  mock.method(Submission, "find", () => query([]));
  mock.method(Report, "create", async (fields) => {
    files.push(fields.filePath);
    const report = { _id: reportId, ...fields }; reports.set(reportId, report); return report;
  });
  mock.method(Report, "findOne", (filter) => {
    const report = reports.get(filter._id);
    return query(report && !report.invalidatedAt && report.teacher === String(filter.teacher) ? report : null);
  });
  const app = express();
  app.use(express.json());
  app.use("/uploads", require("../routes/publicUploadRoutes"));
  app.use("/api/auth", require("../routes/authRoutes"));
  app.use("/api/reports", require("../routes/reportRoutes"));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status || 500).json({ message: "Request failed" });
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  mock.restoreAll();
  await Promise.all(files.map((file) => fs.unlink(file)));
});

test("copied bearer token returns 401 after successful logout; other sessions remain valid", async () => {
  const token = signSession(account(owner));
  const otherSession = signSession(account(owner));
  const claims = jwt.decode(token);
  assert.equal(claims.exp - claims.iat, 7 * 24 * 60 * 60);
  assert.equal((await get("/api/auth/me", token)).status, 200);
  const logout = await get("/api/auth/logout", token, { method: "POST" });
  assert.equal(logout.status, 200);
  assert.equal((await logout.json()).message, "Logged out");
  assert.equal((await get("/api/auth/me", token)).status, 401);
  assert.equal((await get("/api/reports/pdf?assessmentId=" + assessmentId, token)).status, 401);
  assert.equal((await get("/api/auth/me", otherSession)).status, 200);
  const digest = createHash("sha256").update(token).digest("hex");
  assert.equal(revoked.size, 1);
  assert.deepEqual(revoked.get(digest), { _id: digest, expiresAt: new Date(claims.exp * 1000) });
  assert.equal(JSON.stringify([...revoked.values()]).includes(token), false);
  assert.deepEqual(RevokedToken.schema.indexes(), [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]]);
  // A fresh service instance still consults the persisted revocation store.
  const servicePath = require.resolve("../services/sessionRevocation");
  delete require.cache[servicePath];
  await assert.rejects(require(servicePath).verifySessionToken(token), /Session revoked/);
});

test("legacy JWT without jti is revoked; failed writes do not report successful logout", async () => {
  const token = jwt.sign({ id: owner, role: "teacher" }, process.env.JWT_SECRET || "dev_secret", { expiresIn: "7d" });
  RevokedToken.updateOne.mock.mockImplementation(async () => { throw new Error("Storage unavailable"); });
  assert.equal((await get("/api/auth/logout", token, { method: "POST" })).status, 500);
  assert.equal((await get("/api/auth/me", token)).status, 200);
  RevokedToken.updateOne.mock.restore();
  mock.method(RevokedToken, "updateOne", async ({ _id }, update) => revoked.set(_id, update.$setOnInsert));
  assert.equal((await get("/api/auth/logout", token, { method: "POST" })).status, 200);
  assert.equal((await get("/api/auth/me", token)).status, 401);
});

test("expired and pending tokens fail; revocation lookup failure denies access", async () => {
  const secret = process.env.JWT_SECRET || "dev_secret";
  for (const token of [jwt.sign({ id: owner }, secret, { expiresIn: -1 }), jwt.sign({ id: owner, stage: "otp_pending" }, secret)]) {
    assert.equal((await get("/api/auth/me", token)).status, 401);
  }
  RevokedToken.exists.mock.mockImplementation(async () => { throw new Error("Storage unavailable"); });
  await assert.rejects(verifySessionToken(signSession(account(owner))), /Storage unavailable/);
  assert.equal((await get("/api/auth/me", signSession(account(owner)))).status, 401);
});

test("logged-out token also fails notification socket authentication", async () => {
  const token = signSession(account(student));
  let guard;
  initNotifications({ use(fn) { guard = fn; }, on() {} });
  const authenticate = () => new Promise((resolve) => guard({ handshake: { auth: { token } }, data: {} }, resolve));
  assert.equal(await authenticate(), undefined);
  assert.equal((await get("/api/auth/logout", token, { method: "POST" })).status, 200);
  assert.ok(await authenticate() instanceof Error);
});

test("PDF and Excel bytes require owner authentication; generated files have no public uploads URL", async () => {
  const token = signSession(account(owner));
  const otherToken = signSession(account(foreign));
  for (const type of ["pdf", "excel"]) {
    const url = `/api/reports/${type}?assessmentId=${assessmentId}`;
    assert.equal((await get(url)).status, 401);
    assert.equal((await get(url, otherToken)).status, 404);
    const response = await get(url, token);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.match(response.headers.get("content-disposition"), /^attachment;/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.length > 1000);
    assert.equal(bytes.subarray(0, type === "pdf" ? 4 : 2).toString(), type === "pdf" ? "%PDF" : "PK");
    const report = reports.get(reportId);
    assert.equal(path.dirname(report.filePath), path.resolve(__dirname, "../private/reports"));
    const publicResponse = await get(`/uploads/reports/${report.fileName}`);
    assert.equal(publicResponse.status, 404);
    const downloadUrl = `/api/reports/${reportId}/download`;
    assert.equal((await get(downloadUrl)).status, 401);
    assert.equal((await get(downloadUrl, otherToken)).status, 404);
    assert.equal((await get(downloadUrl, signSession(account(student)))).status, 403);
    const ownDownload = await get(downloadUrl, token);
    assert.equal(ownDownload.status, 200);
    assert.deepEqual(Buffer.from(await ownDownload.arrayBuffer()), bytes);
    assert.equal((await get(downloadUrl, token, { method: "HEAD" })).status, 200);
    assert.equal((await get(downloadUrl, undefined, { method: "HEAD" })).status, 401);
  }
});

test("legacy uploads reports are private, including encoded paths; only the owner can download", async () => {
  const fileName = `synthetic-access-${randomUUID()}.pdf`;
  const filePath = path.resolve(__dirname, "../uploads/reports", fileName);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const bytes = Buffer.from("%PDF synthetic access-control fixture only");
  await fs.writeFile(filePath, bytes); files.push(filePath);
  reports.set(reportId, { _id: reportId, teacher: owner, type: "pdf", filePath, fileName });
  for (const prefix of ["/uploads/reports/", "/uploads/REPORTS/", "/uploads/%72eports/", "/uploads/reports%2f", "/uploads/profile-photos/%2e%2e%2freports/"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await get(`${prefix}${fileName}`, undefined, { method });
      assert.ok([403, 404].includes(response.status), `${method} ${prefix}: ${response.status}`);
      assert.equal(Buffer.from(await response.arrayBuffer()).includes(bytes), false);
    }
  }
  const url = `/api/reports/${reportId}/download`;
  assert.equal((await get(url)).status, 401);
  assert.equal((await get(url, signSession(account(foreign)))).status, 404);
  const response = await get(url, signSession(account(owner)));
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
});

test("stored reports stay private and only photos attached to accounts are public", async () => {
  const fileName = `synthetic-photo-${randomUUID()}.png`;
  const filePath = path.resolve(__dirname, "../uploads/profile-photos", fileName);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "synthetic photo fixture"); files.push(filePath);
  const photoUrl = `/uploads/profile-photos/${fileName}`;
  photos.add(photoUrl);
  assert.equal((await get(photoUrl)).status, 200);
  photos.delete(photoUrl);
  assert.equal((await get(photoUrl)).status, 404);
  reports.set(reportId, { _id: reportId, teacher: owner, filePath, fileName });
  assert.equal((await get(`/api/reports/${reportId}/download`, signSession(account(owner)))).status, 404);
  assert.equal((await get("/api/reports/not-an-id/download", signSession(account(owner)))).status, 400);
});

test("an invalidated export stays unavailable even if the file still exists", async () => {
  const fileName = "synthetic-invalidated-" + randomUUID() + ".pdf";
  const filePath = path.resolve(__dirname, "../private/reports", fileName);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "%PDF synthetic report fixture");
  files.push(filePath);
  reports.set(reportId, { _id: reportId, teacher: owner, filePath, fileName, invalidatedAt: new Date() });
  const response = await get("/api/reports/" + reportId + "/download", signSession(account(owner)));
  assert.equal(response.status, 404);
});
