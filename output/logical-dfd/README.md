# GradeSense AI logical data flow diagram

The PNG presents the major business data flows of the current application. Its six processes cover accounts/access, academic administration and assessments, assessment evaluation, quiz games, reporting, and announcements/notifications. It uses business-level stores and external services. It omits runtime, transport, database technology, and file format details.

Accounts and access conceptually groups user, verification, pending login, rate-limit, and relevant account audit data. Academic records groups subject, enrollment, assessment, question, and rubric data. Assessment results groups submissions, assessment sessions, teacher adjustments, and feedback. The other stores cover quiz games/attempts and messages/notifications. These conceptual stores need not map one-to-one to physical collections.

The AI assistance entity represents the existing question generation and essay/feedback integrations. The email service represents account verification and login-code delivery. Repeated store IDs identify the same logical records; they do not introduce additional databases.

Files: `gradesense-ai-logical-dfd.png`, editable `gradesense-ai-logical-dfd.svg`, and `generate-logical-dfd.cjs`.

Generate from the repository root:

```powershell
node output/logical-dfd/generate-logical-dfd.cjs
./output/architecture/render-png.ps1 -InputSvg output/logical-dfd/gradesense-ai-logical-dfd.svg -OutputPng output/logical-dfd/gradesense-ai-logical-dfd.png
```

Code evidence: the active route modules in `backend/routes/`, corresponding controllers and models, `backend/services/quizGenerationService.js`, `backend/services/essayGradingService.js`, `backend/services/submissionService.js`, `backend/services/submissionGrading.js`, `backend/services/overallAssessmentFeedback.js`, `backend/services/reportService.js`, `backend/services/notificationService.js`, `backend/services/notificationEvents.js`, `backend/services/notificationReminders.js`, and `backend/services/emailService.js`.
