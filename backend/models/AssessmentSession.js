const mongoose = require("mongoose");

// Starting an assessment must not create a submission or affect grade records.
// The unique key also makes retries and simultaneous starts resume one clock.
const schema = new mongoose.Schema({
  assessment: { type: mongoose.Schema.Types.ObjectId, ref: "Assessment", required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  reopenRound: Number,
  attemptNumber: { type: Number, default: 1 },
  assessmentVersion: {
    questions: [{ type: mongoose.Schema.Types.ObjectId, ref: "Question" }],
    settings: mongoose.Schema.Types.Mixed,
  },
  startedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  status: { type: String, enum: ["active", "submitting", "submitted", "cancelled"], default: "active" },
  draftAnswers: [{ _id: false, question: { type: mongoose.Schema.Types.ObjectId, ref: "Question" }, answer: mongoose.Schema.Types.Mixed }],
  draftRevision: { type: Number, default: 0 },
  lastDraftSaveId: String,
  fullscreenExitCount: { type: Number, default: 0, min: 0, max: 3 },
  fullscreenWarningUntil: Date,
  violationCount: { type: Number, default: 0, min: 0, max: 3 },
  violations: [{ _id: false, eventId: String, recordedAt: Date, kind: { type: String, enum: ["fullscreen", "tab_hidden"] } }],
  submissionReason: { type: String, enum: ["normal", "tab_switch_limit", "fullscreen_limit", "time_expired"] },
  submission: { type: mongoose.Schema.Types.ObjectId, ref: "Submission" },
});
schema.index({ assessment: 1, student: 1, reopenRound: 1 }, { unique: true });
schema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.model("AssessmentSession", schema);
