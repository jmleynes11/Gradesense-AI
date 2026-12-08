# GradeSense AI — System Implementation Documentation

Prepared: 7 November 2026  
Basis: source code in the current local working tree, including uncommitted changes.  
Validation: backend automated tests and frontend production build executed during this documentation task. Production deployment and external service delivery were not verified.

## 1. System overview

GradeSense AI is a browser-based educational assessment system implemented using MongoDB, Express.js, React, and Node.js (MERN). It supports subject management, assessment preparation and publication, student submissions, objective scoring, AI-assisted essay evaluation, feedback, quiz games, analytics, and downloadable reports. The application provides separate interfaces and permissions for administrators, teachers, and students.

The implementation separates the React user interface from the Express API. The API validates requests, applies authentication and role checks, processes assessment workflows, communicates with AI and email providers, and persists records in MongoDB through Mongoose. Uploaded supporting files, profile photographs, and generated reports use local server storage.

This document describes implemented behavior. It does not establish institutional adoption, production availability, grading accuracy, or measured time savings.

## 2. Architecture and implementation structure

| Layer | Implementation | Responsibility |
| --- | --- | --- |
| Presentation | React application in `client/src/` | Authentication screens, role dashboards, forms, assessment interfaces, results, and reports |
| API | Node.js and Express in `backend/` | HTTP endpoints, request validation, access control, controllers, and services |
| Persistence | MongoDB accessed through Mongoose | Accounts, subjects, assessments, submissions, feedback, game records, notifications, audit records, and authentication state |
| File storage | `backend/uploads/` | Supporting documents, profile images, and PDF/XLSX report files |
| AI integration | Groq and OpenAI services | Quiz generation, essay evaluation, and assessment feedback, subject to each workflow's validation and fallback policy |
| Email integration | Resend | Signup verification messages and login OTP messages |
| Live notifications | Socket.IO | Authenticated student notification events |
| Background processing | Tasks in the API process | Essay grading recovery and assessment deadline reminders |

The backend is a modular monolith. Background tasks and provider queues run inside the API process. There is no separately deployed worker service or message broker in this implementation. MongoDB stores grading leases so interrupted work can be recovered after restart.

The active frontend is `client/`. The nested `client/vite-project/` directory is a separate scaffold. The legacy `classRoutes.js` file exists but is not mounted by `backend/server.js`; subjects are the active academic organization model.

Existing diagrams:

- [System architecture](../architecture/gradesense-ai-architecture.png)
- [Context data flow diagram](../context-dfd/gradesense-ai-context-dfd.png)
- [Logical data flow diagram](../logical-dfd/gradesense-ai-logical-dfd.png)
- [Physical data flow diagram](../physical-dfd/gradesense-ai-physical-dfd.png)
- [Top-down data flow diagram](../top-down-dfd/gradesense-ai-top-down-dfd.png)
- [System flowchart](../system-flowchart/gradesense-ai-system-flowchart.png)

## 3. Software and operating requirements

The versions below are dependency declarations from the active package files, not independently verified installed versions.

| Component | Declared version or configuration | Purpose |
| --- | --- | --- |
| React / React DOM | `^19.2.6` | Browser interface |
| Vite | `^8.0.12` | Development server and production bundling |
| Tailwind CSS | `^3.4.18` | Interface styling |
| Express | `^5.2.1` | Backend HTTP framework |
| Mongoose | `^9.7.1` | MongoDB models and queries |
| bcryptjs | `^3.0.3` | Password hashing |
| jsonwebtoken | `^9.0.3` | Pending and authenticated JWTs |
| Socket.IO / Socket.IO client | `^4.8.3` | Live notification connection |
| Multer | `^2.0.2` | Multipart uploads |
| OpenAI JavaScript SDK | `^6.15.0` | AI provider clients |
| Resend | `^6.37.0` | Email delivery API |
| PDFKit | `^0.17.2` | PDF report generation |
| ExcelJS | `^4.4.0` | XLSX report generation |
| pdf-parse, Mammoth, adm-zip | Declared in backend dependencies | Document text extraction |

