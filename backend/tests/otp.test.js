const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const Otp = require("../models/Otp");
const PendingAuth = require("../models/PendingAuth");
const OtpRateLimit = require("../models/OtpRateLimit");
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const service = require("../services/otpService");
const emailService = require("../services/emailService");
const authSession = require("../services/authSession");
const { protect } = require("../middleware/authMiddleware");
const { initNotifications } = require("../services/notificationService");
const { otpEmail } = require("../templates/otpEmail");
const { OTP_TTL_MINUTES, OTP_MAX_ATTEMPTS, OTP_COOLDOWN_SECONDS, assertOtpConfigured } = require("../config/otp");

const originalEnv = { ...process.env };
const userId = "507f1f77bcf86cd799439011";
let now, deliveries, user, otpRows, pendingRows, rateRows;

// Model doubles execute each conditional write synchronously, like a MongoDB single-document
// operation. Query predicates are exercised, including concurrent compare-and-swap claims.
function matches(row, query) {
  return Object.entries(query).every(([key, expected]) => {
    if (key === "$or") return expected.some((part) => matches(row, part));
    const value = row[key];
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      return Object.entries(expected).every(([operator, target]) => {
        if (operator === "$in") return target.includes(value);
        if (operator === "$exists") return (value !== undefined) === target;
        if (operator === "$gt") return value > target;
        if (operator === "$lt") return value < target;
        if (operator === "$lte") return value <= target;
        return false;
      });
    }
    return String(value) === String(expected);
  });
}

function memoryModel(Model) {
  const rows = new Map();
  const clone = (row) => row ? structuredClone(row) : null;
  const apply = (row, update, inserted = false) => {
    if (inserted) Object.assign(row, update.$setOnInsert);
    Object.assign(row, update.$set);
    for (const [key, value] of Object.entries(update.$inc || {})) row[key] = (row[key] || 0) + value;
    for (const key of Object.keys(update.$unset || {})) delete row[key];
  };
  mock.method(Model, "create", async (row) => { rows.set(String(row._id), clone(row)); return clone(row); });
  mock.method(Model, "findById", (id) => ({ lean: async () => clone(rows.get(String(id))) }));
  mock.method(Model, "findOne", async (query) => clone([...rows.values()].find((row) => matches(row, query))));
  mock.method(Model, "findOneAndUpdate", async (query, update, options = {}) => {
    let row = [...rows.values()].find((item) => matches(item, query));
    if (!row && !options.upsert) return null;
    const inserted = !row;
    if (inserted) {
      if (rows.has(query._id)) throw Object.assign(new Error("duplicate key"), { code: 11000 });
      row = { _id: query._id }; rows.set(row._id, row);
    }
    apply(row, update, inserted);
    return clone(row);
  });
  mock.method(Model, "updateOne", async (query, update) => {
    const row = [...rows.values()].find((item) => matches(item, query));
    if (row) apply(row, update);
    return { modifiedCount: row ? 1 : 0 };
  });
  mock.method(Model, "deleteOne", async (query) => {
    const row = [...rows.values()].find((item) => matches(item, query));
    if (row) rows.delete(row._id);
    return { deletedCount: row ? 1 : 0 };
  });
  mock.method(Model, "findOneAndDelete", async (query) => {
    const row = [...rows.values()].find((item) => matches(item, query));
    if (row) rows.delete(row._id);
    return clone(row);
  });
  return rows;
}

beforeEach(() => {
  now = Date.UTC(2026, 10, 3, 12, 0, 0);
  mock.method(Date, "now", () => now);
  Object.assign(process.env, {
    OTP_SECRET: "ab".repeat(32), JWT_SECRET: "test-jwt-secret", BREVO_API_KEY: "test-key",
    BREVO_SENDER_EMAIL: "no-reply@example.test", BREVO_SENDER_NAME: "GradeSense AI", MONGO_URI: "mongodb://localhost/test", NODE_ENV: "test", FRONTEND_URL: "http://localhost:5173/",
  });
  deliveries = [];
  user = { _id: userId, email: "otp@example.test", role: "student", isActive: true, name: "Test User", emailVerificationRequired: true, emailVerified: false, save: async () => {} };
  otpRows = memoryModel(Otp); pendingRows = memoryModel(PendingAuth); rateRows = memoryModel(OtpRateLimit);
  mock.method(emailService, "sendOtpEmail", async (to, code, purpose) => { deliveries.push({ to, code, purpose }); });
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
});

