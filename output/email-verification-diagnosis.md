# Email verification diagnosis — 3 November 2026

The code corrections and local tests are complete. Actual external verification email delivery remains blocked by missing SMTP configuration. Production email delivery has not been established.

## Root cause

The open GradeSense registration window displays the reported error at `http://localhost:5173/`. Its backend email service checks configuration before creating the account or contacting SMTP. Neither `backend/.env` nor the inherited execution environment contains `FRONTEND_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, or `SMTP_FROM`.

The immediate required missing variables are `SMTP_HOST`, `SMTP_FROM`, and `FRONTEND_URL`. `SMTP_USER` and `SMTP_PASS` are also absent and must be supplied for authenticated providers such as Gmail. Port and TLS mode have defaults: port 587 with STARTTLS. Missing credentials are not a demonstrated Gmail authentication failure: no provider is currently configured, so no real provider was contacted.

The prior implementation returned the same unavailable error for configuration errors and SMTP failures, and logged only a generic delivery failure. This obscured the distinction between missing configuration, authentication rejection, connectivity/TLS problems, and recipient/sender rejection. Values in `.env.example` are documentation; they do not populate `.env` or a deployed backend's environment.

The new `npm run diagnose:email` command reproduces this local condition as `EMAIL_CONFIG_MISSING` and lists the three required variable names without exposing their values. Running it from the backend directory and running `node backend/utils/diagnoseEmail.js` from the repository root produce the same configuration result.

## Files inspected

- Frontend: `client/src/pages/auth/Login.jsx`, `EmailVerification.jsx`, `ResendVerification.jsx`; `client/src/context/AuthContext.jsx`; `client/src/services/api.js` and `signupValidation.js`; `client/.env.example`.
- Backend: `backend/controllers/authController.js`, `emailVerificationController.js`, `adminController.js`; `backend/services/emailService.js`; `backend/utils/emailVerification.js`; `backend/models/User.js`; `backend/middleware/authMiddleware.js` and `emailVerificationLimiter.js`; `backend/routes/authRoutes.js`; `backend/server.js`; `backend/config/db.js`; `backend/package.json`.
- Configuration/runtime evidence: `backend/.env` and process environment inspected for presence only; `backend/.env.example`; `backend/backend.log`, `backend/backend.err.log`, and `client/vite-dev.err.log` checked for relevant error categories without copying raw sensitive content; `start-gradesense.bat`; `README.md`; repository remote and deployment/configuration file inventory; the open GradeSense browser window.
- Tests: `backend/tests/emailVerification.test.js`, `emailVerificationUi.test.js`, `signupValidation.test.js`, `signupAgreement.test.js`, `userNames.test.js`, and `loginLoading.test.js`.

No deployment provider manifest, production domain, deployment CLI, or accessible production hosting dashboard was identified. The open application window is local. Production environment values cannot be inferred from local `.env` or the error text and were not inspected.

## Files modified by this fix

Changes from the earlier login-loading and initial verification tasks already existed in the working tree. This fix changes only these files:

1. `backend/services/emailService.js` — configuration validation, safe error classification/logging, SMTP preflight.
2. `backend/controllers/authController.js` — recover pending duplicate signups, report delivery failures accurately, retain unverified state.
3. `backend/controllers/emailVerificationController.js` — invalid-address code and specific safe delivery logs.
4. `backend/server.js` — load `backend/.env` relative to the server file, independent of working directory; injected environment values still take precedence.
5. `backend/utils/diagnoseEmail.js` — new read-only SMTP configuration/connection/authentication diagnostic; sends no email and performs no database operations.
6. `backend/package.json` — add `diagnose:email` script.
7. `client/src/pages/auth/Login.jsx` — recovery controls for pending duplicate signup and failed/lost backend responses.
8. `client/src/services/api.js` — bound registration requests with a 45-second timeout.
9. `backend/tests/emailVerification.test.js` — configuration, SMTP error classification, redaction, recovery, and exemption checks.
10. `backend/tests/emailVerificationUi.test.js` — pending duplicate and connection-failure recovery checks.
11. `backend/tests/emailSmtpTransport.test.js` — new real SMTP protocol/TLS/authentication/message-transfer and diagnostic-command test against a temporary local server.
12. `backend/.env.example` — clarify deployment settings, TLS ports and Gmail App Password use.
13. `README.md` — diagnostics, error categories, configuration format, production steps and test limits.
14. `output/email-verification-diagnosis.md` — this report.

## Specific behavior

- Missing configuration, invalid configuration, SMTP authentication failure, SMTP connection/TLS failure and delivery failure now have separate codes and user-safe messages.
- Logs contain only operation, failure code, configuration variable names, allowlisted SMTP error/command names and numeric SMTP response codes. Raw provider messages, credentials, usernames, addresses, verification tokens and message contents are excluded.
- Invalid email format, expired tokens and invalid/consumed tokens retain separate backend responses.
- A pending public signup retried with the same email returns `REGISTRATION_PENDING_VERIFICATION` and exposes resend. It does not insert a duplicate, replace the password or alter account details.
- Failed sending leaves the new account pending and unverified, with recovery controls. Successful resend generates a fresh token and invalidates its predecessor. Existing token expiry, atomic consumption, account cooldown and IP limits remain in place.
- A failed or timed-out registration response also exposes resend, because the account may have been created before the response was lost.
- Public resend responses remain generic to avoid disclosing account existence. Specific sending failures appear in safe backend logs.
- Verification is never bypassed, and no account is automatically marked verified.

## Configuration required

Configure actual values in `backend/.env` locally and separately in the production API host's backend service **Environment / Variables / Secrets** settings. Never place SMTP credentials in frontend code or `VITE_` variables.

```dotenv
FRONTEND_URL=https://your-actual-frontend-domain/
SMTP_HOST=your-provider-smtp-host
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASS=your-provider-password-or-app-password
SMTP_FROM="GradeSense AI <your-authorized-sender@example.com>"
```

These are placeholders, not functioning credentials. Locally, the observed frontend URL is `http://localhost:5173/`; use that as `FRONTEND_URL` for this local instance. Set the actual HTTPS frontend URL in production, including its base path when applicable. Production mode rejects localhost verification links. Port 465 requires `SMTP_SECURE=true`; port 587 requires `SMTP_SECURE=false` and STARTTLS. TLS certificate validation remains enabled.