Documentation verification ran with Node.js `v24.14.0` and npm `11.9.0`. These are the observed local runtime versions; the project package files do not declare a minimum Node.js version or MongoDB server version.

Operation requires a compatible browser, a reachable MongoDB database, write access to the upload/report directories, and network access to configured email and AI providers. The database account must be able to create the OTP-related indexes initialized during server startup.

The repository does not establish minimum CPU, RAM, disk capacity, supported browser versions, concurrent-user capacity, or production server specifications. Those values require deployment measurements and compatibility testing.

## 4. Users and implemented modules

| User | Implemented functions | Main interface files |
| --- | --- | --- |
| Administrator | View system totals; create, edit, deactivate, and delete users; inspect audit records | `AdminDashboard.jsx`, `UserManagement.jsx`, `AuditLogs.jsx` |
| Teacher | Manage subjects and enrolled students; prepare and publish assessments; edit questions; generate AI quiz drafts; inspect submissions and analytics; override grades; export reports; manage quiz games and announcements | Teacher pages under `client/src/pages/teacher/` |
| Student | View enrolled subjects and available assessments; start and submit assessments; inspect grades and feedback; participate in quiz games; view leaderboards and notifications | Student pages under `client/src/pages/student/` |
| All authenticated roles | Maintain profile information and profile image; change password; access role-appropriate interface | Authentication context and `ProfileSettings.jsx` |

### Authentication and account verification

Public registration supports teacher and student accounts. Newly registered public accounts must verify an emailed link before completing login. Existing accounts and administrator-created accounts are exempt from this signup-link gate unless explicitly marked as requiring verification.

All roles complete password verification followed by an email OTP. Correct credentials produce a pending login token rather than an authenticated session. The client requests an OTP and submits the code using that pending token. Successful verification consumes the pending login and returns the full session token and user information.

### Subject and enrollment management

Teachers create and maintain subjects, including the subject name, code, description, and academic year. Subjects reference their owning teacher and enrolled students. Teachers can add or remove students and archive or delete subjects. Subject enrollment determines student access to academic content.

### Assessment and question management

Assessments support quiz, seatwork, assignment, exam, activity, and programming categories. Question records support multiple-choice, true/false, identification, essay, and coding types. Assessment settings include schedules, duration, instructions, randomization, review settings, and point values.

Creation saves an assessment as a draft with `isPublished=false`. A separate teacher publication action makes it available. The implementation also stores original AI versions, teacher modifications, and version history. The presence of a configurable field does not prove that every corresponding behavior is fully implemented; relevant exceptions appear in Section 11.

### AI quiz generation

Teachers submit lesson text or upload PDF, DOCX, PPTX, or TXT files. The server extracts and cleans the text, analyzes the lesson, and requests questions from the configured provider. Groq is the primary quiz provider; eligible failures may invoke OpenAI fallback. Provider responses undergo validation, including question structure, requested counts, and lesson relevance, before the draft is saved.

Uploaded AI lesson files are removed in the controller's cleanup step. Cleaned lesson text and associated analysis may remain in the assessment record for subsequent evaluation. Credentials remain in backend environment settings.

### Submission, grading, and feedback

Students start an authorized assessment session and submit answers. The server checks access, prior submission, and timing. Objective questions use local comparison against the answer key and acceptable answers. The comparison normalizes case, punctuation, and spacing.

Essay evaluation runs asynchronously. Provider output must satisfy grading checks before it becomes a final score. Unavailable or invalid evaluations remain pending teacher review with null scores. Background recovery scans for processing submissions with expired or absent leases, and conditional updates protect concurrent teacher changes.

Teachers can override answer scores or submission totals and record comments and reasons. Feedback records contain summaries, strengths, weaknesses, and learning recommendations. Students receive saved result snapshots through the results service.

### Quiz games

Teachers create, edit, publish, close, and archive quiz games. Students start and submit game attempts and view results or leaderboards where available. Game configuration includes question timing, randomization, answer review, points, speed bonuses, and streak bonuses.

