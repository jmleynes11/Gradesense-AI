const crypto = require("node:crypto");

const VERIFICATION_TTL_MS = 30 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const pendingPublicSignup = { emailVerificationRequired: true, emailVerified: false, role: { $in: ["teacher", "student"] } };

function validEmail(email) {
  return typeof email === "string" && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function createVerification() {
  const token = crypto.randomBytes(32).toString("hex");
  const sentAt = new Date();
  return {
    token,
    fields: {
      emailVerificationTokenHash: hashToken(token),
      emailVerificationExpires: new Date(sentAt.getTime() + VERIFICATION_TTL_MS),
      emailVerificationSentAt: sentAt,
    },
  };
}

module.exports = { VERIFICATION_TTL_MS, RESEND_COOLDOWN_MS, pendingPublicSignup, validEmail, hashToken, createVerification };