const issue = (purpose = "email_verification", pendingId = "pending-one") => service.issueOtp(user, purpose, pendingId);
const verify = (code, purpose = "email_verification", pendingId = "pending-one") => service.verifyOtp(userId, purpose, pendingId, code);

test("secure code generator always returns six digits and preserves leading zeroes", () => {
  for (let i = 0; i < 1000; i++) assert.match(service.generateCode(), /^\d{6}$/);
  const random = mock.method(crypto, "randomInt", () => 7);
  assert.equal(service.generateCode(), "000007");
  assert.deepEqual(random.mock.calls[0].arguments, [0, 1000000]);
});

test("only keyed HMAC, identity, purpose, attempts and timestamps are persisted", async () => {
  await issue();
  const row = [...otpRows.values()][0], code = deliveries[0].code;
  assert.equal(row.codeHash, crypto.createHmac("sha256", Buffer.from(process.env.OTP_SECRET, "hex")).update(`${userId}:email_verification:${code}`).digest("hex"));
  assert.equal(row.code, undefined); assert.equal(JSON.stringify(row).includes(code), false);
  assert.equal(row.attempts, 0); assert.equal(row.user, userId); assert.equal(row.purpose, "email_verification");
  assert.equal(row.expiresAt.getTime() - row.lastSentAt.getTime(), OTP_TTL_MINUTES * 60000);
  assert.deepEqual(Otp.schema.indexes()[0], [{ expiresAt: 1 }, { expireAfterSeconds: 0 }]);
});

test("correct code succeeds once; replay fails; consumed record still enforces cooldown", async () => {
  await issue(); const code = deliveries[0].code;
  assert.equal(await verify(code), true); assert.equal(await verify(code), false);
  await assert.rejects(issue(), { status: 429, retryAfter: OTP_COOLDOWN_SECONDS });
});

test("malformed codes never reserve an attempt", async () => {
  await issue();
  for (const code of [123456, null, {}, "", "12345", "1234567", "12345a", " 123456", "１２３４５６"]) assert.equal(await verify(code), false);
  assert.equal([...otpRows.values()][0].attempts, 0);
});

test("fifth wrong attempt kills code even if sixth is correct; fifth correct attempt is allowed", async () => {
  mock.method(crypto, "randomInt", () => 123456);
  await issue();
  for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) assert.equal(await verify("000000"), false);
  assert.equal([...otpRows.values()][0].attempts, OTP_MAX_ATTEMPTS);
  assert.equal([...otpRows.values()][0].codeHash, undefined);
  assert.equal(await verify("123456"), false);
  now += OTP_COOLDOWN_SECONDS * 1000; await issue();
  for (let i = 0; i < OTP_MAX_ATTEMPTS - 1; i++) assert.equal(await verify("000000"), false);
  assert.equal(await verify("123456"), true);
});

test("expiry accepts at 4:59 and rejects at 5:01 and exactly the deadline without relying on cleanup", async () => {
  await issue(); const start = now, code = deliveries[0].code;
  now = start + OTP_TTL_MINUTES * 60000 - 1000;
  assert.equal(await verify(code), true);
  await issue(); const next = deliveries.at(-1).code, secondStart = now;
  now = secondStart + OTP_TTL_MINUTES * 60000;
  assert.equal(await verify(next), false);
  now += 1000; assert.equal(await verify(next), false);
  assert.equal([...otpRows.values()][0].attempts, 0);
});

test("purpose and pending registration are isolated, including hash namespace", async () => {
  await issue(); const code = deliveries[0].code;
  assert.equal(await verify(code, "password_reset"), false);
  assert.equal(await verify(code, "email_verification", "different-pending"), false);
  assert.notEqual(service.hashCode(userId, "email_verification", code), service.hashCode(userId, "password_reset", code));
  assert.equal(await verify(code), true);
});

