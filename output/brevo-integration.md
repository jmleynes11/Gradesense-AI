# Brevo integration verification

## Result

- Replaced Resend sending with POST https://api.brevo.com/v3/smtp/email, using the backend-only api-key header and existing sender environment variables.
- Live request using backend/.env was accepted by Brevo with a non-empty messageId. One email was addressed to the configured verified sender mailbox. No account or database writes were made. The generated demonstration code has no associated registration and cannot authenticate.
- Inbox receipt, real MongoDB registration, and production delivery have not been verified.
- Configuration diagnostic passed for Brevo.
- Backend suite: 445 tests, 443 passed, zero failed, two skipped. The skips concern assessment integrity and Quiz Arena MongoDB integration; email tests, including localhost TLS SMTP, ran successfully. Full output: brevo-backend-tests.log.
- Client production build passed, with a bundle-size warning.
- Role-specific localhost HTTP tests exercised student and teacher registration through the Brevo request payload, single-use OTP verification, and password login using database doubles and mocked provider responses.
- Expiration boundaries, cooldowns, replacement, attempt caps, concurrent operations, failure cleanup, safe logs, provider rejection, malformed responses, network failure, and timeout behavior are covered by passing regression tests.
- No active Resend imports, dependency entries, API endpoints, or old environment variable references remain in backend runtime/configuration/tests. Historical output artifacts were preserved.
- No frontend files, authentication controllers/routes, OTP service, models, or rate limiters were edited for this integration. Pre-existing workspace changes were preserved.

## Modified files

| File | Change |
| --- | --- |
| backend/services/emailService.js | Brevo request, sender/config validation, timeout, messageId acceptance, safe error categories; preserves legacy SMTP fallback |
| backend/config/otp.js | Requires Brevo settings at startup; leaves OTP constants unchanged |
| backend/templates/otpEmail.js | Refines registration wording, purpose-aware preview, and light-mode presentation; retains escaped HTML and plain text |
| backend/utils/diagnoseEmail.js | Brevo local configuration diagnostic with explicit limits |
| backend/.env.example | Documents backend Brevo variables |
| backend/.env | Removes unused RESEND_API_KEY and EMAIL_FROM; preserves Brevo credentials and other settings; remains Git-ignored |
| backend/package.json | Removes Resend dependency |
| backend/package-lock.json | Removes Resend and its unused dependency tree |
| backend/tests/emailConfiguration.test.js | Brevo configuration, payload, error redaction, malformed response, timeout/network tests |
| backend/tests/otp.test.js | Brevo mocks and startup checks; student and teacher HTTP registration through provider payload |
| backend/tests/emailVerification.test.js | Brevo HTTP resend failure coverage; preserves existing verification checks |
| backend/tests/emailSmtpTransport.test.js | Clears Brevo settings for isolated legacy SMTP regression |
| README.md | Brevo setup, localhost test sequence, failure handling, and Render/Netlify environment guidance |
| output/brevo-backend-tests.log | Full backend regression output |
| output/brevo-integration.md | This verification record |

## Localhost delivery checks

1. Keep existing backend/.env. Verify BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME, OTP_SECRET, JWT_SECRET, MONGO_URI, and FRONTEND_URL=http://localhost:5173/ (or actual Vite port).
2. In backend run npm install, npm run diagnose:email, then npm run dev. In client run npm run dev in another terminal. The diagnostic validates configuration only and sends no email.
3. Register a new student using a mailbox you control and a unique student number. Confirm actual inbox/spam receipt and enter the OTP within five minutes. Confirm password login works after verification.
4. Repeat with a new teacher and another available mailbox.
5. Test a wrong code, five failed attempts, five-minute expiry, the 60-second resend cooldown, old-code invalidation after replacement, and successful verification with the latest code. Keep recovery within the 15-minute pending challenge window.
6. On a separate pending signup, verify the existing one-use link. Confirm it cannot be reused.
7. Check Brevo transactional delivery/bounce logs when an accepted message does not arrive. The live demonstration email is not associated with an account; only registration-generated codes can complete registration.

For production set the same Brevo credentials on Render's backend, NODE_ENV=production, and FRONTEND_URL to the deployed Netlify HTTPS URL, then redeploy and repeat mailbox checks. Keep credentials out of Netlify frontend variables and VITE_* settings.

API reference: https://developers.brevo.com/reference/send-transac-email