### Notifications, reports, and administration

Student notifications are stored in MongoDB and delivered through Socket.IO. Students can mark notifications as read. Deadline reminders target eligible students with no recorded submission when a published assessment is due within 24 hours. The reminder task runs once per minute.

Teachers can generate PDF and XLSX submission reports. Report data includes student identity, subject, assessment, submission time, status, total score, percentage, and summary metrics. Finalized grades determine report averages.

The administrator module provides account management, totals, monitoring endpoints, and audit records. Backup and restore endpoints currently return mock completion messages and do not perform actual backup or restoration.

## 5. Database implementation and principal data

The following is a concise data dictionary. Fields shown are representative rather than exhaustive. MongoDB references use ObjectId values unless otherwise specified.

| Model | Principal fields | Relationship or purpose |
| --- | --- | --- |
| User | `name`, `firstName`, `lastName`, `email`, `password`, `role`, `studentNumber`, `isActive`, verification fields | Account identity, hashed credentials, role, and account status |
| Subject | `name`, `code`, `description`, `academicYear`, `teacher`, `students`, `archived` | Teacher ownership and subject enrollment |
| Assessment | `title`, `subjectRef`, `teacher`, `questions`, `assessmentType`, `status`, schedules, duration, lesson context, version history | Subject-linked assessment configuration |
| Question | `assessment`, `teacher`, `type`, `text`, `choices`, `answerKey`, `acceptableAnswers`, `points`, `rubric`, programming metadata | Assessment question and grading configuration |
| AssessmentSession | `assessment`, `student`, `startedAt`, `expiresAt` | Server-side assessment timing |
| Submission | `assessment`, `student`, `answers`, score fields, grading status, timestamps, override details, grading leases | Submitted work and grading state |
| Feedback | `submission`, `student`, `assessment`, `strengths`, `weaknesses`, `recommendations`, `summary` | Saved learning feedback |
| QuizGame | `teacher`, `subjectRef`, `questions`, timing, scoring, status | Teacher-created game |
| QuizGameQuestion | `questionText`, `choices`, `correctChoiceId`, `correctAnswer`, `subject`, `createdBy` | Game questions and answer keys |
| QuizGameAttempt | `quizGame`, `student`, `answers`, `score`, `accuracy`, `bestStreak`, status and timestamps | Student game participation |
| Notification | `student`, related entity references, `eventKey`, `title`, `message`, `type`, `isRead` | Persisted student notifications |
| Announcement | Defined announcement schema | Announcement data model; controller use determines the active storage path |
| Report | `teacher`, subject/student references, `type`, `fileName`, `filePath` | Generated report metadata |
| AuditLog | `actor`, `action`, `module`, `details`, `ipAddress`, timestamps | Recorded system actions |
| Otp | User, purpose, code hash, pending ID, revision, attempts, expiry, last-sent time | Hashed, expiring OTP state |
| PendingAuth | String identifier, user, expiry | Pending password-verified login |
| OtpRateLimit | String identifier, hits, expiry | Shared OTP request limits |

Important implemented constraints include unique user email addresses; unique subject names and codes within a teacher's subjects; one submission record per assessment/student pair; and one quiz-game attempt record per game/student pair. Notification event keys prevent repeated copies of the same event for a student. Additional indexes support common ownership, enrollment, status, and date queries.

Legacy `Class` and `Student` schemas remain in the repository. The active subject workflow uses `Subject` and student-role `User` records.

## 6. Principal API groups

All paths below are relative to the API host. Protected routes use bearer JWTs, with additional role checks where defined.