test("replacement invalidates old code and resets attempts", async () => {
  let next = 111111; mock.method(crypto, "randomInt", () => next);
  await issue(); assert.equal(await verify("000000"), false);
  now += OTP_COOLDOWN_SECONDS * 1000; next = 222222; await issue();
  assert.equal(otpRows.size, 1); assert.equal([...otpRows.values()][0].attempts, 0);
  assert.equal(await verify("111111"), false); assert.equal(await verify("222222"), true);
});

test("concurrent valid requests consume once; concurrent wrong requests cannot exceed cap", async () => {
  await issue(); const code = deliveries[0].code;
  const results = await Promise.all(Array.from({ length: 20 }, () => verify(code)));
  assert.equal(results.filter(Boolean).length, 1);
  now += OTP_COOLDOWN_SECONDS * 1000; await issue();
  const wrong = deliveries.at(-1).code === "000000" ? "000001" : "000000";
  assert.equal((await Promise.all(Array.from({ length: 20 }, () => verify(wrong)))).some(Boolean), false);
  assert.equal([...otpRows.values()][0].attempts, OTP_MAX_ATTEMPTS);
  assert.equal(await verify(deliveries.at(-1).code), false);
});

test("concurrent resends send one email and return authoritative cooldown; replacement allowed at 60s", async () => {
  const results = await Promise.allSettled([issue(), issue()]);
  assert.equal(deliveries.length, 1);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.find((result) => result.status === "rejected").reason.retryAfter, OTP_COOLDOWN_SECONDS);
  now += 59001;
  await assert.rejects(issue(), { status: 429, retryAfter: 1 });
  now += 999; await issue(); assert.equal(deliveries.length, 2);
});

test("Brevo returned errors and thrown errors remove only the failed issuance and never expose secrets", async () => {
  emailService.sendOtpEmail.mock.restore();
  const errors = [];
  mock.method(console, "error", (message) => errors.push(message));
  const send = mock.method(globalThis, "fetch", async () => Response.json({ code: "invalid_parameter", message: "provider may echo sensitive payload" }, { status: 400 }));
  await assert.rejects(issue(), { status: 503, message: "Unable to send a code. Please try again later." });
  assert.equal(otpRows.size, 0); assert.equal(send.mock.callCount(), 1);
  assert.equal(errors.some((line) => line.includes("sensitive payload")), false);
  send.mock.restore();
  mock.method(emailService, "sendOtpEmail", async () => { throw new Error("secret provider response"); });
  await assert.rejects(issue(), { status: 503 }); assert.equal(otpRows.size, 0);
  assert.equal(errors.some((line) => line.includes("secret provider response")), false);
});

test("delayed email failure cannot delete a newer OTP", async () => {
  let reject;
  emailService.sendOtpEmail.mock.restore();
  const send = mock.method(emailService, "sendOtpEmail", () => new Promise((_, fail) => { reject = fail; }));
  mock.method(console, "error", () => {});
  const first = issue(); await Promise.resolve();
  now += OTP_COOLDOWN_SECONDS * 1000;
  send.mock.restore(); mock.method(emailService, "sendOtpEmail", async () => {});
  await issue(); const revision = [...otpRows.values()][0].revision;
  reject(new Error("delivery failed")); await assert.rejects(first, { status: 503 });
  assert.equal([...otpRows.values()][0].revision, revision);
});

