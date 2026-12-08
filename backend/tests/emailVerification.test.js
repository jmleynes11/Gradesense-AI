const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const auth = require("../controllers/authController");
const admin = require("../controllers/adminController");
const verification = require("../controllers/emailVerificationController");
const emailService = require("../services/emailService");
const authSession = require("../services/authSession");
beforeEach(() => { require("./helpers/registration").mockRegistrationChallenge(); });
const { hashToken, createVerification, VERIFICATION_TTL_MS } = require("../utils/emailVerification");

const account = { firstName: "Ana", lastName: "Santos", email: "ana@example.test", password: "password123", confirmPassword: "password123", role: "teacher", agreementAccepted: true };
const environment = ["FRONTEND_URL", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "NODE_ENV", "BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME"];
const originalEnv = Object.fromEntries(environment.map((key) => [key, process.env[key]]));
function response() {
  return { statusCode: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}
afterEach(() => {
  mock.restoreAll();
  for (const key of environment) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === "$or") return value.some((part) => matches(row, part));
    if (value && typeof value === "object" && !(value instanceof Date)) {
      if ("$in" in value) return value.$in.includes(row[key]);
      if ("$exists" in value) return (row[key] !== undefined) === value.$exists;
      if ("$gt" in value) return row[key] > value.$gt;
      if ("$lte" in value) return row[key] <= value.$lte;
    }
    return String(row[key]) === String(value);
  });
}
function apply(row, update) {
  Object.assign(row, update.$set);
  for (const key of Object.keys(update.$unset || {})) delete row[key];
}
function store() {
  const rows = [], deliveries = [];
  mock.method(User.collection, "insertOne", async (doc) => { rows.push({ ...doc }); return { acknowledged: true, insertedId: doc._id }; });
  mock.method(User.collection, "updateOne", async (filter, update) => {
    const row = rows.find((item) => matches(item, filter));
    if (row) apply(row, update);
    return { acknowledged: true, matchedCount: row ? 1 : 0 };
  });
  mock.method(User, "findOne", (filter) => {
    const row = rows.find((item) => matches(item, filter));
    const user = row ? User.hydrate({ ...row }) : null;
    return { then: (resolve, reject) => Promise.resolve(user).then(resolve, reject), select: async () => user };
  });
  const updates = mock.method(User, "findOneAndUpdate", async (filter, update) => {
    const row = rows.find((item) => matches(item, filter));
    if (!row) return null;
    apply(row, update);
    return User.hydrate({ ...row });
  });
  mock.method(User, "exists", async (filter) => rows.some((row) => matches(row, filter)) ? { _id: "exists" } : null);
  mock.method(User, "findById", async (id) => {
    const row = rows.find((item) => String(item._id) === String(id));
    return row ? User.hydrate({ ...row }) : null;
  });
  mock.method(AuditLog, "create", async () => ({}));
  const configured = mock.method(emailService, "assertConfigured", () => {});
  const send = mock.method(emailService, "sendVerificationEmail", async (email, token) => { deliveries.push({ email, token }); });
  return { rows, deliveries, updates, send, configured };
}
async function signup(body = account) { const res = response(); await auth.register({ body }, res); return res; }
async function login(body = account) { const res = response(); await auth.login({ body }, res); return res; }
async function verify(token) { const res = response(); await verification.verifyEmail({ body: { token } }, res); return res; }
async function resend(email = account.email) { const res = response(); await verification.resendVerification({ body: { email } }, res); return res; }

