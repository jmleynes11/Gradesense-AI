# Quiz Arena BUG-002 / BUG-003 verification

Correction and verification date: 08 November 2026 (Asia/Manila).

The original system-test ledger remains historical. This record covers the subsequent Quiz Arena correction only.

## Changes

- Game edit, close/archive, reorder and removal populate the current `subjectRef` relationship with `name code`.
- Student attempt-start questions and choices are explicitly allowlisted; correct-answer fields never enter the payload.
- `POST /api/quiz-games/attempts/:attemptId/answers` validates attempt ownership, enforces sequence and grades stored choices on the server. An atomic answer-count condition prevents concurrent choice changes. A retry may recover the feedback for the original choice.
- Correct-answer review is returned only after the choice is persisted and only when enabled. Completion uses persisted answers. Legacy bulk submissions remain supported and are graded server-side.
- The client uses server feedback for points, combos, highlights and sounds. Failed requests retain the original choice and timing for retry; timeouts are also saved through the server endpoint.

## Live API and persistence regression

From `backend` in PowerShell:

```powershell
$env:RUN_QUIZ_GAME_INTEGRATION='1'
node --test tests/quizGameFlow.integration.test.js
```

Result: 8 reported tests passed, 0 failed (7 subtests plus their parent). Used the application's real Express router, JWT authentication and configured MongoDB Atlas database. Full session JWTs were issued by the existing test helper; this does not test OTP login. Disposable fixtures were cleaned up, including linked notifications. Existing application records were not targeted for changes.

Verified:

1. Edit returned HTTP 200 with the edited description and populated subject. Independent MongoDB reads matched.
2. Reorder/removal returned HTTP 200 and stored the expected question order/list.
3. Unenrolled students could not start. Enrolled students received question text and choices with no answer metadata, including nested choice objects. Stored sequence matched randomized delivery order.
4. A five-question game with correct/correct/wrong/timeout/correct answers completed: score 470, accuracy 60%, correct 3, incorrect 1, unanswered 1, best streak 2. Database reads verified the completed status, five answers, score and presence of the completion timestamp.
5. Client-supplied correctness, points and answer text could not change grading. Out-of-order, invalid-choice, foreign-attempt, changed-choice and repeat-completion requests were rejected. Same-choice retries preserved feedback.
6. Close and archive returned HTTP 200 with populated subject and completed/archived status. MongoDB reads verified both status transitions and closure timestamp.
7. Hidden-answer games withheld answer keys after locking and completion, and disabling points yielded score 0.
8. Legacy bulk submission graded the stored choice rather than forged correctness/score fields.
9. Concurrent choices yielded one HTTP 200 and one HTTP 409, with exactly one stored answer.

## Client and default regression coverage

`backend/tests/quizGameSecurity.test.js` automatically checks the start-payload allowlist and current game-population paths without a database connection.

`backend/tests/quizGameLeaderboardUi.test.js` runs the actual transformed student component with a hook/timer harness and mocked APIs. All 8 tests passed, including existing leaderboard cases plus complete gameplay without a start key, bonuses/combos/sounds/review, duplicate-click protection, identical-choice retry after a lost response, and timeout retry with hidden answers.

Full backend suite (`npm test` from `backend`, with localhost access): **373 passed, 0 failed, 1 skipped, 374 total**. The live database test is opt-in and is intentionally skipped by the default suite. Raw output: `quiz-arena-regression-suite.log`.

Production frontend build (`npm run build` from `client`): **passed**, 1,764 modules transformed. Raw output: `quiz-arena-regression-build.log`.
