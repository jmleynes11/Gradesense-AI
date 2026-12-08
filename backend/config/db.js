// config/db.js
const mongoose = require("mongoose");

async function connectDB() {
  try {
    if (!process.env.MONGO_URI) {
      console.warn("MONGO_URI is missing. API will start, but database calls will fail.");
      return;
    }

    await mongoose.connect(process.env.MONGO_URI);
    await require("../utils/assessmentHashIndex").ensureAssessmentHashIndex(mongoose.connection);

    console.log("MongoDB connected successfully.");
  } catch (error) {
    console.error("MongoDB connection failed:");
    console.error("Check database connectivity, credentials, and index permissions.");
    process.exit(1);
  }
}

module.exports = connectDB;
