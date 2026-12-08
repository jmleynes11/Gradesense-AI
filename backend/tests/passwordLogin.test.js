const { test, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const auth = require("../controllers/authController");
const authSession = require("../services/authSession");
const emailService = require("../services/emailService");
const otpService = require("../services/otpService");

afterEach(() => mock.restoreAll());
function response() {
  return { statusCode: 200, set() { return this; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test("existing users of every role log in with password alone while email/OTP services are unavailable", async () => {
  mock.method(emailService, "assertConfigured", () => assert.fail("Login must not depend on email configuration"));
  mock.method(emailService, "sendOtpEmail", () => assert.fail("Login must not send email"));
  mock.method(otpService, "issueOtp", () => assert.fail("Login must not issue OTP"));
  mock.method(authSession, "createPending", () => assert.fail("Login must not create pending authentication"));
  const audit = mock.method(AuditLog, "create", async () => ({}));
  const find = mock.method(User, "findOne", () => ({}));
  for (const role of ["admin", "teacher", "student"]) {
    for (const verification of [{}, { emailVerificationRequired: true, emailVerified: true }]) {
      const user = { _id: "507f1f77bcf86cd799439011", email: "user@example.test", role, isActive: true, ...verification,
        matchPassword: async (value) => value === "correct-password", save: async () => {} };
      find.mock.mockImplementation(() => ({ select: async () => user }));
      const res = response(); await auth.login({ body: { email: " USER@example.test ", password: "correct-password" } }, res);
      assert.equal(res.statusCode, 200); assert.equal(res.body.user.role, role);
      assert.equal(res.body.otpRequired, undefined); assert.equal(res.body.pendingToken, undefined);
      assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET || "dev_secret").stage, "authenticated");
      assert.ok(user.lastLoginAt instanceof Date);
      const wrong = response(); await auth.login({ body: { email: user.email, password: "wrong" } }, wrong);
      assert.equal(wrong.statusCode, 401); assert.equal(wrong.body.token, undefined);
      user.isActive = false;
      const disabled = response(); await auth.login({ body: { email: user.email, password: "correct-password" } }, disabled);
      assert.equal(disabled.statusCode, 401); assert.equal(disabled.body.token, undefined);
    }
  }
  assert.equal(audit.mock.callCount(), 6);
});