test("public teacher/student signup sends a unique hashed expiring token without issuing a session", async () => {
  const db = store();
  for (const role of ["teacher", "student"]) {
    const email = `${role}@example.test`;
    const start = Date.now();
    const res = await signup({ ...account, role, email, studentNumber: "S-123", emailVerified: true, emailVerificationRequired: false });
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.verificationRequired, true);
    assert.equal(res.body.emailSent, true);
    assert.equal(res.body.token, undefined); assert.equal(res.body.user, undefined);
    const row = db.rows.at(-1), mail = db.deliveries.at(-1);
    assert.equal(mail.email, email); assert.match(mail.token, /^[a-f0-9]{64}$/);
    assert.equal(row.emailVerificationRequired, true); assert.equal(row.emailVerified, false);
    assert.equal(row.emailVerificationTokenHash, hashToken(mail.token));
    assert.notEqual(row.emailVerificationTokenHash, mail.token);
    assert.ok(row.emailVerificationExpires.getTime() >= start + VERIFICATION_TTL_MS);
    assert.ok(row.emailVerificationExpires.getTime() <= Date.now() + VERIFICATION_TTL_MS);
    assert.equal(JSON.stringify(res.body).includes(mail.token), false);
    assert.equal(JSON.stringify(res.body).includes(row.emailVerificationTokenHash), false);
  }
  assert.notEqual(db.deliveries[0].token, db.deliveries[1].token);
});

test("invalid email formats are rejected by public signup and resend before database writes or email", async () => {
  const db = store();
  const { signupValidationError } = await import("../../client/src/services/signupValidation.js");
  for (const email of ["missing-at", "a@localhost", "a@@example.test", "a b@example.test", "a@example.test\r\nBcc: victim@example.test", `${"a".repeat(255)}@example.test`]) {
    assert.equal((await signup({ ...account, email })).statusCode, 400);
    assert.equal((await resend(email)).statusCode, 400);
    assert.equal(signupValidationError({ ...account, email }), "Enter a valid email address.");
  }
  assert.equal(db.rows.length, 0); assert.equal(db.deliveries.length, 0); assert.equal(db.updates.mock.callCount(), 0);
});

test("pending registrations cannot log in; signup verification enables password-only login", async () => {
  const db = store();
  await signup();
  const blocked = await login();
  assert.equal(blocked.statusCode, 403); assert.equal(blocked.body.code, "EMAIL_VERIFICATION_REQUIRED");
  assert.equal(blocked.body.token, undefined); assert.equal(db.rows[0].lastLoginAt, undefined);
  assert.equal((await login({ ...account, password: "wrong" })).statusCode, 401);
  const success = await verify(db.deliveries[0].token);
  assert.equal(success.statusCode, 200); assert.match(success.body.message, /verified successfully/);
  assert.equal(success.body.token, undefined); assert.equal(success.headers["Cache-Control"], "no-store");
  assert.equal(db.rows[0].emailVerified, true);
  for (const key of ["emailVerificationTokenHash", "emailVerificationExpires", "emailVerificationSentAt"]) assert.equal(db.rows[0][key], undefined);
  const signedIn = await login();
  assert.equal(signedIn.statusCode, 200);
  assert.equal(jwt.verify(signedIn.body.token, process.env.JWT_SECRET || "dev_secret").stage, "authenticated");
  assert.equal(signedIn.body.pendingToken, undefined);
  assert.equal(signedIn.body.user.email, account.email);
  assert.ok(db.rows[0].lastLoginAt instanceof Date);
});

test("expired, invalid, replayed and concurrent tokens never verify an account twice", async () => {
  const db = store(); await signup();
  const token = db.deliveries[0].token;
  for (const bad of [null, {}, "", "guess", "0".repeat(64)]) assert.equal((await verify(bad)).statusCode, 400);
  assert.equal(db.rows[0].emailVerified, false);
  db.rows[0].emailVerificationExpires = new Date(Date.now() - 1);
  const expired = await verify(token);
  assert.equal(expired.statusCode, 410); assert.equal(expired.body.code, "VERIFICATION_EXPIRED");
  assert.equal((await login()).statusCode, 403);
  db.rows[0].emailVerificationExpires = new Date(Date.now() + 10000);
  const results = await Promise.all([verify(token), verify(token)]);
  assert.deepEqual(results.map((result) => result.statusCode).sort(), [200, 400]);
  assert.equal((await verify(token)).statusCode, 400);
});

