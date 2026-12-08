GradeSense AI verification investigation — 2026-11-12

The current backend/.env sender is GradeSense AI <onboarding@resend.dev>; FRONTEND_URL is http://localhost:5173. The key is present and correctly formatted. A fresh diagnostic process loaded that file without an inherited RESEND_API_KEY override. Live sending proves this configured key has sending permission for the test sender. This does not inspect the environment of the already-running backend process; restart the backend to apply edited environment variables. The backend root on localhost:5000 responded HTTP 200 during inspection.

The reproduced provider failure is HTTP 403, name validation_error, with the message pattern: "You can only send testing emails to your own email address ([redacted])." The onboarding sender is restricted to the Resend account recipient for ordinary mailbox delivery. The application correctly represents the upstream provider failure as HTTP 503, but previously collapsed that specific reason into a generic sender/recipient/permissions message. It now reports EMAIL_RESEND_RECIPIENT_RESTRICTED with explicit sandbox guidance. The default sender is correctly configured for this limited test mode. No API key change is required by the observed successful sends.

The official Resend delivery simulator accepted a token-free diagnostic, so it is not a useful unauthorized-recipient test in this account. A separate reserved .invalid recipient was rejected with the sandbox restriction. A token-free email sent to the authorized account address identified by Resend was accepted. A deliberately invalid API key returned HTTP 401 / validation_error. Delivery-status retrieval returned restricted_api_key; therefore actual inbox receipt is not verified. No OTPs, verification tokens, links, recipient addresses, credentials, or full payloads are stored in the evidence file.

Login returns HTTP 403 / EMAIL_VERIFICATION_REQUIRED after correct password validation when a non-admin account requires verification and is not verified. This is intentional. Tests confirm HTTP 403 before verification and successful password login after atomic verification. No live user's password or verification state was changed for testing.

Changes in this investigation:

- backend/services/emailService.js: classify the specific Resend sandbox restriction; return actionable public guidance; log a canonical providerMessage along with the safe provider error name and HTTP status. Raw provider text is never logged because it can include recipient addresses or other sensitive text.
- backend/tests/emailConfiguration.test.js: verify sandbox classification and log redaction against provider text containing an address, API-key-like string, OTP, and token.
- backend/tests/emailVerification.test.js: assert the specific sandbox error in the HTTP resend failure test.
- output/resend-current-provider.json: redacted live diagnostic evidence.
- output/resend-current-fix.md: this report.

All 67 focused regression tests passed, with zero failures or skips:

```powershell
cd backend
node --test tests/emailConfiguration.test.js tests/emailVerification.test.js tests/emailVerificationUi.test.js tests/otp.test.js tests/otpUi.test.js tests/passwordLogin.test.js
```

Tests cover successful mocked verification delivery/resend, invalid sender rejection before network access, invalid API keys, provider errors, malformed/expired/replayed tokens, duplicate requests and cooldowns, and login before/after verification. Live provider testing uses token-free diagnostics rather than exporting live authentication secrets. OTP generation, expiry, cooldowns, token consumption, UI, and authentication remain unchanged.

For ordinary local mailbox tests with onboarding@resend.dev, use the email address registered with the Resend account. To verify registrations using other recipients, add a domain you own in Resend, configure its required DNS records, verify it, and change EMAIL_FROM to an address on that exact domain with an appropriately scoped sending key. Restart the backend after environment changes. Localhost frontend/backend URLs can remain unchanged.

[Resend error reference](https://resend.com/docs/api-reference/errors)

[Resend test recipients](https://resend.com/docs/dashboard/emails/send-test-emails)
