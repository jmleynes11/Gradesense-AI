const { createHash } = require("node:crypto");
const jwt = require("jsonwebtoken");
const RevokedToken = require("../models/RevokedToken");

function tokenDigest(token) {
  return createHash("sha256").update(token).digest("hex");
}

async function verifySessionToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET || "dev_secret");
  if (decoded.stage !== undefined && decoded.stage !== "authenticated") throw new Error("Incomplete authentication");
  if (await RevokedToken.exists({ _id: tokenDigest(token) })) throw new Error("Session revoked");
  return decoded;
}

async function revokeSessionToken(token, claims) {
  // Legacy tokens without an expiry must retain their revocation indefinitely.
  const fields = Number.isFinite(claims.exp) ? { expiresAt: new Date(claims.exp * 1000) } : {};
  await RevokedToken.updateOne({ _id: tokenDigest(token) }, { $setOnInsert: fields }, { upsert: true });
}

module.exports = { verifySessionToken, revokeSessionToken };
