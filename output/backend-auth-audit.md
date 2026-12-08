# Backend authentication and email audit

Date: 2026-11-08 (Asia/Manila).

## Result

Existing registered users authenticate with email and password only. Password comparison, inactive-account rejection, login auditing, JWT lifetime and identifiers, local session persistence, logout revocation, and notification socket authentication remain in place. Login does not call the OTP or email service.

Public registration still requires mailbox verification before a usable session can be obtained. Registration sends one email containing a five-minute numeric OTP and the existing 30-minute verification link. The numeric OTP is now bound to a limited registration credential. Either verification method completes registration without creating a session; the user then logs in with the password. Pending registration credentials cannot access protected HTTP routes or notification sockets. Old pending login credentials cannot use registration OTP endpoints. Legacy and administrator-created users are not migrated or newly subjected to verification. Pending public registrations retain the existing explicit verification gate.

The missing local `FRONTEND_URL` caused the original configuration failure. Local development and tests now default to `http://localhost:5173/`. Production requires `NODE_ENV=production` and an explicit public HTTPS frontend URL. Invalid configured URLs remain errors. No production URL is inferred from request headers.

Live Resend delivery is still blocked externally: the configured sender domain is not verified. A real API request to Resend's delivery simulator returned HTTP 403; a second simulator-only diagnostic confirmed `sender_domain_not_verified`. The configured key was also rejected from the read-only domains endpoint with `restricted_api_key`, consistent with limited permissions. Sending-only keys do not need broader administrative permissions for application operation. No human mailbox received a test message, no application account was created for these provider checks, and no credentials or raw provider responses were logged.

The remaining deployment requirement is domain/DNS verification in Resend and an `EMAIL_FROM` address on that verified domain, with a key permitted to send from it. Production frontend configuration must also be supplied by the deployment environment. No production inbox-delivery success is claimed.

## Mongoose query audit

Replaced 23 `new: true` options with `returnDocument: 'after'`, including the `findByIdAndUpdate` alias in submission updates. Replaced two explicit `new: false` options with `returnDocument: 'before'` so their previous-document behavior remains explicit. No application `findOneAndReplace` calls were found. The final application-source scan found no remaining `new: true`, `new: false`, or `returnOriginal` query options. Filters, mutations, validation settings, upserts, result metadata, and population chains were preserved.

## Files changed in this audit

This workspace already contained other modified and untracked work. The inventory below describes this audit's edits only; existing unrelated work was preserved.

| File | Change |
| --- | --- |
| `backend/controllers/authController.js` | Password-only login; registration challenge and one combined verification email; no-store registration response. |
| `backend/controllers/otpController.js` | Registration-only code sending and verification; verification does not issue a session. |
| `backend/services/authSession.js` | Registration-scoped pending JWTs and pending-public-signup checks. |
| `backend/services/sessionRevocation.js` | Reject pending and unrecognized authentication stages while preserving legacy full sessions. |
| `backend/services/otpService.js` | Registration delivery callback, sanitized diagnostic categories, and modern query options; existing expiry, attempt, revision, and cooldown protections retained. |
| `backend/services/emailService.js` | Local/production frontend handling; Resend key and sender validation; combined OTP/link email; redacted provider failure categories. |
| `backend/config/otp.js` | Include email/frontend validation in startup configuration checks. |
| `backend/utils/diagnoseEmail.js` | Distinguish local format validation from actual provider authorization and delivery testing. |
| `backend/controllers/classController.js` | Query option replacements only. |
| `backend/controllers/emailVerificationController.js` | Query option replacements only. |
| `backend/controllers/notificationController.js` | Query option replacement only. |
| `backend/controllers/questionController.js` | Query option replacement only. |
| `backend/controllers/quizGameController.js` | Query option replacements only. |
| `backend/controllers/studentController.js` | Query option replacement only. |
| `backend/controllers/subjectController.js` | Query option replacements preserving both before/after document behavior. |
| `backend/controllers/submissionController.js` | Query option replacement only. |
| `backend/services/notificationService.js` | Query option replacement preserving result metadata. |
| `backend/services/overallAssessmentFeedback.js` | Query option replacement only. |
| `backend/services/submissionGrading.js` | Query option replacements only. |
| `backend/middleware/otpLimiter.js` | Query option replacements preserving updated counter reads. |
| `backend/utils/migrateClassesToSubjects.js` | Query option replacement preserving upsert behavior. |
| `client/src/context/AuthContext.jsx` | Persist the existing session response immediately after password login. |
| `client/src/pages/auth/Login.jsx` | Show the OTP screen only after registration; return to password login after verification. |
| `client/src/pages/auth/RegistrationOtp.jsx` | Moved/adapted from `LoginOtp.jsx`; registration wording and verification callback; existing input and rate-limit behavior retained. |
| `client/src/services/api.js` | Rename client OTP methods to registration methods; endpoint paths preserved. |
| `backend/tests/emailConfiguration.test.js` | New local/production configuration, sender/key, combined email, safe provider error and unverified-domain tests. |
| `backend/tests/passwordLogin.test.js` | New per-role password-only login tests with email services unavailable, including wrong-password and inactive-account rejection. |
| `backend/tests/helpers/registration.js` | Isolated challenge double for existing signup validation tests. |
| `backend/tests/otp.test.js` | Registration OTP HTTP flow, replay/expiry/concurrency/rate limits, pending-token isolation, old-login-token rejection and password-login checks. |
| `backend/tests/otpUi.test.js` | Registration OTP UI behavior. |
| `backend/tests/emailVerification.test.js` | Preserved link flow and direct password session expectations. |
| `backend/tests/emailVerificationUi.test.js` | Registration OTP screen, return-to-login flow, and no session persistence during registration. |
| `backend/tests/loginLoading.test.js` | Immediate password session and role dashboard expectations; loading/logout behavior retained. |
| `backend/tests/signupAgreement.test.js` | Registration challenge isolation. |
| `backend/tests/signupValidation.test.js` | Registration challenge isolation. |
| `backend/tests/userNames.test.js` | Registration challenge isolation. |
| `backend/tests/assessmentStart.test.js` | Assert modern query option. |
| `backend/tests/quizGameSecurity.test.js` | Assert modern query option. |
| `backend/.env.example` | Registration-only OTP and local/production settings guidance; no real secrets. |
| `README.md` | Updated authentication flow, deployment configuration, and safe diagnostic error descriptions. |

