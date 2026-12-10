const assert = require("node:assert/strict");
const { once } = require("node:events");
const http = require("node:http");
const { test } = require("node:test");

test("the Express entry point serves GET /api/health under a single API prefix", { timeout: 30000 }, async (t) => {
  const originalPort = process.env.PORT;
  const originalEnvironment = process.env.NODE_ENV;
  process.env.PORT = "0";
  process.env.NODE_ENV = "test";
  t.after(() => {
    if (originalPort === undefined) delete process.env.PORT;
    else process.env.PORT = originalPort;
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  });

  t.mock.method(require("dotenv"), "config", () => {});
  t.mock.method(require("../config/otp"), "assertOtpConfigured", () => {});
  const database = require.resolve("../config/db");
  require(database);
  t.mock.method(require.cache[database], "exports", async () => {});
  for (const name of ["Otp", "PendingAuth", "OtpRateLimit", "RevokedToken"]) {
    t.mock.method(require(`../models/${name}`), "createIndexes", async () => {});
  }
  t.mock.method(require("../utils/assessmentAttemptIndexes"), "ensureAssessmentAttemptIndexes", async () => {});
  t.mock.method(require("../services/submissionGrading"), "startSubmissionGrading", () => {});
  t.mock.method(require("../services/assessmentAttemptService"), "startAssessmentAttemptRecovery", () => {});
  t.mock.method(require("../services/notificationReminders"), "startNotificationReminders", () => {});

  const createServer = t.mock.method(http, "createServer");
  require("../server");
  const server = createServer.mock.calls[0].result;
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");

  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.match(health.headers.get("content-type"), /^application\/json\b/);
  assert.deepEqual(await health.json(), { service: "gradesense-api" });

  const duplicated = await fetch(`${base}/api/api/health`);
  assert.equal(duplicated.status, 404);
  await duplicated.body.cancel();

  const login = await fetch(`${base}/api/auth/login`, { method: "POST" });
  assert.equal(login.status, 401);
  await login.body.cancel();
});
