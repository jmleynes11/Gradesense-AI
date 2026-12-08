const mongoose = require("mongoose");

const otpSchema = new mongoose.Schema({
  // Deterministic identifier enforces one record per user and purpose, even before index creation.
  _id: String,
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  purpose: { type: String, required: true },
  codeHash: String,
  revision: { type: String, required: true },
  pendingId: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  lastSentAt: { type: Date, required: true },
});
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("Otp", otpSchema);