test("resend enforces the account cooldown atomically, replaces the token and leaves exempt accounts unchanged", async () => {
  const db = store(); await signup();
  const originalToken = db.deliveries[0].token;
  const throttled = await resend(); assert.equal(throttled.statusCode, 200); assert.equal(db.deliveries.length, 1);
  db.rows[0].emailVerificationSentAt = new Date(Date.now() - 61000);
  const results = await Promise.all([resend(" ANA@EXAMPLE.TEST "), resend()]);
  assert.equal(db.deliveries.length, 2);
  assert.deepEqual(results[0].body, results[1].body);
  assert.equal((await verify(originalToken)).statusCode, 400);
  assert.equal((await verify(db.deliveries[1].token)).statusCode, 200);
  const snapshot = JSON.stringify(db.rows);
  for (const email of [account.email, "absent@example.test"]) assert.deepEqual((await resend(email)).body, throttled.body);
  assert.equal(JSON.stringify(db.rows), snapshot); assert.equal(db.deliveries.length, 2);
});

test("existing accounts and admin-created accounts of every role remain exempt without schema defaults or migrations", async () => {
  const db = store();
  for (const role of ["student", "teacher", "admin"]) {
    const email = `${role}@example.test`;
    const res = response();
    await admin.createUser({ body: { ...account, email, role, studentNumber: "S-123", emailVerificationRequired: true, emailVerified: false } }, res);
    assert.equal(res.statusCode, 201);
    const row = db.rows.at(-1);
    assert.equal(row.emailVerificationRequired, undefined); assert.equal(row.emailVerified, undefined);
    const snapshot = JSON.stringify(row);
    assert.equal((await resend(email)).statusCode, 200);
    assert.equal(JSON.stringify(row), snapshot);
    assert.equal((await login({ ...account, email })).statusCode, 200);
    assert.equal(row.emailVerificationRequired, undefined); assert.equal(row.emailVerified, undefined);
  }
  // An older account may have an unrelated false field; only the explicit marker gates login.
  db.rows[0].emailVerified = false;
  assert.equal((await login({ ...account, email: db.rows[0].email })).statusCode, 200);
  // Administrators remain exempt even if a public account was promoted by existing admin tools.
  Object.assign(db.rows[2], { emailVerificationRequired: true, emailVerified: false });
  assert.equal((await login({ ...account, email: db.rows[2].email })).statusCode, 200);
  assert.equal(db.deliveries.length, 0);
  const legacy = User.hydrate({ ...account, name: "Legacy Account" });
  await legacy.validate();
  for (const field of ["emailVerificationRequired", "emailVerified", "emailVerificationTokenHash", "emailVerificationExpires", "emailVerificationSentAt"]) {
    assert.equal(legacy[field], undefined);
    assert.equal(User.schema.path(field).options.default, undefined);
    assert.equal(User.schema.path(field).options.select, false);
  }
});

test("missing email configuration creates no public account; delivery failure leaves a recoverable unverified account", async () => {
  const db = store();
  const unavailable = Object.assign(new Error("Email verification is temporarily unavailable."), { status: 503 });
  db.configured.mock.mockImplementation(() => { throw unavailable; });
  await assert.rejects(signup(), (err) => err === unavailable); assert.equal(db.rows.length, 0);
  db.configured.mock.mockImplementation(() => {});
  const logged = mock.method(console, "error", () => {});
  db.send.mock.mockImplementation(async () => { throw new Error("SMTP password and token must stay private"); });
  const res = await signup();
  assert.equal(res.statusCode, 201); assert.equal(res.body.emailSent, false);
  assert.equal(res.body.verificationRequired, true); assert.match(res.body.message, /Resend verification/);
  assert.equal((await login()).statusCode, 403);
  db.rows[0].emailVerificationSentAt = new Date(Date.now() - 61000);
  const failure = await resend(); const absent = await resend("absent@example.test");
  assert.equal(failure.statusCode, 503);
  assert.equal(failure.body.code, "EMAIL_DELIVERY_FAILED");
  assert.equal(failure.body.emailSent, false);
  assert.equal(absent.statusCode, 200);
  assert.notDeepEqual(failure.body, absent.body);
  assert.ok(logged.mock.calls.every((call) => JSON.parse(call.arguments[0]).code === "EMAIL_DELIVERY_FAILED"));
  assert.equal(JSON.stringify(logged.mock.calls).includes("SMTP password and token"), false);
});

