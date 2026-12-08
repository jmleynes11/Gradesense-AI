const rateLimit = require("express-rate-limit");

const emailRequests = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10,
  standardHeaders: "draft-8", legacyHeaders: false,
  message: { message: "Too many verification email requests. Please try again in 15 minutes." },
});

const verificationAttempts = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 30,
  standardHeaders: "draft-8", legacyHeaders: false,
  message: { message: "Too many verification attempts. Please try again in 15 minutes." },
});

module.exports = { emailRequests, verificationAttempts };
