const express = require("express");
const { register, login, logout, me, updateProfile, changePassword, updateProfileImage, removeProfileImage } = require("../controllers/authController");
const { protect } = require("../middleware/authMiddleware");
const profileImageUpload = require("../middleware/profileImageUpload");
const { verifyEmail, resendVerification } = require("../controllers/emailVerificationController");
const { emailRequests, verificationAttempts } = require("../middleware/emailVerificationLimiter");
const { requirePending } = require("../services/authSession");
const { sendOtp, verifyOtp } = require("../controllers/otpController");
const { otpSendLimits, otpVerifyLimits } = require("../middleware/otpLimiter");

const router = express.Router();

router.post("/register", emailRequests, register);
router.post("/verify-email", verificationAttempts, verifyEmail);
router.post("/resend-verification", emailRequests, resendVerification);
router.post("/login", login);
router.post("/otp/send", requirePending, ...otpSendLimits, sendOtp);
router.post("/otp/verify", requirePending, ...otpVerifyLimits, verifyOtp);
router.get("/me", protect, me);
router.put("/profile", protect, updateProfile);
router.put("/password", protect, changePassword);
router.put("/profile-image", protect, profileImageUpload.single("profileImage"), updateProfileImage);
router.delete("/profile-image", protect, removeProfileImage);
router.post("/logout", protect, logout);

module.exports = router;
