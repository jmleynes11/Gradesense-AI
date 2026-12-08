const User = require("../models/User");
const emailService = require("../services/emailService");
const { pendingPublicSignup, RESEND_COOLDOWN_MS, validEmail, hashToken, createVerification } = require("../utils/emailVerification");

const resendMessage = "If this email belongs to a pending public signup, a verification email has been requested. Check your inbox and spam folder. Allow a minute before requesting another email.";

async function verifyEmail(req, res) {
  res.set("Cache-Control", "no-store");
  const token = req.body?.token;
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ code: "INVALID_VERIFICATION_TOKEN", message: "This verification link is invalid or has already been used. Request a new verification email." });
  }
  const filter = { ...pendingPublicSignup, emailVerificationTokenHash: hashToken(token) };
  // Consuming and verifying atomically prevents replay and concurrent reuse.
  const user = await User.findOneAndUpdate({ ...filter, emailVerificationExpires: { $gt: new Date() } }, {
    $set: { emailVerified: true },
    $unset: { emailVerificationTokenHash: 1, emailVerificationExpires: 1, emailVerificationSentAt: 1 },
  }, { returnDocument: 'after' });
  if (user) return res.json({ message: "Email verified successfully. You can now log in." });
  if (await User.exists({ ...filter, emailVerificationExpires: { $lte: new Date() } })) {
    return res.status(410).json({ code: "VERIFICATION_EXPIRED", message: "This verification link has expired. Request a new verification email." });
  }
  return res.status(400).json({ code: "INVALID_VERIFICATION_TOKEN", message: "This verification link is invalid or has already been used. Request a new verification email." });
}

async function resendVerification(req, res) {
  res.set("Cache-Control", "no-store");
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!validEmail(email)) return res.status(400).json({ code: "INVALID_EMAIL", message: "Enter a valid email address." });
  emailService.assertConfigured();
  const verification = createVerification();
  // This condition never matches legacy, admin-created, admin, or verified accounts.
  const user = await User.findOneAndUpdate({
    email, ...pendingPublicSignup,
    $or: [
      { emailVerificationSentAt: { $exists: false } },
      { emailVerificationSentAt: { $lte: new Date(Date.now() - RESEND_COOLDOWN_MS) } },
    ],
  }, { $set: verification.fields }, { returnDocument: 'after' });
  if (user) {
    try { await emailService.sendVerificationEmail(user.email, verification.token); }
    catch (error) {
      const failure = emailService.reportFailure(error, "resend");
      return res.status(failure.status).json({ code: failure.code, message: failure.message, emailSent: false });
    }
  }
  // Neutral response for excluded, absent, throttled accounts and accepted sends.
  return res.json({ message: resendMessage });
}

module.exports = { verifyEmail, resendVerification };