test("Brevo API receives both email parts, configured sender and safe subject in one send", async () => {
  emailService.sendOtpEmail.mock.restore();
  const send = mock.method(globalThis, "fetch", async () => Response.json({ messageId: "email-id" }));
  await emailService.sendOtpEmail(user.email, "012345", "email_verification");
  assert.equal(send.mock.callCount(), 1);
  const [route, options] = send.mock.calls[0].arguments;
  assert.equal(route, "https://api.brevo.com/v3/smtp/email");
  const payload = JSON.parse(options.body);
  assert.deepEqual(payload.sender, { email: process.env.BREVO_SENDER_EMAIL, name: process.env.BREVO_SENDER_NAME }); assert.deepEqual(payload.to, [{ email: user.email }]);
  assert.match(payload.htmlContent, /012345/); assert.match(payload.textContent, /012345/);
  assert.doesNotMatch(payload.subject, /012345/); assert.ok(options.signal instanceof AbortSignal);
  process.env.FRONTEND_URL = "http://localhost:5173/";
  await emailService.sendVerificationEmail(user.email, "signup-token");
  assert.equal(send.mock.callCount(), 2);
  const signup = JSON.parse(send.mock.calls[1].arguments[1].body);
  assert.match(signup.textContent, /#verify-email\?token=signup-token/);
});

test("HTML/text template escapes values, includes shared expiry, and has no external resources or code in subject", () => {
  for (const purpose of ["email_verification", "email_verification", "password_reset"]) {
    const email = otpEmail("012345", purpose, '<img src="evil" onerror="x">&');
    assert.ok(email.html.includes("012345")); assert.ok(email.text.includes("012345"));
    assert.ok(email.html.includes(`${OTP_TTL_MINUTES} minutes`)); assert.ok(email.text.includes(`${OTP_TTL_MINUTES} minutes`));
    assert.ok(email.html.includes("&lt;img src=&quot;evil&quot; onerror=&quot;x&quot;&gt;&amp;"));
    assert.doesNotMatch(email.html, /https?:\/\/|<img\b|<script\b|<style\b|<link\b|<a\b/i);
    assert.doesNotMatch(email.subject, /012345/); assert.match(email.text, /ignore/i);
  }
  assert.throws(() => otpEmail("123456", '<script>'), /Unsupported/);
  assert.ok(otpEmail("123456", "email_verification").html.includes("GradeSense AI"));
});

test("startup rejects missing variables, short secrets and malformed senders", () => {
  assertOtpConfigured();
  for (const key of ["OTP_SECRET", "BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME", "JWT_SECRET", "MONGO_URI"]) {
    const value = process.env[key]; delete process.env[key];
    assert.throws(assertOtpConfigured, new RegExp(key)); process.env[key] = value;
  }
  process.env.OTP_SECRET = "ab".repeat(31); assert.throws(assertOtpConfigured, /32 random bytes/);
  process.env.OTP_SECRET = "ab".repeat(32); process.env.BREVO_SENDER_EMAIL = "invalid";
  assert.throws(assertOtpConfigured, { code: "EMAIL_CONFIG_INVALID", fields: ["BREVO_SENDER_EMAIL"] });
});

test("pending JWT is denied by protected API routes and notification sockets before user lookup", async () => {
  const pendingToken = await authSession.createPending(user);
  const claims = jwt.verify(pendingToken, process.env.JWT_SECRET);
  assert.equal(claims.stage, "registration_pending"); assert.equal(claims.exp - claims.iat, 15 * 60);
  const find = mock.method(User, "findById", () => { throw new Error("must not look up user"); });
  const res = { status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; } };
  let next = false;
  await protect({ headers: { authorization: `Bearer ${pendingToken}` } }, res, () => { next = true; });
  assert.equal(res.statusCode, 401); assert.equal(next, false); assert.equal(find.mock.callCount(), 0);
  let socketGuard;
  initNotifications({ use(fn) { socketGuard = fn; }, on() {} });
  await socketGuard({ handshake: { auth: { token: pendingToken } } }, (error) => assert.ok(error));
  assert.equal(find.mock.callCount(), 0);
});

