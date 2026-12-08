// A compound sparse index still indexes every record containing `teacher`.
// Build its replacement before removing the legacy constraint; no documents change.
async function ensureAssessmentHashIndex(connection) {
  const collection = connection.collection("assessments");
  await collection.createIndex({ teacher: 1, pdfHash: 1 }, {
    name: "teacher_pdfHash_present_unique", unique: true,
    partialFilterExpression: { pdfHash: { $type: "string" } },
  });
  const indexes = await collection.indexes();
  for (const index of indexes) {
    if (index.name === "teacher_1_pdfHash_1" && index.unique && index.sparse
      && JSON.stringify(index.key) === JSON.stringify({ teacher: 1, pdfHash: 1 })) {
      await collection.dropIndex(index.name);
    }
  }
}

module.exports = { ensureAssessmentHashIndex };
