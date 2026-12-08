const mongoose = require("mongoose");

const revokedTokenSchema = new mongoose.Schema({
  // Store a digest, never the bearer credential itself.
  _id: String,
  expiresAt: Date,
});
revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("RevokedToken", revokedTokenSchema);