async function httpApp(run, clockTime) {
  // new Date() is used by authSession as well as Date.now(); pending expiry uses real time
  // by default. Boundary tests freeze both APIs so pending JWTs and records stay valid.
  now = clockTime ?? originalDateNow();
  if (clockTime !== undefined) mock.timers.enable({ apis: ["Date"], now });
  mock.method(User, "findById", () => ({ select: async () => user }));
  mock.method(User, "findOne", () => ({ select: async () => ({ ...user, matchPassword: async (password) => password === "correct-password" }) }));
  mock.method(AuditLog, "create", async () => ({}));
  const app = express(); app.use(express.json()); app.use("/api/auth", require("../routes/authRoutes"));
  const server = app.listen(0, "127.0.0.1"); await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/auth`;
  const post = (route, body, token) => fetch(`${base}/${route}`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  try { await run(post, base); } finally { await new Promise((resolve) => server.close(resolve)); }
}
const originalDateNow = Date.now;

for (const role of ["student", "teacher"]) test(`HTTP ${role} registration sends through Brevo; OTP verifies signup; password login needs no OTP`, async () => {
  await httpApp(async (post, base) => {
    const payload = { firstName: "Test", lastName: "User", email: user.email, password: "correct-password", confirmPassword: "correct-password", role, studentNumber: "S-1", agreementAccepted: true };
    user.matchPassword = async (password) => password === "correct-password";
    mock.method(User, "findOne", () => ({ then: (resolve) => Promise.resolve(null).then(resolve), select: async () => user }));
    mock.method(User, "create", async (fields) => Object.assign(user, fields));
    const updates = mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
      assert.equal(options.returnDocument, "after");
      if (!matches(user, filter)) return null;
      Object.assign(user, update.$set);
      for (const key of Object.keys(update.$unset || {})) delete user[key];
      return user;
    });
    const sent = [];
    const httpFetch = globalThis.fetch;
    mock.method(globalThis, "fetch", async (url, options) => {
      if (url !== "https://api.brevo.com/v3/smtp/email") return httpFetch(url, options);
      const payload = JSON.parse(options.body);
      sent.push({ email: payload.to[0].email, code: payload.textContent.match(/\b\d{6}\b/)[0] });
      assert.equal(payload.sender.email, process.env.BREVO_SENDER_EMAIL);
      return Response.json({ messageId: "registration-test" }, { status: 201 });
    });
    const signup = await post("register", payload);
    assert.equal(signup.status, 201);
    const pending = await signup.json();
    assert.equal(pending.token, undefined); assert.equal(pending.user, undefined);
    assert.equal(sent.length, 1); assert.match(sent[0].code, /^\d{6}$/);
    assert.equal((await post("login", payload)).status, 403);
    const denied = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${pending.pendingToken}` } }); assert.equal(denied.status, 401);
    const cooled = await post("otp/send", {}, pending.pendingToken);
    assert.equal(cooled.status, 429); assert.equal(Number(cooled.headers.get("Retry-After")), OTP_COOLDOWN_SECONDS);
    const bad = await post("otp/verify", { code: "bad" }, pending.pendingToken);
    assert.equal(bad.status, 400);
    const code = sent[0].code;
    const results = await Promise.all([post("otp/verify", { code }, pending.pendingToken), post("otp/verify", { code }, pending.pendingToken)]);
    assert.equal(results.filter((result) => result.status === 200).length, 1);
    const success = await results.find((result) => result.status === 200).json();
    assert.equal(success.token, undefined); assert.equal(success.user, undefined);
    assert.equal(user.emailVerified, true); assert.equal(user.emailVerificationTokenHash, undefined);
    assert.equal(pendingRows.size, 0); assert.equal(updates.mock.callCount(), 1);
    assert.equal((await post("otp/send", {}, pending.pendingToken)).status, 401);
    assert.equal((await post("otp/verify", { code }, pending.pendingToken)).status, 401);
    const login = await post("login", payload); assert.equal(login.status, 200);
    const authenticated = await login.json();
    assert.equal(authenticated.pendingToken, undefined); assert.equal(authenticated.otpRequired, undefined);
    assert.equal(jwt.verify(authenticated.token, process.env.JWT_SECRET).stage, "authenticated");
    assert.equal(authenticated.user.email, user.email); assert.ok(user.lastLoginAt);
    assert.equal((await post("otp/send", {}, authenticated.token)).status, 401);
    assert.equal((await post("login", { ...payload, password: "wrong" })).status, 401);
    user.isActive = false;
    assert.equal((await post("login", payload)).status, 401);
    assert.equal(deliveries.length, 0);
  });
});