test("HTTP resend reports Brevo failures without false success or secrets and keeps failed attempts under cooldown", async () => {
  const db = store(); await signup();
  db.send.mock.restore(); db.configured.mock.restore();
  Object.assign(process.env, { NODE_ENV: "test", BREVO_API_KEY: "test-key", BREVO_SENDER_EMAIL: "verify@example.test", BREVO_SENDER_NAME: "GradeSense AI", FRONTEND_URL: "http://localhost:5173" });
  const logged = mock.method(console, "error", () => {});
  const httpFetch = globalThis.fetch;
  const send = mock.method(globalThis, "fetch", async () => ({}));
  const app = express(); app.use(express.json()); app.use("/api/auth", require("../routes/authRoutes"));
  app.use(require("../middleware/errorHandler"));
  const { emailRequests } = require("../middleware/emailVerificationLimiter");
  emailRequests.resetKey("127.0.0.1");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}/api/auth/resend-verification`;
  const post = () => httpFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: account.email }) });
  try {
    for (const [statusCode, name, message, code] of [
      [403, "permission_denied", "private-sender secret-api-key", "EMAIL_BREVO_FORBIDDEN"],
      [401, "unauthorized", "secret-api-key", "EMAIL_BREVO_AUTH_FAILED"],
      [429, "rate_limit_exceeded", "secret-api-key", "EMAIL_BREVO_RATE_LIMITED"],
      [500, "internal_server_error", "secret-api-key", "EMAIL_DELIVERY_FAILED"],
    ]) {
      db.rows[0].emailVerificationSentAt = new Date(Date.now() - 61000);
      send.mock.mockImplementation(async () => Response.json({ code: name, message }, { status: statusCode }));
      const result = await post();
      assert.equal(result.status, 503); assert.equal(result.headers.get("Cache-Control"), "no-store");
      const body = await result.json();
      assert.equal(body.code, code); assert.equal(body.emailSent, false);
      assert.doesNotMatch(JSON.stringify(body), /secret-api-key|private-sender|re_test_key/);
      assert.equal(db.rows[0].emailVerified, false);
    }
    const attempts = send.mock.callCount(), snapshot = JSON.stringify(db.rows[0]);
    const cooldown = await post();
    assert.equal(cooldown.status, 200); assert.equal((await cooldown.json()).emailSent, undefined);
    assert.equal(send.mock.callCount(), attempts); assert.equal(JSON.stringify(db.rows[0]), snapshot);
    db.rows[0].emailVerificationSentAt = new Date(Date.now() - 61000);
    send.mock.mockImplementation(async () => Response.json({ messageId: "accepted-message" }));
    assert.equal((await post()).status, 200); assert.equal(send.mock.callCount(), attempts + 1);
    for (const call of logged.mock.calls) assert.doesNotMatch(call.arguments[0], /secret-api-key|private-sender|re_test_key/);
  } finally {
    emailRequests.resetKey("127.0.0.1");
    await new Promise((resolve) => server.close(resolve));
  }
});

function smtpEnvironment() {
  Object.assign(process.env, { FRONTEND_URL: "https://gradesense.example/app/", SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_SECURE: "false", SMTP_USER: "smtp-user", SMTP_PASS: "smtp-secret", SMTP_FROM: "GradeSense AI <no-reply@example.test>" });
}
test("SMTP uses configured TLS, sender and frontend base URL without leaking the token into request URLs", async () => {
  smtpEnvironment();
  const messages = [], options = [];
  let closed = 0;
  mock.method(nodemailer, "createTransport", (config) => {
    options.push(config);
    return { sendMail: async (mail) => { messages.push(mail); return { accepted: [mail.to] }; }, close() { closed++; } };
  });
  const { token } = createVerification();
  await emailService.sendVerificationEmail(account.email, token);
  assert.equal(options[0].requireTLS, true); assert.equal(options[0].secure, false);
  assert.deepEqual(options[0].auth, { user: "smtp-user", pass: "smtp-secret" });
  assert.equal(messages[0].from, process.env.SMTP_FROM); assert.equal(messages[0].to, account.email);
  const link = new URL(messages[0].text.split("\n").find((line) => line.startsWith("https://")));
  assert.equal(link.origin, "https://gradesense.example"); assert.equal(link.pathname, "/app/");
  assert.equal(link.search, ""); assert.equal(link.hash, `#verify-email?token=${token}`);
  assert.equal(messages[0].disableFileAccess, true); assert.equal(messages[0].disableUrlAccess, true);
  assert.equal(closed, 1);
  process.env.SMTP_PORT = "465"; process.env.SMTP_SECURE = "true";
  await emailService.sendVerificationEmail(account.email, token); assert.equal(options[1].secure, true);
});

