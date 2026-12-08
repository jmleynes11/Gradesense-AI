const OTP_TTL_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_COOLDOWN_SECONDS = 60;
const PENDING_AUTH_MINUTES = 15;

function assertOtpConfigured() {
  const missing = ["BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME", "OTP_SECRET", "JWT_SECRET", "MONGO_URI"].filter((key) => !process.env[key]?.trim());
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(", ")}. Add them to backend/.env or the backend host's environment.`);
  // Require 32 random bytes encoded as hex, avoiding ambiguous character/byte lengths.
  if (!/^[a-f\d]{64,}$/i.test(process.env.OTP_SECRET) || process.env.OTP_SECRET.length % 2) {
    throw new Error("OTP_SECRET must contain at least 32 random bytes encoded as hex (64 or more hex characters).");
  }
  require("../services/emailService").assertConfigured();
}

module.exports = { OTP_TTL_MINUTES, OTP_MAX_ATTEMPTS, OTP_COOLDOWN_SECONDS, PENDING_AUTH_MINUTES, assertOtpConfigured };