| Prefix | Representative operations |
| --- | --- |
| `/api/auth` | Registration, signup-link verification, login, OTP send/verify, current user, profile, password, profile image, logout |
| `/api/subjects` | List subjects; create, edit, archive, delete; manage enrolled students |
| `/api/assessments` | List/create assessments, retrieve details, publish, inspect versions, view analytics and submission status |
| `/api/questions` | List/create/edit/delete, duplicate, regenerate, reorder |
| `/api/student` | Dashboard, assigned assessments, assessment start, grade history |
| `/api/submissions` | List/read submissions, submit answers, teacher score overrides, retry overall feedback |
| `/api/ai` | Generate quiz, evaluate essay, generate feedback, generate recommendations |
| `/api/quiz-games` | Teacher/student dashboards, game lifecycle, questions, attempts, results, leaderboards |
| `/api/notifications` | Student notification listing/read state and teacher announcements |
| `/api/reports` | PDF and Excel exports |
| `/api/admin` | User management, totals, monitoring, audit logs, diagnostics, mock backup/restore |

Teacher assessment summary requests support pagination, with a default page size of 20 and a maximum of 100. The browser shares identical active GET requests; it does not retain a completed-response cache.

## 7. Security and validation controls

| Area | Implemented control |
| --- | --- |
| Passwords | bcrypt hashing with cost factor 10 when a password is saved or changed |
| API access | JWT verification, active-account check, and role middleware |
| Full session | JWT lifetime of seven days; persisted in browser localStorage |
| Pending login | JWT lifetime of 15 minutes; held in client memory and rejected by protected application routes and notification sockets |
| Login OTP | Five-minute lifetime; maximum five code attempts; HMAC-SHA256 storage rather than plaintext codes |
| OTP send limits | 60-second cooldown, five sends per user/hour, 20 sends per IP/hour |
| OTP verification limits | Ten requests per user/15 minutes and 30 requests per IP/15 minutes |
| Signup links | 32 random bytes; SHA-256 hash stored; 30-minute lifetime; single use and replacement on resend |
| Signup request limits | Registration/resend share ten requests per IP/15 minutes; link verification allows 30 per IP/15 minutes; resend has a 60-second account cooldown |
| Academic access | Subject membership, teacher ownership, and assessment-state checks in relevant workflows |
| Lesson/supporting uploads | PDF, DOCX, PPTX, TXT extension allowlist; 10 MiB file-size limit |
| Profile image uploads | JPEG, PNG, WEBP; 5 MiB maximum; file-signature checks |
| Student assessment reads | Answer keys, suggested answers, and internal lesson context excluded from student assessment payloads |

These controls describe the source implementation and do not constitute a security audit or legal compliance certification. Material deployment limits are recorded in Section 11.

## 8. Installation and configuration procedure

1. Install a runtime compatible with the locked dependencies and provision MongoDB.
2. Install backend dependencies from the repository root:

   ```powershell
   Set-Location backend
   npm ci
   Copy-Item .env.example .env
   ```

3. Replace the placeholder settings in `backend/.env` with authorized deployment values. Do not overwrite an existing environment file during a repeat installation.
4. Install frontend dependencies in a second terminal:

   ```powershell
   Set-Location client
   npm ci
   Copy-Item .env.example .env
   ```

5. Configure `VITE_API_URL` to reference the intended backend, for example `http://localhost:5000/api` during local development.
6. Start the backend using `npm run dev` from `backend/`, or `npm start` for the normal Node entry point.
7. Start the frontend using `npm run dev` from `client/`. The supplied Windows launcher requests port 5173; the default backend port is 5000.
8. For a frontend production bundle, run `npm run build` from `client/` and deploy `client/dist/` to the selected static host. The Express server does not serve this frontend bundle itself.
9. Confirm MongoDB connectivity, actual email receipt, completed account verification and OTP login, role permissions, AI provider operation, and report downloads in the target environment.

The repository includes `start-gradesense.bat` and `stop-gradesense.bat` for local operation. `npm run seed` creates demonstration data and is a separate database-writing operation; it was not run for this document.

### Environment data

