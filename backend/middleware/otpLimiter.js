const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const OtpRateLimit = require("../models/OtpRateLimit");

// Express-rate-limit Store contract backed by the existing MongoDB database.
class MongoOtpStore {
  constructor(prefix) { this.prefix = prefix; this.localKeys = false; }
  init(options) { this.windowMs = options.windowMs; }
  async increment(key) {
    const now = Date.now(), start = Math.floor(now / this.windowMs) * this.windowMs;
    const _id = `${this.prefix}:${start}:${key}`, expiresAt = new Date(start + this.windowMs);
    let row;
    try {
      row = await OtpRateLimit.findOneAndUpdate({ _id }, { $inc: { hits: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: 'after' });
    } catch (error) {
      if (error.code !== 11000) throw error;
      row = await OtpRateLimit.findOneAndUpdate({ _id }, { $inc: { hits: 1 } }, { returnDocument: 'after' });
    }
    return { totalHits: row.hits, resetTime: row.expiresAt };
  }
  async decrement(key) {
    const start = Math.floor(Date.now() / this.windowMs) * this.windowMs;
    await OtpRateLimit.updateOne({ _id: `${this.prefix}:${start}:${key}`, hits: { $gt: 0 } }, { $inc: { hits: -1 } });
  }
  async resetKey(key) {
    const start = Math.floor(Date.now() / this.windowMs) * this.windowMs;
    await OtpRateLimit.deleteOne({ _id: `${this.prefix}:${start}:${key}` });
  }
}

function limiter(operation, scope, windowMs, limit) {
  return rateLimit({
    windowMs, limit, store: new MongoOtpStore(`otp:${operation}:${scope}`),
    keyGenerator: scope === "user" ? (req) => String(req.user._id) : (req) => ipKeyGenerator(req.ip),
    standardHeaders: "draft-8", legacyHeaders: false,
    handler(req, res) {
      const retryAfter = Math.max(1, Math.ceil((req.rateLimit.resetTime.getTime() - Date.now()) / 1000));
      res.set("Retry-After", String(retryAfter)).status(429).json({ message: "Too many requests. Please try again later.", retryAfter });
    },
  });
}

const otpSendLimits = [limiter("send", "ip", 3600000, 20), limiter("send", "user", 3600000, 5)];
const otpVerifyLimits = [limiter("verify", "ip", 900000, 30), limiter("verify", "user", 900000, 10)];
module.exports = { MongoOtpStore, otpSendLimits, otpVerifyLimits };
