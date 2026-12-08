const express = require("express");
const path = require("node:path");

const router = express.Router();
// Only profile photos are public. Never mount the uploads root: it contains legacy reports.
router.use("/profile-photos", express.static(path.join(__dirname, "../uploads/profile-photos")));

module.exports = router;
