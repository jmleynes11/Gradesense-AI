const crypto = require("node:crypto");
const { randomUUID, createHmac, timingSafeEqual } = crypto;
const Otp = require("../models/Otp");
const emailService = require("./emailService");
const { OTP_TTL_MINUTES, OTP_MAX_ATTEMPTS, OTP_COOLDOWN_SECONDS } = require("../config/otp");

function generateCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

function hashCode(userId, purpose, code) {
  return createHmac("sha256", Buffer.from(process.env.OTP_SECRET, "hex")).update(`${userId}:${purpose}:${code}`).digest("hex");
}

function cooldown(lastSentAt, now) {
  return Math.max(0, Math.ceil((new Date(lastSentAt).getTime() + OTP_COOLDOWN_SECONDS * 1000 - now) / 1000));
}

async function issueOtp(user, purpose, pendingId, now = Date.now(), deliver) {
  const code = generateCode(), revision = randomUUID(), id = `${user._id}:${purpose}`;
  const fields = {
    user: user._id, purpose, pendingId, revision, codeHash: hashCode(user._id, purpose, code), attempts: 0,
    expiresAt: new Date(now + OTP_TTL_MINUTES * 60000), lastSentAt: new Date(now),
  };
  // A competing upsert on the same _id loses with E11000. It must never overwrite the winner.
  try {
    await Otp.findOneAndUpdate({ _id: id, $or: [
      { lastSentAt: { $lte: new Date(now - OTP_COOLDOWN_SECONDS * 1000) } }, { lastSentAt: { $exists: false } },
    ] }, { $set: fields }, { upsert: true, returnDocument: 'after' });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const current = await Otp.findById(id).lean();
    const retryAfter = current ? cooldown(current.lastSentAt, now) : OTP_COOLDOWN_SECONDS;
    throw Object.assign(new Error("Too many requests. Wait before requesting another code."), { status: 429, retryAfter: Math.max(1, retryAfter) });
  }
  try {
    if (deliver) await deliver(code);
    else await emailService.sendOtpEmail(user.email, code, purpose);
  } catch (error) {
    // Never delete a newer issuance and never log a provider response that may echo the code.
    await Otp.deleteOne({ _id: id, revision });
    const safe = emailService.classifyFailure(error);
    console.error(JSON.stringify({ event: "otp_email_send_failed", code: safe.code, fields: safe.fields, providerError: safe.providerError, providerStatus: safe.providerStatus }));
    throw Object.assign(safe, { message: "Unable to send a code. Please try again later." });
  }
  return { message: "A verification code has been sent.", retryAfter: cooldown(fields.lastSentAt, Math.max(now, Date.now())), expiresInMinutes: OTP_TTL_MINUTES };
}

async function verifyOtp(userId, purpose, pendingId, code, now = Date.now()) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
  const id = `${userId}:${purpose}`;
  // Every eligible comparison reserves an attempt atomically, including the successful attempt.
  const record = await Otp.findOneAndUpdate({
    _id: id, pendingId, codeHash: { $exists: true }, attempts: { $lt: OTP_MAX_ATTEMPTS }, expiresAt: { $gt: new Date(now) },
  }, { $inc: { attempts: 1 } }, { returnDocument: 'after' });
  if (!record) return false;
  const actual = Buffer.from(record.codeHash, "hex"), expected = Buffer.from(hashCode(userId, purpose, code), "hex");
  const matches = actual.length === expected.length && timingSafeEqual(actual, expected);
  if (!matches) {
    if (record.attempts >= OTP_MAX_ATTEMPTS) await Otp.updateOne({ _id: id, revision: record.revision }, { $unset: { codeHash: 1 } });
    return false;
  }
  // Compare-and-swap: exactly one request can consume this revision. A resend, expiry,
  // or another reserved attempt invalidates this snapshot. Retain lastSentAt for cooldown.
  const consumed = await Otp.updateOne({
    _id: id, revision: record.revision, attempts: record.attempts, codeHash: record.codeHash,
    expiresAt: { $gt: new Date(Math.max(now, Date.now())) },
  }, { $unset: { codeHash: 1 } });
  return consumed.modifiedCount === 1;
}

module.exports = { generateCode, hashCode, issueOtp, verifyOtp };