test("HTTP send failure returns generic 503 and removes record; absent pending state cannot send", async () => {
  await httpApp(async (post) => {
    assert.equal((await post("otp/send", {})).status, 401);
    const pendingToken = await authSession.createPending(user);
    emailService.sendOtpEmail.mock.restore();
    mock.method(emailService, "sendOtpEmail", async () => { throw new Error("provider details"); });
    mock.method(console, "error", () => {});
    const result = await post("otp/send", {}, pendingToken);
    assert.equal(result.status, 503); assert.equal(otpRows.size, 0);
    assert.deepEqual(await result.json(), {
      code: "EMAIL_DELIVERY_FAILED",
      message: "Unable to send the verification email. Please try again later.",
    });
  });
});

test("registration OTP endpoints reject legacy login challenges and accounts that are no longer pending signups", async () => {
  await httpApp(async (post) => {
    const token = await authSession.createPending(user);
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    const oldLoginToken = jwt.sign({ id: user._id, stage: "otp_pending" }, process.env.JWT_SECRET, { jwtid: claims.jti, expiresIn: "15m" });
    for (const route of ["otp/send", "otp/verify"]) assert.equal((await post(route, { code: "123456" }, oldLoginToken)).status, 401);
    for (const fields of [{ emailVerified: true }, { emailVerificationRequired: undefined }, { role: "admin" }, { isActive: false }]) {
      const previous = { ...user };
      Object.assign(user, fields);
      for (const route of ["otp/send", "otp/verify"]) assert.equal((await post(route, { code: "123456" }, token)).status, 401);
      Object.assign(user, previous);
    }
    assert.equal(deliveries.length, 0);
  });
});

test("pending registration outlives OTP expiry, permits resend, and dies at its own expiry without renewal", async () => {
  await httpApp(async (post) => {
    const token = await authSession.createPending(user);
    const pending = [...pendingRows.values()][0], expiresAt = pending.expiresAt.getTime();
    assert.equal((await post("otp/send", {}, token)).status, 200);
    const oldCode = deliveries[0].code;
    now += OTP_TTL_MINUTES * 60000 + 1000;
    const expired = await post("otp/verify", { code: oldCode }, token);
    assert.equal(expired.status, 400);
    assert.equal((await expired.json()).code, "OTP_INVALID_OR_EXPIRED");
    assert.equal((await post("otp/send", {}, token)).status, 200);
    assert.equal(pending.expiresAt.getTime(), expiresAt);
    pending.expiresAt = new Date(0);
    assert.equal((await post("otp/send", {}, token)).status, 401);
    assert.equal((await post("otp/verify", { code: deliveries.at(-1).code }, token)).status, 401);
  });
});

const rateLimitClocks = [
  ["hour start", Date.UTC(2026, 10, 3, 12)],
  ["inside the windows", Date.UTC(2026, 10, 3, 12, 7, 30)],
  ["60 seconds before reset", Date.UTC(2026, 10, 3, 12, 59)],
  ["30 seconds before reset", Date.UTC(2026, 10, 3, 12, 59, 30)],
  ["1 millisecond before reset", Date.UTC(2026, 10, 3, 12, 59, 59, 999)],
];

async function assertLimited(response, retryAfter) {
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), String(retryAfter));
  assert.deepEqual(await response.json(), {
    message: "Too many requests. Please try again later.", retryAfter,
  });
}

