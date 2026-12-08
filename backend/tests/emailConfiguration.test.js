const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const service = require("../services/emailService");
const original = { ...process.env };
beforeEach(() => {
  Object.assign(process.env, { NODE_ENV: "test", BREVO_API_KEY: "test-key", BREVO_SENDER_EMAIL: "verify@example.test", BREVO_SENDER_NAME: "GradeSense AI" });
  delete process.env.FRONTEND_URL; delete process.env.APP_NAME;
  mock.method(console, "error", () => {});
});
afterEach(() => {
  mock.restoreAll();
  for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
  Object.assign(process.env, original);
});
test("frontend defaults locally and requires public HTTPS in production", () => {
  assert.equal(service.assertConfigured().frontend.href, "http://localhost:5173/");
  process.env.NODE_ENV = "production";
  assert.throws(() => service.assertConfigured(), { code: "EMAIL_CONFIG_MISSING", fields: ["FRONTEND_URL"] });
  for (const value of ["invalid", "http://app.example.test", "https://user:secret@app.example.test", "https://localhost/", "http://127.0.0.1:5173/", "https://[::1]/"]) {
    process.env.FRONTEND_URL = value;
    assert.throws(() => service.assertConfigured(), { code: "EMAIL_CONFIG_INVALID", fields: ["FRONTEND_URL"] });
  }
  process.env.FRONTEND_URL = " https://app.example.test/school/?old=value#old ";
  assert.equal(service.assertConfigured().frontend.href, "https://app.example.test/school/");
});
test("invalid or partial Brevo settings fail before sending without SMTP fallback", async () => {
  const send = mock.method(globalThis, "fetch", async () => Response.json({ messageId: "accepted" }));
  for (const [key, value] of [["BREVO_API_KEY", "bad\nkey"], ["BREVO_SENDER_EMAIL", "invalid"], ["BREVO_SENDER_EMAIL", "a@example.test\r\nBcc: b@example.test"], ["BREVO_SENDER_NAME", "App\r\nInjected"], ["APP_NAME", "App\r\nInjected"]]) {
    const previous = process.env[key]; process.env[key] = value;
    await assert.rejects(service.sendOtpEmail("recipient@example.test", "123456", "email_verification"), { code: "EMAIL_CONFIG_INVALID", fields: [key] });
    if (previous === undefined) delete process.env[key]; else process.env[key] = previous;
  }
  for (const key of ["BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME"]) {
    const previous = process.env[key]; process.env[key] = " ";
    assert.throws(() => service.assertConfigured(), { code: "EMAIL_CONFIG_MISSING", fields: [key] }); process.env[key] = previous;
  }
  assert.equal(send.mock.callCount(), 0);
});
test("one Brevo request sends both email parts, OTP and preserved localhost verification link", async () => {
  process.env.BREVO_API_KEY = " test-key "; process.env.BREVO_SENDER_EMAIL = " verify@example.test ";
  const send = mock.method(globalThis, "fetch", async () => Response.json({ messageId: "accepted" }, { status: 201 }));
  assert.equal(service.assertConfigured().provider, "brevo");
  assert.deepEqual(await service.sendVerificationEmail("recipient@example.test", "a".repeat(64), "012345"), { messageId: "accepted" });
  assert.equal(send.mock.callCount(), 1);
  const [url, options] = send.mock.calls[0].arguments;
  assert.equal(url, "https://api.brevo.com/v3/smtp/email"); assert.equal(options.method, "POST");
  assert.equal(options.headers["api-key"], "test-key"); assert.ok(options.signal instanceof AbortSignal);
  const message = JSON.parse(options.body);
  assert.deepEqual(message.sender, { email: "verify@example.test", name: "GradeSense AI" });
  assert.deepEqual(message.to, [{ email: "recipient@example.test" }]);
  for (const part of [message.textContent, message.htmlContent]) {
    assert.match(part, /012345/); assert.match(part, /5 minutes/); assert.match(part, /30 minutes/);
    assert.ok(part.includes(`http://localhost:5173/#verify-email?token=${"a".repeat(64)}`)); assert.doesNotMatch(part, /test-key/);
  }
  assert.doesNotMatch(message.subject, /012345/);
});
test("Brevo error categories redact provider messages and unknown error codes", async () => {
  const send = mock.method(globalThis, "fetch", async () => ({}));
  for (const [status, code, expected] of [[401, "unauthorized", "EMAIL_BREVO_AUTH_FAILED"], [403, "permission_denied", "EMAIL_BREVO_FORBIDDEN"], [429, "rate_limit_exceeded", "EMAIL_BREVO_RATE_LIMITED"], [400, "not_enough_credits", "EMAIL_BREVO_RATE_LIMITED"], [400, "invalid_parameter", "EMAIL_DELIVERY_FAILED"], [500, "secret-code", "EMAIL_DELIVERY_FAILED"]]) {
    send.mock.mockImplementation(async () => Response.json({ code, message: "secret-api-key 123456 recipient@example.test" }, { status }));
    await assert.rejects(service.sendOtpEmail("recipient@example.test", "123456", "email_verification"), error => {
      const safe = service.reportFailure(error, "registration");
      assert.equal(safe.code, expected); assert.equal(safe.providerStatus, status);
      assert.equal(safe.providerError, code === "secret-code" ? undefined : code); return true;
    });
  }
  for (const call of console.error.mock.calls) assert.doesNotMatch(call.arguments[0], /secret-api-key|123456|recipient@example|secret-code/);
});
test("empty or malformed acceptance, network errors and timeouts never report success or retry", async () => {
  const send = mock.method(globalThis, "fetch", async () => ({}));
  for (const response of [Response.json({}), Response.json({ messageId: " " }), new Response("invalid JSON", { status: 201 }), new Response("unavailable", { status: 503 })]) {
    send.mock.mockImplementation(async () => response);
    await assert.rejects(service.sendOtpEmail("recipient@example.test", "123456", "email_verification"), { code: "EMAIL_DELIVERY_FAILED" });
  }
  for (const error of [new TypeError("private network details"), new DOMException("private timeout", "TimeoutError"), new DOMException("private abort", "AbortError")]) {
    send.mock.mockImplementation(async () => { throw error; });
    const before = send.mock.callCount();
    await assert.rejects(service.sendOtpEmail("recipient@example.test", "123456", "email_verification"), { code: "EMAIL_BREVO_CONNECTION_FAILED" });
    assert.equal(send.mock.callCount(), before + 1);
  }
});
