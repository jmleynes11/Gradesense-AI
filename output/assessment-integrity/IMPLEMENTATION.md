# Regular assessment integrity implementation

Implemented on November 11, 2026. Scope is the regular Assessment module. Pre-existing workspace changes were preserved.

## Behavior

- Monitoring begins after Start Assessment creates or resumes the existing server session. Duplicate hidden events for a single departure are ignored.
- The first and second recorded departures display the exact requested warning text in a native modal dialog with the orange brand accent, keyboard focus handling, accessible labels, and a responsive width.
- Answers are saved to the backend after a short typing debounce, on page inactivity, and before recording queued violations. Local storage retains unsent drafts and confirmed departures during network failures; it never supplies the authoritative violation count.
- Each backend violation is bound to the authenticated student, assessment and exact attempt. Event IDs, expected counts, revision checks and atomic updates prevent duplicate increments and stale writes.
- The third recorded departure atomically freezes the attempt. The shared submission service grades its saved answer snapshot through the existing objective, essay and coding grading functions. No blanket zero is assigned.
- Normal submission still requires every question. Automatic submission includes unanswered questions and passes them through the existing grading functions, so a partially completed assessment can actually be submitted at its deadline or violation limit.
- The original backend start time is retained across refresh and reopening. Effective expiry is the earlier of the session duration and the existing assessment closing deadline. Timer updates use the server clock and elapsed monotonic time, independent of background interval throttling.
- A five-second backend recovery job finalizes expired or interrupted attempts, including when the browser is disconnected. Frozen answer snapshots and the existing unique `(assessment, student)` submission index make retries safe across concurrent requests and backend restarts.
- The existing student results page displays the requested automatic-submission notification. The existing teacher submission review adds the violation count and Normal Submission / Automatically Submitted – Tab-Switch Limit Reached / Automatically Submitted – Time Expired labels alongside the existing student, assessment, and grading status.

## Browser and network limits

Page Visibility detects inactivity, not its cause, and cannot prevent switching tabs. To avoid automatically submitting solely because a document closes, a hidden departure is confirmed and sent as a violation when that document becomes visible again; `pagehide` cancels an unconfirmed departure. Consequently, the third-departure submission happens on return and successful synchronization, rather than immediately while the document remains hidden. Timer expiry remains enforced independently by the backend.

Answers that cannot reach the backend before expiry cannot be incorporated after expiry. The latest backend-saved snapshot is graded; offline drafts and activity retry while the attempt remains valid. A simultaneous editing conflict preserves the local queue and requires reloading the authoritative saved attempt.

Native browser/OS tab switching, mobile app suspension, and keyboard focus behavior were not manually tested in a real browser. Visibility, page restoration, timer throttling, warning rendering, and retry behavior were exercised through automated event/UI harnesses. The production frontend build passed.

## Database changes

`AssessmentSession` adds:

- `status`: active, submitting, submitted.
- `draftAnswers`, `draftRevision`, `lastDraftSaveId` for saved answers and retry-safe synchronization.
- `violationCount`, `violations[].eventId`, `violations[].recordedAt` for server-authoritative activity records.
- `submissionReason` and `submission` for persistent locking and recovery.
- A `(status, expiresAt)` recovery index.

`Submission` adds `assessmentSession`, `violationCount`, `violations`, and `submissionReason`. Existing scoring fields and the unique `(assessment, student)` index are retained.

Changes are additive. No destructive migration is required. Defaults support existing records; a resumed legacy session is enrolled into tracking without sweeping all historical sessions. Backend startup ensures the attempt and submission indexes exist. Index creation succeeded during the real MongoDB verification.

## API integration

Existing start and submission routes remain in use. New student-only routes are:

- `GET /api/student/assessments/:id/attempt`: resume/reconcile the owned attempt and finalize if due.
- `PUT /api/student/assessments/:id/attempt/draft`: save a revision-checked answer snapshot with a retry ID.
- `POST /api/student/assessments/:id/attempt/violations`: record an idempotent departure and enforce the third-violation limit.

