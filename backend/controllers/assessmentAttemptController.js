const Assessment = require("../models/Assessment");
const AssessmentSession = require("../models/AssessmentSession");
const Subject = require("../models/Subject");
const attempts = require("../services/assessmentAttemptService");
const { objectId } = require("../utils/queryOptions");

function handle(action) {
  return async (req, res) => {
    const assessment = await Assessment.findById(objectId(req.params.id, "assessment")).populate("questions");
    if (!assessment) return res.status(404).json({ message: "Assessment not found" });
    if (!await Subject.exists({ _id: assessment.subjectRef, students: req.user._id })) {
      return res.status(403).json({ message: "You are not assigned to this assessment's subject." });
    }
    const session = await AssessmentSession.findOne({ assessment: assessment._id, student: req.user._id });
    if (!session || (req.method !== "GET" && String(session._id) !== req.body.attemptId)) {
      return res.status(403).json({ message: "An active assessment attempt is required." });
    }
    if (req.method !== "GET" && assessment.status !== "published") {
      return res.status(403).json({ message: "This assessment is closed." });
    }
    try { res.json(await action(assessment, session, req.body)); }
    catch (error) {
      if (!error.status) throw error;
      res.status(error.status).json({ message: error.message, code: error.code });
    }
  };
}

module.exports = { state: handle(attempts.state), saveDraft: handle(attempts.saveDraft), recordViolation: handle(attempts.recordViolation) };
