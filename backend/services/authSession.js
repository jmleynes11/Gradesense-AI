const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");
const PendingAuth = require("../models/PendingAuth");
const User = require("../models/User");
const { PENDING_AUTH_MINUTES } = require("../config/otp");

async function createPending(user, jti = randomUUID()) {
  await PendingAuth.create({ _id: jti, user: user._id, expiresAt: new Date(Date.now() + PENDING_AUTH_MINUTES * 60000) });
  return jwt.sign({ id: user._id, stage: "registration_pending" }, process.env.JWT_SECRET || "dev_secret", { jwtid: jti, expiresIn: `${PENDING_AUTH_MINUTES}m` });
}

function signSession(user) {
  return jwt.sign({ id: user._id, role: user.role, stage: "authenticated" }, process.env.JWT_SECRET || "dev_secret", { jwtid: randomUUID(), expiresIn: "7d" });
}

async function requirePending(req, res, next) {
  res.set("Cache-Control", "no-store");
  try {
    const header = req.headers.authorization || "";
    const decoded = jwt.verify(header.startsWith("Bearer ") ? header.slice(7) : "", process.env.JWT_SECRET || "dev_secret");
    if (decoded.stage !== "registration_pending" || typeof decoded.jti !== "string") throw new Error();
    const pending = await PendingAuth.findOne({ _id: decoded.jti, user: decoded.id, expiresAt: { $gt: new Date() } });
    if (!pending) throw new Error();
    const user = await User.findById(decoded.id).select("+emailVerificationRequired +emailVerified");
    if (!user || !user.isActive || !["teacher", "student"].includes(user.role) || user.emailVerificationRequired !== true || user.emailVerified !== false) throw new Error();
    req.user = user;
    req.pendingId = decoded.jti;
    next();
  } catch {
    res.status(401).json({ message: "Registration verification expired or is complete. Use your verification email or request a new one." });
  }
}

async function consumePending(id) {
  return PendingAuth.findOneAndDelete({ _id: id, expiresAt: { $gt: new Date() } });
}

module.exports = { createPending, signSession, requirePending, consumePending };