## Environment configuration

| Variable | Requirement |
| --- | --- |
| `NODE_ENV` | `development` locally; `production` in deployment. |
| `FRONTEND_URL` | Local default: `http://localhost:5173/`. Override for another local origin. Required in production: actual deployed frontend HTTPS URL, including any base path. Credentials in URLs and production localhost URLs are rejected. |
| `RESEND_API_KEY` | Real backend-only Resend key with sending permission for the sender domain. Syntax is checked locally; provider acceptance is a separate check. |
| `EMAIL_FROM` | Valid sender address, optionally `GradeSense AI <address@domain>`, using a Resend-verified domain. Current live sender domain is unverified. |
| `OTP_SECRET` | At least 32 random bytes encoded as 64 or more even-length hexadecimal characters. Existing generation command is documented in the example and README. |
| `JWT_SECRET` | Existing private session-signing secret. |
| `MONGO_URI` | Existing database connection; startup needs permission to create the existing authentication TTL indexes. |
| `APP_NAME` | Optional single-line name; default `GradeSense AI`. |
| `PORT` | Optional API port; default `5000`. |
| `VITE_API_URL` | Frontend API URL for the target environment; HTTPS in production. Contains no backend secret. |

Legacy SMTP link-delivery settings remain documented in `backend/.env.example` and `README.md`. Normal application startup still requires Resend for numeric OTP delivery. No real `.env` credentials were changed, copied into examples, or exposed.

## Executed checks

| Check | Actual result |
| --- | --- |
| Baseline `npm test` in backend under sandbox networking | 378 discovered: 363 passed, 13 failed, 2 skipped. Local HTTP connections were blocked with EACCES. |
| Final `npm test` in backend with local test networking enabled | 386 discovered: **385 passed, 0 failed, 1 skipped**; duration 6637.6218 ms. |
| Skipped test | Existing opt-in Quiz Arena MongoDB regression; `RUN_QUIZ_GAME_INTEGRATION` was not enabled. |
| Controlled TLS SMTP test | Passed with real Nodemailer authentication and message transfer against a local TLS server, including certificate validation and failure handling. |
| Registration/OTP integration | Passed using HTTP routes and model/provider doubles, covering verification completion, replay rejection, cooldown, expiry, attempts, pending/session isolation and direct password login afterward. |
| `npm run build` in client | Passed; Vite built 1764 modules. |
| `npm run diagnose:email` using the actual local backend environment | Passed local Resend key/sender/URL format validation using the local frontend default; does not authenticate with the provider. |
| `assertOtpConfigured()` using actual local backend environment | Passed startup configuration validation. |
| Live Resend simulator send | **Failed, HTTP 403**. Diagnosis confirmed unverified sender domain. No inbox-delivery success. |
| Read-only Resend domains lookup | Rejected: HTTP 401, `restricted_api_key`; domain administration is unavailable through this key. |
| Final deprecated-option source scan | Passed; no deprecated query options remain in application JavaScript. |
| `git diff --check` | Passed. |

Evidence files: `output/backend-auth-audit-baseline.log`, `output/backend-auth-audit-tests.log`, `output/backend-auth-audit-client-build.log`, and `output/backend-auth-audit-provider.json`.

Provider references: [Resend verified domains](https://resend.com/docs/dashboard/domains/introduction), [Resend errors](https://resend.com/docs/api-reference/errors), [Resend test email simulator](https://resend.com/changelog/sending-test-emails). Query semantics: [Mongoose 9 migration](https://mongoosejs.com/docs/migrating_to_9.html).
