const { mock } = require("node:test");
const jwt = require("jsonwebtoken");
const authSession = require("../../services/authSession");
const otpService = require("../../services/otpService");

// Signup validation tests isolate delivery/storage; OTP integration tests exercise them.
function mockRegistrationChallenge() {
  mock.method(authSession, "createPending", async (user, jti) => jwt.sign({ id: user._id, stage: "registration_pending" }, process.env.JWT_SECRET || "dev_secret", { jwtid: jti, expiresIn: "15m" }));
  mock.method(otpService, "issueOtp", async (_user, _purpose, _pendingId, _now, deliver) => {
    await deliver("012345");
    return { retryAfter: 60, expiresInMinutes: 5 };
  });
}

module.exports = { mockRegistrationChallenge };