For Gmail password authentication, use `SMTP_HOST=smtp.gmail.com`, the full Gmail address as `SMTP_USER`, a Google App Password without display spaces as `SMTP_PASS`, and an authorized sender. A regular Google account password is not the required App Password. The actual Google credential type could not be verified because no SMTP credentials are configured here. See [Google App Passwords](https://support.google.com/accounts/answer/185833), [Nodemailer Gmail guidance](https://nodemailer.com/guides/using-gmail), and [SMTP configuration](https://nodemailer.com/smtp).

## Test results

`npm test` in `backend`: **332 passed, 0 failed, 0 skipped**. `npm run build` in `client`: passed. `git diff --check`: passed.

| Scenario | Result and scope |
| --- | --- |
| New public teacher/student registration | Passed with controlled database fixtures; no JWT issued before verification. |
| Invalid email format | Rejected on frontend/backend. |
| Verification email successfully sent | Real Nodemailer transport authenticated and transmitted the message to a controlled localhost SMTP receiver over trusted TLS. External-provider delivery remains untested. |
| Verification email successfully received | The controlled SMTP receiver captured the message and verification link. Receipt in an external inbox is blocked by missing real SMTP configuration. |
| Verification link and verified login | Passed HTTP/controller/UI tests with controlled database fixtures, including local/production URL generation. |
| Unverified login | Blocked; no JWT issued. |
| Resend and duplicate registration | Passed cooldown, token replacement, unchanged-password/details, and duplicate prevention checks. |
| Expired/invalid/reused tokens | Rejected; concurrent consumption permits one success only. |
| Missing/invalid configuration | Correct specific codes and safe logs. Local preflight reports missing required settings. |
| SMTP authentication failure | Real localhost server rejection classified as authentication failure; safe logging tested. |
| Connection/TLS failure | Error classification and redaction tested. No production connection attempted without configuration. |
| Sender/recipient delivery failure | Real localhost recipient rejection classified as delivery failure. |
| Existing accounts and existing sessions | Regression tests passed; no new verification requirement. |
| Admin-created student, teacher and admin accounts | Regression tests passed; no verification marker or email added to admin creation. |
| Production email configuration | Not tested: production backend URL/provider/access and credentials were not available. |

The SMTP transport test uses a temporary self-signed localhost certificate explicitly trusted by its test client. It does not disable certificate validation or change production trust settings. The preflight also runs in a child process from the repository root, proving connection/authentication works without sending a test email. Its output contains no credentials.

## Production requirements and remaining blocker

The actual missing production variables remain unverified because production hosting access is unavailable. Configure the required values above in the deployed API service, keep `VITE_API_URL` pointed at that API, deploy these changes, and restart/redeploy the backend after environment changes. Run `npm run diagnose:email` in the deployed backend's shell. A local success cannot establish production DNS, network egress or authentication.

If the hosting plan blocks outbound SMTP, the host/provider must supply a supported outbound SMTP configuration. No provider change, paid service, invented credential or verification bypass was introduced. After the deployed preflight passes, actual sender acceptance and inbox receipt still require a public signup with a mailbox controlled by the tester, including following the delivered link and logging in. Check the provider's delivery/bounce records if a message is accepted but not received.

Existing account records were not edited or migrated during this work. No live database writes or external verification emails were performed. The admin creation controller, admin routes, admin UI and authentication middleware were not changed by this fix. Only newly self-registered public accounts remain subject to verification.
