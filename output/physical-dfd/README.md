# GradeSense AI physical data flow diagram

The PNG shows implementation-level data flows in the current working tree. Numbered processes identify the React browser client, Express application services, document/AI processing, report generation, and notifications. Open-ended stores identify browser localStorage, MongoDB, and local files. Repeated symbols marked `*` refer to the same physical store or browser client.

Processes 2.0 through 5.0 are functional processing groups inside the existing Node.js API process, not separate deployed servers. The grouped external AI entity represents Groq primary and OpenAI fallback endpoints. Physical hosting locations are not inferred.

Outputs: `gradesense-ai-physical-dfd.png` and editable `gradesense-ai-physical-dfd.svg`.

Regenerate from the repository root:

```powershell
node output/physical-dfd/generate-physical-dfd.cjs
./output/architecture/render-png.ps1 -InputSvg output/physical-dfd/gradesense-ai-physical-dfd.svg -OutputPng output/physical-dfd/gradesense-ai-physical-dfd.png
```

Code evidence: `backend/server.js`; `backend/config/db.js`; `backend/models/`; `client/src/services/api.js`; `client/src/context/AuthContext.jsx`; `client/src/services/socket.js`; `backend/middleware/uploadMiddleware.js`; `backend/services/documentProcessingService.js`; `backend/services/quizGenerationService.js`; `backend/services/quizProviderService.js`; `backend/services/essayGradingService.js`; `backend/services/submissionGrading.js`; `backend/services/reportService.js`; `backend/controllers/reportController.js`; `backend/services/emailService.js`; `backend/services/notificationService.js`; `backend/services/notificationReminders.js`.
