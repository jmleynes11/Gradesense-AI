GradeSense AI Resend verification fix — 2026-11-11 (Asia/Manila)

The live provider diagnostic confirmed HTTP 403 / validation_error because the domain in EMAIL_FROM is not verified. The configured sender uses gmail.com. Resend requires a domain you own and control through DNS; a personal Gmail address cannot be authorized as your application's Resend sender. Localhost is unrelated to this rejection.

RESEND_API_KEY exists in backend/.env, loads into the official Resend SDK, and passes local format validation. A live domain-list request returned HTTP 401 / restricted_api_key: this key cannot inspect domains. That restriction is compatible with a sending-only key and does not establish an invalid key. The independent sending request reached Resend and was rejected specifically for the unverified sender domain. The exact account domain inventory and key domain scope still require dashboard inspection. No API key or raw provider response was printed or stored.

Changes:

- backend/controllers/emailVerificationController.js: an attempted send that fails now returns HTTP 503 with emailSent=false and a fixed, redacted error code/message. It previously logged the failure and returned HTTP 200. Resend's upstream 403 is treated as a server email configuration failure, not a user authentication failure.
- backend/services/emailService.js: reuse the validated Resend configuration for verification delivery; classify thrown provider failures as well as returned errors; distinguish restricted key permissions from authentication failures; explain domain ownership and DNS requirements. An SDK response without a message ID remains a failure.
- backend/.env: added FRONTEND_URL=http://localhost:5173. Existing sender and credentials were preserved because no authorized replacement sender was supplied.
- backend/.env.example: blank credential/sender fields and explicit setup guidance for owned domains, DNS, localhost HTTPS requests, and backend-only secrets.
- backend/tests/emailConfiguration.test.js and backend/tests/emailVerification.test.js: added SDK request/authentication checks, localhost URL assertions, missing credential and transport failure checks, and HTTP provider-failure regression coverage.
- output/resend-localhost-fix.md: this report.

Verification tokens still use the existing random 32-byte generation, SHA-256 storage, 30-minute expiry, and atomic single-use consumption. The atomic 60-second per-account resend cooldown and request rate limits remain in force, including after delivery failures. Registration continues to report a created but unverified account with emailSent=false when delivery fails. No UI, authentication exemption, OTP expiry, MongoDB schema, or unrelated feature was changed.

Validation:

```powershell
cd backend
node --test tests/emailConfiguration.test.js tests/emailVerification.test.js tests/emailVerificationUi.test.js tests/emailSmtpTransport.test.js tests/otp.test.js tests/otpUi.test.js tests/passwordLogin.test.js tests/signupValidation.test.js tests/signupAgreement.test.js
npm run diagnose:email
```

All 83 focused tests passed, with zero failures or skips. Coverage includes registration delivery and resend; invalid, expired, replayed, and concurrent tokens; already verified and exempt accounts; cooldown and duplicate prevention; localhost links; missing credentials; provider 401/403/429/500 responses; transport failures; and responses with no message ID. Controller/HTTP tests isolate MongoDB with the existing in-memory mocks; they do not modify the user's database. Resend success paths use mocked provider acceptance, not proof of real inbox delivery. The existing SMTP test also passed using a local TLS server.

The local configuration diagnostic passed and reports the frontend URL source as environment. Live outbound HTTPS reached Resend. A token-free diagnostic sent to Resend's documented delivered@resend.dev simulator returned HTTP 403 / validation_error, categorized as sender domain unverified. No human recipient, account writes, or database writes were involved. Actual inbox delivery remains blocked by sender configuration.

Automatic approval review rejected an initial live verification test because its payload would have transmitted a verification token and localhost link to the external simulator. That test did not run. The approved replacement used fixed diagnostic text with no token, verification link, or account data.

Required manual configuration:

1. Open https://resend.com/domains in the account/team associated with the backend API key. Add a domain or exact sending subdomain that you own and can manage through DNS. Do not add gmail.com.
2. In the domain's Records tab, copy every required sending DNS record into that domain's authoritative DNS provider. Use the exact record types, names, values, and priorities displayed by Resend for DKIM and SPF/Return-Path. Resend may display TXT/MX or CNAME configurations. Keep any required CNAME records unproxied. Do not invent DNS values.
3. Run Verify DNS Records in Resend and wait until the sending domain is verified. If you already have a verified domain, use an address on that exact domain instead of verifying a new one.
4. Open https://resend.com/api-keys. Confirm the existing key has permission to send from that exact domain in the same team. A sending-only key is sufficient; full-access permission is unnecessary for this application. If the key is scoped to another domain, update its scope or create the appropriately scoped sending key and store it only in backend/.env.
5. Set EMAIL_FROM in backend/.env to your authorized address on that verified domain. Keep RESEND_API_KEY set to the actual backend secret and FRONTEND_URL=http://localhost:5173. Never place the secret in frontend configuration or a VITE_* variable. The frontend's default API base remains http://localhost:5000/api.
6. Restart the backend on port 5000 and run npm run diagnose:email from backend. This command validates local settings; it does not independently prove domain verification or inbox receipt.
7. Keep Vite running on localhost:5173. Use a pending public signup and its resend control, allowing 60 seconds between email attempts. In Resend's email logs, confirm provider acceptance and delivery, then open the received link on the computer running Vite. It should open http://localhost:5173/#verify-email?token=... and enable ordinary login after verification. Another device's localhost points to that device, not this development computer.

Localhost sending is supported: Express makes outbound HTTPS requests to Resend, and the link returns to the configured frontend. No public backend URL, tunnel, or webhook is required to send verification emails. Successful live delivery with the current Gmail sender is not possible; manual sender-domain configuration remains required.

Primary references:

- [Add and verify a domain](https://resend.com/docs/add-a-domain)
- [API errors](https://resend.com/docs/api-reference/errors)
- [Manage API keys](https://resend.com/docs/dashboard/api-keys/introduction)
- [Send test emails](https://resend.com/docs/dashboard/emails/send-test-emails)
- [Official Node.js SDK usage](https://resend.com/docs/send-with-nodejs)