| Variable | Purpose | Requirement |
| --- | --- | --- |
| `PORT` | API listening port | Defaults to 5000 |
| `MONGO_URI` | MongoDB connection string | Required at startup |
| `JWT_SECRET` | JWT signing key | Required at startup |
| `RESEND_API_KEY` | Resend authentication | Required at startup for login OTP |
| `EMAIL_FROM` | Authorized email sender | Required at startup |
| `OTP_SECRET` | OTP HMAC secret | Required; at least 32 random bytes encoded as hexadecimal |
| `FRONTEND_URL` | Signup verification link destination | Required for working signup links; use the actual frontend URL |
| `APP_NAME` | Email application name | Defaults to GradeSense AI |
| `GROQ_API_KEY` | Primary quiz AI credential | Required for primary quiz generation |
| `GROQ_MODEL` | Primary model identifier | Example/default: `openai/gpt-oss-20b` |
| `GROQ_ESSAY_REVIEW_MODEL` | Essay review model identifier | Example/default: `openai/gpt-oss-120b` |
| `OPENAI_API_KEY` | OpenAI credential | Required when that provider is used |
| `OPENAI_MODEL` | OpenAI model identifier | Example/default: `gpt-4o-mini` |
| `VITE_API_URL` | Frontend API base URL | Client build/development setting |

Legacy SMTP variables remain for signup-message transport when a Resend key is absent. Full application startup nevertheless requires Resend for login OTP. AI timeout and retry settings are documented in `backend/.env.example`. No real credentials are included here.

## 9. Implemented data processing rules

### Objective grading

The normalized student answer is compared with the normalized answer key and acceptable alternatives. A match receives the question's point value; a mismatch receives zero.

For a fully evaluated submission:

```text
Final score = sum of final answer scores
Final percentage = (final score / total possible points) × 100
```

The current submission service uses a 75 percent pass threshold. Although the Assessment schema contains `passingMark`, the inspected finalization path does not pass that field to the threshold calculation. This must not be described as a verified configurable pass threshold.

### Partial essay evaluation

Processing or pending-review answers remain ungraded. The system retains counts of graded and pending questions and partial earned/possible points. Final totals remain null until all required answers are evaluated, rather than presenting pending essays as zero-point failures.

### Integrity indicators

The similarity service compares normalized word sets with other students' responses to the same question in the same assessment. It calculates a Jaccard-style overlap percentage and identifies matching phrases. The AI-content indicator uses writing-pattern heuristics, including sentence length, vocabulary distribution, transition markers, and response length. These are review indicators; they do not establish authorship or prove plagiarism.

## 10. Verification evidence

Checks executed on 7 November 2026:

| Check | Result | Interpretation |
| --- | --- | --- |
| `npm test` in `backend/` | 358 passed; zero failed; zero skipped | Existing automated suite passed across 32 test files |
| `npm run build` in `client/` | Successful | Active frontend compiled into a production bundle |
| Local verification runtime | Node.js v24.14.0; npm 11.9.0 | Environment used for these checks |

The initial restricted test run could not connect to localhost. Re-running with loopback networking permitted produced the passing result above. The saved [test output](../system-implementation-test-results.txt) contains the successful run.

The suite covers assessment access and reporting, grading and partial results, email/OTP flows, signup validation, notification behavior, subject grades, submission displays, and quiz-game results, among other cases. Many tests mock database and provider behavior. A passing suite does not establish external inbox delivery, live AI quality, production database permissions, load capacity, or completion of user acceptance testing.

## 11. Implementation limits and evidence still required

| Area | Current evidence or limitation |
| --- | --- |
| Backup and restore | API responses are mocks; no actual backup or restoration is performed |
| Coding questions | Code is saved for teacher review; the inspected grading path assigns zero and does not execute code or evaluate test cases |
| Repeated assessment attempts | Start/submit checks block a second submission, and a unique assessment/student index enforces one record; `attemptLimit` does not establish working multiple attempts |
| Repeated game attempts | The game/student unique index permits one persisted attempt record; do not infer independent replay-history records from `allowReplay` |
| Passing mark | Finalization uses 75 percent despite the configurable schema field |
| Integrity analysis | Local similarity and AI-writing heuristics, without verified detection accuracy |
| File access | The API exposes the uploads directory through Express static serving; authenticated API access does not establish per-file authorization |
| Session termination | The logout endpoint returns a success message; server-side revocation of issued full JWTs is not implemented there |
| Deployment | No verified production hostname, hosting provider, reverse proxy, TLS termination, object storage, or distributed Socket.IO adapter is established by the inspected server configuration |
| Cross-origin access | HTTP and Socket.IO configuration currently allow broad origins |
| Multiple API instances | OTP limits use MongoDB, but signup-link IP limits and provider queues are process-local; local files and socket delivery require deployment-specific coordination |
| Capacity and reliability | No load-test measurements, uptime statistics, recovery objectives, or tested hardware minimums were established in this task |
| Rollout and training | No verified rollout date, deployment venue, participant count, training attendance, or acceptance sign-off was established in this task |

