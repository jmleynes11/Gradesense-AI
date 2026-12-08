# GradeSense AI architecture

Generated from the current working tree on 7 November 2026, including the current email verification and OTP implementation. This is a logical architecture diagram, not a verified production deployment diagram.

![GradeSense AI system architecture](gradesense-ai-architecture.png)

Files:

- `gradesense-ai-architecture.png`: presentation-ready raster diagram.
- `gradesense-ai-architecture.svg`: scalable, editable vector diagram.
- `gradesense-ai-architecture.mmd`: editable Mermaid source with more explicit component connections.
- `preview.html`: standalone browser preview.
- `generate-diagram.cjs`: regenerates the SVG and HTML with Node.js.
- `render-png.ps1`: renders the SVG primitives to PNG using Windows System.Drawing.

Regenerate with `node output/architecture/generate-diagram.cjs`, then run `./output/architecture/render-png.ps1` in PowerShell from the repository root.

## Architecture

GradeSense AI is a MERN application: a React/Vite browser client, a Node.js/Express API, and MongoDB accessed through Mongoose. The API is a modular monolith. Its grading tasks, deadline timer, notification server, and provider queues run in the API process.

The browser uses REST for application actions and Socket.IO for student notification events. Full JWTs persist in localStorage. All roles complete password and email OTP login; public signup also requires an email verification link. Resend supplies email delivery. Signup verification retains a legacy SMTP code path, omitted from the main diagram because startup requires Resend for login OTP.

Teachers can upload PDF, DOCX, PPTX, and TXT lesson files or supply text. Extraction and lesson analysis feed quiz generation. Validated questions are saved as a draft; publication requires a teacher action. Objective answers are graded locally. Essay grading uses AI, with unavailable evaluations retained for teacher review. Groq is the primary provider, with OpenAI fallback subject to each workflow's policy. Overall assessment feedback also uses the provider pair. Provider credentials remain on the backend.

MongoDB stores application records, OTP state, pending logins, and shared login OTP rate limits. Local disk stores profile images, supporting files, and generated PDF/XLSX reports. Lesson files uploaded for AI generation are removed after processing. Grading recovery uses persisted MongoDB leases; there is no separate message broker or worker service in this implementation. Provider request queues are process-local.

Hosting providers, a reverse proxy, TLS termination, a database hosting location, object storage, and a distributed Socket.IO adapter are not configured here. The separate `client/vite-project/` scaffold and the unmounted legacy `classRoutes.js` are excluded from the active architecture.

## Code evidence

| Diagram area | Implementation |
| --- | --- |
| Server, mounted API routes, Socket.IO and task startup | `backend/server.js` |
| MongoDB connection | `backend/config/db.js` |
| Role dashboards | `client/src/App.jsx` |
| REST client and token persistence | `client/src/services/api.js`, `client/src/context/AuthContext.jsx` |
| Browser notification socket | `client/src/services/socket.js` |
| JWT and role access | `backend/middleware/authMiddleware.js` |
| Login, signup verification and OTP | `backend/routes/authRoutes.js`, `backend/services/authSession.js`, `backend/services/otpService.js`, `backend/services/emailService.js` |
| Lesson extraction and draft creation | `backend/controllers/aiController.js`, `backend/services/documentProcessingService.js`, `backend/services/quizGenerationService.js` |
| AI primary/fallback and response validation | `backend/services/quizProviderService.js`, `backend/services/essayGradingService.js`, `backend/services/overallFeedbackGeneration.js` |
| Local scoring and asynchronous essay grading | `backend/services/gradingService.js`, `backend/services/submissionService.js`, `backend/services/submissionGrading.js` |
| Notifications and reminders | `backend/services/notificationService.js`, `backend/services/notificationReminders.js` |
| Quiz games | `backend/routes/quizGameRoutes.js`, `backend/controllers/quizGameController.js` |
| File upload, profile images and reports | `backend/middleware/uploadMiddleware.js`, `backend/middleware/profileImageUpload.js`, `backend/controllers/reportController.js`, `backend/services/reportService.js` |
| Stored domain entities | `backend/models/` |