for (const [position, clockTime] of rateLimitClocks) {
  test(`HTTP per-user limits are shared between pending registrations; send and verify counters are independent (${position})`, async () => {
    await httpApp(async (post) => {
      const hourEnd = Math.floor(now / 3600000) * 3600000 + 3600000;
      const verifyEnd = Math.floor(now / 900000) * 900000 + 900000;
      const one = await authSession.createPending(user), two = await authSession.createPending(user);
      for (let i = 0; i < 5; i++) {
        const result = await post("otp/send", {}, i % 2 ? one : two);
        assert.equal(result.status, i === 0 ? 200 : 429);
        if (i > 0) {
          assert.equal(result.headers.get("Retry-After"), String(OTP_COOLDOWN_SECONDS));
          assert.equal((await result.json()).retryAfter, OTP_COOLDOWN_SECONDS);
        }
      }
      const limited = await post("otp/send", {}, two);
      await assertLimited(limited, Math.ceil((hourEnd - now) / 1000));
      const wrongCode = deliveries[0].code === "000000" ? "000001" : "000000";
      for (let i = 0; i < 10; i++) assert.equal((await post("otp/verify", { code: wrongCode }, one)).status, 400);
      await assertLimited(await post("otp/verify", { code: wrongCode }, two), Math.ceil((verifyEnd - now) / 1000));
      const sendRow = rateRows.get(`otp:send:user:${hourEnd - 3600000}:${user._id}`);
      const verifyRow = rateRows.get(`otp:verify:user:${verifyEnd - 900000}:${user._id}`);
      assert.equal(sendRow.hits, 6); assert.equal(sendRow.expiresAt.getTime(), hourEnd);
      assert.equal(verifyRow.hits, 11); assert.equal(verifyRow.expiresAt.getTime(), verifyEnd);

      if (verifyEnd < hourEnd) {
        now = verifyEnd; mock.timers.setTime(now);
        const fresh = await authSession.createPending(user);
        assert.equal((await post("otp/verify", { code: wrongCode }, fresh)).status, 400);
        await assertLimited(await post("otp/send", {}, fresh), Math.ceil((hourEnd - now) / 1000));
        assert.equal(rateRows.get(`otp:verify:user:${verifyEnd}:${user._id}`).hits, 1);
      }

      now = hourEnd; mock.timers.setTime(now);
      const fresh = await authSession.createPending(user);
      const resetSend = await post("otp/send", {}, fresh);
      // A new rate-limit bucket does not bypass the independent 60-second resend cooldown.
      const cooldownLeft = Math.max(0, Math.ceil((clockTime + OTP_COOLDOWN_SECONDS * 1000 - now) / 1000));
      assert.equal(resetSend.status, cooldownLeft ? 429 : 200);
      if (cooldownLeft) {
        assert.equal(resetSend.headers.get("Retry-After"), String(cooldownLeft));
        assert.equal((await resetSend.json()).retryAfter, cooldownLeft);
      }
      assert.equal(rateRows.get(`otp:send:user:${hourEnd}:${user._id}`).hits, 1);
      assert.equal((await post("otp/verify", { code: "bad" }, fresh)).status, 400);
      assert.equal(rateRows.get(`otp:verify:user:${hourEnd}:${user._id}`).hits, 1);
    }, clockTime);
  });

  test(`HTTP per-IP caps aggregate across accounts: 20 sends/hour and 30 verifications/15 minutes (${position})`, async () => {
    await httpApp(async (post) => {
      const hourEnd = Math.floor(now / 3600000) * 3600000 + 3600000;
      const verifyEnd = Math.floor(now / 900000) * 900000 + 900000;
      for (let i = 0; i < 20; i++) {
        user._id = String(i).padStart(24, "0");
        const token = await authSession.createPending(user);
        assert.equal((await post("otp/send", {}, token)).status, 200);
      }
      user._id = "f".repeat(24);
      const token = await authSession.createPending(user);
      await assertLimited(await post("otp/send", {}, token), Math.ceil((hourEnd - now) / 1000));
      for (let i = 0; i < 30; i++) {
        user._id = String(i).padStart(24, "0");
        const pending = await authSession.createPending(user);
        assert.equal((await post("otp/verify", { code: "bad" }, pending)).status, 400);
      }
      user._id = "f".repeat(24);
      const pending = await authSession.createPending(user);
      await assertLimited(await post("otp/verify", { code: "bad" }, pending), Math.ceil((verifyEnd - now) / 1000));
      now = verifyEnd; mock.timers.setTime(now);
      const fresh = await authSession.createPending(user);
      assert.equal((await post("otp/verify", { code: "bad" }, fresh)).status, 400);
      if (verifyEnd < hourEnd) {
        await assertLimited(await post("otp/send", {}, fresh), Math.ceil((hourEnd - now) / 1000));
        now = hourEnd; mock.timers.setTime(now);
      }
      const nextHour = await authSession.createPending(user);
      assert.equal((await post("otp/send", {}, nextHour)).status, 200);
    }, clockTime);
  });
}