Claims about pilot implementation, school adoption, user satisfaction, grading accuracy, reduction in workload, successful disaster recovery, or production readiness require separate measured or signed evidence.

## 12. Source traceability

| Documentation area | Source |
| --- | --- |
| Application startup, API groups, file serving, background services | `backend/server.js` |
| Dependencies and scripts | `backend/package.json`, `client/package.json` |
| Role interface selection | `client/src/App.jsx` |
| API communication and active GET sharing | `client/src/services/api.js` |
| Authentication persistence | `client/src/context/AuthContext.jsx` |
| JWTs and role checks | `backend/services/authSession.js`, `backend/middleware/authMiddleware.js` |
| OTP rules and configuration | `backend/config/otp.js`, `backend/services/otpService.js`, `backend/middleware/otpLimiter.js` |
| Signup email verification | `backend/controllers/emailVerificationController.js`, `backend/utils/emailVerification.js`, `backend/services/emailService.js` |
| Stored entities and constraints | `backend/models/` |
| Quiz extraction and generation | `backend/controllers/aiController.js`, `backend/services/documentProcessingService.js`, `backend/services/quizGenerationService.js`, `backend/services/quizProviderService.js` |
| Essay grading and recovery | `backend/services/essayGradingService.js`, `backend/services/submissionGrading.js` |
| Objective scoring, partial/final results, coding limitations | `backend/services/gradingService.js`, `backend/services/submissionService.js` |
| Attempt access | `backend/services/assessmentStartAccess.js`, `backend/controllers/submissionController.js` |
| Integrity indicators | `backend/services/integrityService.js` |
| Notifications and reminders | `backend/services/notificationService.js`, `backend/services/notificationReminders.js` |
| Report generation | `backend/controllers/reportController.js`, `backend/services/reportService.js` |
| Administrative placeholders | `backend/controllers/adminController.js` |
| Upload controls | `backend/middleware/uploadMiddleware.js`, `backend/middleware/profileImageUpload.js` |
| Configuration template | `backend/.env.example`, `client/.env.example` |

## 13. Narrative for a system implementation chapter

GradeSense AI was implemented as a web-based assessment application using the MERN stack. The React frontend provides role-specific interfaces for administrators, teachers, and students, while the Node.js and Express backend processes requests and manages application workflows. MongoDB stores account information, subjects, assessments, questions, student submissions, feedback, notifications, and audit records. Supporting documents, profile images, and generated reports are stored in the backend's local file system.

The implementation supports a teacher-led assessment workflow. Teachers organize subjects and enroll students, prepare questions manually or generate draft questions from lesson materials, review the resulting assessment, and publish it for authorized students. Students access available assessments, submit their responses, and view released scores and feedback. Objective questions are scored through local answer matching. Essay responses use AI-assisted evaluation with validation and teacher-review states, while teachers retain the ability to amend grades and comments. PDF and Excel exports provide submission summaries for record keeping.

Authentication combines password checking and email OTP verification for all roles. Newly registered public teacher and student accounts also complete signup email-link verification. The backend applies token verification, account-status checks, role restrictions, and academic access checks. Automated verification performed on 7 November 2026 produced 358 passing backend tests and a successful frontend production build. These results verify the executed software checks; institutional deployment, user acceptance, external service delivery, and performance under load require separate evidence. Backup/restore and automatic code execution are not completed features in the inspected implementation.
