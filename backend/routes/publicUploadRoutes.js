const express = require("express");
const path = require("node:path");
const User = require("../models/User");
const { profilePhotoPath } = require("../utils/storedFiles");

const router = express.Router();
// Only profile photos are public. Never mount the uploads root: it contains legacy reports.
router.use("/profile-photos", async (req, res, next) => {
  const photo = "/uploads/profile-photos" + req.path;
  if (!profilePhotoPath(photo) || !await User.exists({ profileImage: photo, deletedAt: { $exists: false } })) {
    return res.sendStatus(404);
  }
  next();
}, express.static(path.join(__dirname, "../uploads/profile-photos")));

module.exports = router;