test("bad SMTP/URL configuration and SMTP rejections return safe errors", async () => {
  smtpEnvironment();
  mock.method(console, "error", () => {});
  for (const [key, value] of [["FRONTEND_URL", "https://user:secret@gradesense.example"], ["FRONTEND_URL", "http://gradesense.example/"], ["FRONTEND_URL", "invalid"], ["SMTP_HOST", ""], ["SMTP_FROM", "a@example.test\r\nBcc: victim@example.test"], ["SMTP_PORT", "0"], ["SMTP_PASS", ""]]) {
    const previous = process.env[key]; process.env[key] = value;
    assert.throws(() => emailService.assertConfigured(), (err) => err.status === 503 && ["EMAIL_CONFIG_MISSING", "EMAIL_CONFIG_INVALID"].includes(err.code) && err.fields.includes(key));
    process.env[key] = previous;
  }
  const transport = mock.method(nodemailer, "createTransport", () => {});
  for (const behavior of [async () => { throw new Error("secret token smtp credentials"); }, async () => ({ accepted: [] })]) {
    transport.mock.mockImplementation(() => ({ sendMail: behavior, close() {} }));
    await assert.rejects(emailService.sendVerificationEmail(account.email, "a".repeat(64)), (err) => err.status === 503 && !err.message.includes("secret"));
  }
});

test("configuration diagnostics identify missing settings, TLS port mismatches and unsafe production URLs", () => {
  mock.method(console, "error", () => {});
  for (const key of environment) delete process.env[key];
  assert.throws(() => emailService.assertConfigured(), (err) => {
    assert.equal(err.code, "EMAIL_CONFIG_MISSING");
    assert.deepEqual(err.fields, ["SMTP_HOST", "SMTP_FROM"]);
    return true;
  });
  smtpEnvironment();
  process.env.SMTP_HOST = "smtp.gmail.com"; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
  assert.throws(() => emailService.assertConfigured(), (err) => err.code === "EMAIL_CONFIG_MISSING" && err.fields.includes("SMTP_USER") && err.fields.includes("SMTP_PASS"));
  smtpEnvironment(); process.env.SMTP_PORT = "465";
  assert.throws(() => emailService.assertConfigured(), (err) => err.code === "EMAIL_CONFIG_INVALID" && err.fields.includes("SMTP_SECURE"));
  smtpEnvironment(); process.env.SMTP_SECURE = "typo";
  assert.throws(() => emailService.assertConfigured(), (err) => err.fields.includes("SMTP_SECURE"));
  smtpEnvironment(); process.env.FRONTEND_URL = "http://localhost:5173/";
  assert.equal(emailService.assertConfigured().frontend.origin, "http://localhost:5173");
  process.env.NODE_ENV = "production";
  assert.throws(() => emailService.assertConfigured(), (err) => err.fields.includes("FRONTEND_URL"));
});

