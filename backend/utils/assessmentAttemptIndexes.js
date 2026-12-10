const AssessmentSession = require("../models/AssessmentSession");
const Submission = require("../models/Submission");

async function ensureAssessmentAttemptIndexes() {
  for (const model of [AssessmentSession, Submission]) {
    // Keep the existing uniqueness guarantee until the replacement is ready.
    await model.createIndexes();
    const indexes = await model.collection.indexes();
    for (const index of indexes) {
      if (index.unique && index.key.assessment === 1 && index.key.student === 1
        && Object.keys(index.key).length === 2) {
        try {
          await model.collection.dropIndex(index.name);
        } catch (error) {
          if (error.code !== 27) throw error; // Another server dropped this index.
        }
      }
    }
  }
}

module.exports = { ensureAssessmentAttemptIndexes };
