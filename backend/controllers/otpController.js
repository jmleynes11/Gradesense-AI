const otpService = require("../services/otpService");
const authSession = require("../services/authSession");
const User = require("../models/User");
const { pendingPublicSignup } = require("../utils/emailVerification");

async function sendOtp(req, res) {
  try {
    res.json(await otpService.issueOtp(req.user, "email_verification", req.pendingId));
  } catch (error) {
    if (error.status === 429) {
      return res.set("Retry-After", String(error.retryAfter)).status(429).json({ message: error.message, retryAfter: error.retryAfter });
    }
    if (typeof error.code === "string" && error.code.startsWith("EMAIL_")) {
      return res.status(503).json({ code: error.code, message: "Unable to send the verification email. Please try again later." });
    }
    console.error(JSON.stringify({ event: "otp_issue_failed" }));
    res.status(503).json({ code: "API_UNAVAILABLE", message: "Unable to send a code. Please try again later." });
  }
}

async function verifyOtp(req, res) {
  const invalid = () => res.status(400).json({ code: "OTP_INVALID_OR_EXPIRED", message: "Invalid or expired code" });
  const code = req.body?.code;
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return invalid();
  try {
    if (!(await otpService.verifyOtp(req.user._id, "email_verification", req.pendingId, code))) return invalid();
    if (!(await authSession.consumePending(req.pendingId))) return invalid();
    const user = await User.findOneAndUpdate({ _id: req.user._id, isActive: true, ...pendingPublicSignup }, {
      $set: { emailVerified: true },
      $unset: { emailVerificationTokenHash: 1, emailVerificationExpires: 1, emailVerificationSentAt: 1 },
    }, { returnDocument: "after" });
    if (!user) return invalid();
    res.json({ message: "Email verified successfully. Registration is complete. You can now log in." });
  } catch {
    console.error(JSON.stringify({ event: "otp_verification_failed" }));
    res.status(503).json({ code: "API_UNAVAILABLE", message: "Unable to verify the code. Please try again later." });
  }
}

module.exports = { sendOtp, verifyOtp };