test("SMTP authentication, connection and delivery failures have distinct safe codes and redacted logs", async () => {
  smtpEnvironment();
  const logged = mock.method(console, "error", () => {});
  const transport = mock.method(nodemailer, "createTransport", () => {});
  const secret = "never-print-password-token-recipient@example.test";
  for (const [smtpCode, responseCode, expected] of [["EAUTH", 535, "EMAIL_SMTP_AUTH_FAILED"], ["ETIMEDOUT", undefined, "EMAIL_SMTP_CONNECTION_FAILED"], ["EDNS", undefined, "EMAIL_SMTP_CONNECTION_FAILED"], ["ETLS", undefined, "EMAIL_SMTP_CONNECTION_FAILED"], ["EENVELOPE", 550, "EMAIL_DELIVERY_FAILED"]]) {
    const failure = Object.assign(new Error(secret), { code: smtpCode, responseCode, command: `AUTH ${secret}`, response: secret });
    transport.mock.mockImplementation(() => ({ sendMail: async () => { throw failure; }, close() {} }));
    await assert.rejects(emailService.sendVerificationEmail(account.email, "a".repeat(64)), (err) => {
      assert.equal(err.code, expected); assert.equal(err.message.includes(secret), false);
      emailService.reportFailure(err, "registration"); return true;
    });
  }
  for (const call of logged.mock.calls) {
    const log = JSON.parse(call.arguments[0]);
    assert.equal(log.event, "email_verification_failure"); assert.equal(log.command, "AUTH");
    assert.equal(call.arguments[0].includes(secret), false);
  }
});

test("retrying a pending public signup offers resend without replacing its password or creating a duplicate", async () => {
  const db = store(); await signup();
  const snapshot = JSON.stringify(db.rows[0]);
  const result = await signup({ ...account, password: "another-password", confirmPassword: "another-password", firstName: "Different" });
  assert.equal(result.statusCode, 409); assert.equal(result.body.code, "REGISTRATION_PENDING_VERIFICATION");
  assert.equal(db.rows.length, 1); assert.equal(JSON.stringify(db.rows[0]), snapshot);
  assert.equal(db.deliveries.length, 1);
  db.rows[0].emailVerificationSentAt = new Date(Date.now() - 61000);
  await resend(); assert.equal(db.deliveries.length, 2);
  await verify(db.deliveries[1].token);
  assert.equal((await login()).statusCode, 200);
  assert.equal((await signup()).statusCode, 400);
});

test("HTTP signup, verify, login and session routes work together; rate limits leave ordinary login unaffected", async () => {
  const db = store();
  const app = express(); app.use(express.json()); app.use("/api/auth", require("../routes/authRoutes"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/auth`;
  const post = (route, body) => fetch(`${base}/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const registered = await post("register", account);
    assert.equal(registered.status, 201); assert.equal((await registered.json()).token, undefined);
    const pending = await post("login", account);
    assert.equal(pending.status, 403); assert.equal((await pending.json()).code, "EMAIL_VERIFICATION_REQUIRED");
    assert.equal((await post("verify-email", { token: db.deliveries[0].token })).status, 200);
    const authenticated = await post("login", account);
    assert.equal(authenticated.status, 200);
    const { token } = await authenticated.json();
    mock.method(require("../models/RevokedToken"), "exists", async () => null);
    const session = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(session.status, 200);
    const { emailRequests, verificationAttempts } = require("../middleware/emailVerificationLimiter");
    emailRequests.resetKey("127.0.0.1"); verificationAttempts.resetKey("127.0.0.1");
    for (let i = 0; i < 10; i++) assert.equal((await post("resend-verification", { email: "absent@example.test" })).status, 200);
    const limited = await post("resend-verification", { email: "absent@example.test" });
    assert.equal(limited.status, 429); assert.ok(limited.headers.get("Retry-After"));
    assert.equal((await post("register", account)).status, 429);
    assert.equal((await post("login", account)).status, 200);
    for (let i = 0; i < 30; i++) assert.equal((await post("verify-email", { token: "invalid" })).status, 400);
    assert.equal((await post("verify-email", { token: "invalid" })).status, 429);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
