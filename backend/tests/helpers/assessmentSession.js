const Session = require("../../models/AssessmentSession");

// Existing grading tests now exercise the persisted attempt freeze as well.
function mockAssessmentSession(mock, source) {
  let stored;
  mock.method(Session, "findOne", async (key) => {
    const value = source();
    stored = value && { _id: "507f1f77bcf86cd799439099", ...key, ...value };
    return stored;
  });
  mock.method(Session, "exists", async () => !!source());
  mock.method(Session, "findOneAndUpdate", async (_filter, update) => {
    if (!stored) return null;
    Object.assign(stored, update.$set);
    for (const [key, count] of Object.entries(update.$inc || {})) stored[key] = (stored[key] || 0) + count;
    return stored;
  });
  mock.method(Session, "updateOne", async (_filter, update) => {
    if (stored) Object.assign(stored, update.$set);
    return { matchedCount: stored ? 1 : 0 };
  });
}

module.exports = { mockAssessmentSession };
