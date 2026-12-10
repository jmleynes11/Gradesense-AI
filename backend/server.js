const express = require("express");
const dotenv = require("dotenv");
const cors = require("cors");
const path = require("path");
const http = require("http");
const { Server } = require("socket.io");
const connectDB = require("./config/db");
const { initNotifications } = require("./services/notificationService");
const { startNotificationReminders } = require("./services/notificationReminders");

dotenv.config({ path: path.join(__dirname, ".env") });
require("./config/otp").assertOtpConfigured();
const { startSubmissionGrading } = require("./services/submissionGrading");
const frontendOrigin = process.env.NODE_ENV === "production" ? new URL(process.env.FRONTEND_URL).origin : "*";

const databaseReady = connectDB().then(async () => {
  // Ensure shared limiter and expiry indexes also exist when autoIndex is disabled.
  await require("./models/Otp").createIndexes();
  await require("./models/PendingAuth").createIndexes();
  await require("./models/OtpRateLimit").createIndexes();
  await require("./models/RevokedToken").createIndexes();
  startSubmissionGrading();
  await require("./models/AssessmentSession").createIndexes();
  await require("./models/Submission").createIndexes();
  require("./services/assessmentAttemptService").startAssessmentAttemptRecovery();
  startNotificationReminders();
});

const app = express();

app.use(cors({
  origin: frontendOrigin === "*" ? "*" : (origin, callback) => callback(null, origin === frontendOrigin),
  exposedHeaders: ["Retry-After"],
}));
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => { req.body ??= {}; next(); });
app.use("/uploads", require("./routes/publicUploadRoutes"));

app.get("/", (req, res) => {
  res.send("GradeSense AI API is running");
});

app.get("/api/health", (req, res) => {
  res.set("Cache-Control", "no-store").json({ service: "gradesense-api" });
});

app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/subjects", require("./routes/subjectRoutes"));
app.use("/api/assessments", require("./routes/assessmentRoutes"));
app.use("/api/questions", require("./routes/questionRoutes"));
app.use("/api/submissions", require("./routes/submissionRoutes"));
app.use("/api/student", require("./routes/studentRoutes"));
app.use("/api/ai", require("./routes/aiRoutes"));
app.use("/api/admin", require("./routes/adminRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
app.use("/api/notifications", require("./routes/notificationRoutes"));
app.use("/api/quiz-games", require("./routes/quizGameRoutes"));

app.use("/api", (req, res) => {
  res.status(404).json({ code: "API_ENDPOINT_NOT_FOUND", message: "API endpoint not found." });
});
app.use(require("./middleware/errorHandler"));

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: frontendOrigin }
});
initNotifications(io);

databaseReady.then(() => {
  server.listen(PORT, () => console.log(`Server listening on port ${PORT}`));
}).catch(() => {
  console.error("Database index initialization failed. Check MongoDB access and index permissions.");
  process.exit(1);
});