## Verification

| Check | Result |
| --- | --- |
| Full automated suite, `npm test` | 434 passed, 0 failed, 2 opt-in integration entries skipped |
| Authenticated assessment API + real MongoDB, `RUN_ASSESSMENT_INTEGRATION=1 node --test tests/assessmentIntegrity.integration.test.js` | 6 passed, 0 failed, 0 skipped |
| Existing authenticated Quiz Arena + real MongoDB, `RUN_QUIZ_GAME_INTEGRATION=1 node --test tests/quizGameFlow.integration.test.js` | 8 passed, 0 failed, 0 skipped |
| Frontend, `npm run build` | Passed; Vite reports a large-chunk warning, approximately 503 kB minified |
| Scoped whitespace checks | Passed |
| Hash comparison against the workspace baseline | No out-of-scope tracked source changes; no Quiz Arena or AI Generator source changes |

The two integration entries skipped by the default suite were executed separately with their opt-in flags and passed. The initial sandboxed full-suite run encountered localhost `EACCES` failures; rerunning with local network access passed. MongoDB was also verified outside the network sandbox. No final automated test remains blocked.

Coverage includes activation after Start, both warnings, third-departure submission, latest saved answers, elapsed background time, refresh/reopen persistence, duplicate hidden events, duplicate submission protection, teacher metadata, offline retry, lost responses, expiry, unchanged Quiz Arena behavior, and existing assessment/grading regressions.

Logs: [full suite](C:/Users/jmley/Desktop/Gradesense-AI/output/assessment-integrity/full-tests-final.log), [assessment MongoDB integration](C:/Users/jmley/Desktop/Gradesense-AI/output/assessment-integrity/mongodb-integration.log), [Quiz Arena MongoDB integration](C:/Users/jmley/Desktop/Gradesense-AI/output/assessment-integrity/quiz-arena-integration.log), [frontend build](C:/Users/jmley/Desktop/Gradesense-AI/output/assessment-integrity/frontend-build.log), [scope verification](C:/Users/jmley/Desktop/Gradesense-AI/output/assessment-integrity/scope-verification.json).

## Modified source and existing test files

1. `backend/controllers/studentController.js`
2. `backend/controllers/submissionController.js`
3. `backend/models/AssessmentSession.js`
4. `backend/models/Submission.js`
5. `backend/routes/studentRoutes.js`
6. `backend/server.js`
7. `client/src/services/api.js`
8. `client/src/pages/student/StudentAssessments.jsx`
9. `client/src/pages/student/AssessmentInstructions.jsx`
10. `client/src/pages/student/AssessmentResults.jsx`
11. `client/src/pages/teacher/Submissions.jsx`
12. `backend/tests/assessmentPartialResults.test.js`
13. `backend/tests/assessmentQueries.test.js`
14. `backend/tests/assessmentStart.test.js`
15. `backend/tests/studentAssessmentStatus.test.js`
16. `backend/tests/studentSubmissionUi.test.js`
17. `backend/tests/submissionResults.test.js`

## Created source and test files

1. `backend/controllers/assessmentAttemptController.js`
2. `backend/services/assessmentAttemptService.js`
3. `backend/services/assessmentAttemptSubmission.js`
4. `client/src/services/assessmentAttemptMonitor.js`
5. `client/src/components/AssessmentIntegrityDialog.jsx`
6. `backend/tests/helpers/assessmentSession.js`
7. `backend/tests/assessmentIntegrity.test.js`
8. `backend/tests/assessmentAttemptMonitor.test.js`
9. `backend/tests/assessmentIntegrityUi.test.js`
10. `backend/tests/assessmentIntegrity.integration.test.js`

Evidence files and this report are confined to `output/assessment-integrity/`. Quiz Arena, Quiz Game, AI Quiz Generator, assessment creation/publishing, authentication, and grading calculation implementations were not modified by this task.
