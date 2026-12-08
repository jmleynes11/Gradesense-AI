# BUG-004 verification

Date: 2026-11-10 (Asia/Manila).

## Changes

- `backend/middleware/uploadMiddleware.js`: assign status 400 and code `UNSUPPORTED_FILE_TYPE` to the existing unsupported-extension error.
- `backend/middleware/errorHandler.js` and `backend/server.js`: extract and reuse the existing global error serializer without changing its behavior.
- `client/src/pages/teacher/AIGenerator.jsx`: expose the error as an accessible alert; describe a selected file as `Selected for upload` instead of reporting premature success.
- `backend/tests/uploadValidation.test.js`: exercise multipart HTTP validation and the frontend error/retry flow.

The accepted extensions remain `.pdf`, `.docx`, `.pptx`, and `.txt`, with case-insensitive matching. The Multer file-size setting remains `10 * 1024 * 1024` bytes. No MIME policy or additional upload restrictions were introduced.

## Actual results

| Check | Result |
| --- | --- |
| Authenticated multipart POST `/api/ai/generate-quiz`, harmless text named `lesson.exe`, `lesson.pdf.exe`, or `lesson` | Each returned HTTP 400 and `{ "message": "Unsupported upload type.", "code": "UNSUPPORTED_FILE_TYPE" }` |
| Same endpoint without a token | HTTP 401; authorization still precedes upload validation |
| Upload-boundary probe for PDF, DOCX, PPTX, TXT, in lower and uppercase | All eight accepted, HTTP 200 |
| TXT upload of 10 MiB minus one byte | Accepted at upload boundary, HTTP 200 |
| TXT upload of exactly 10 MiB and 10 MiB plus one byte | Both HTTP 413, `LIMIT_FILE_SIZE`, `Uploaded file is too large.` |
| Frontend unsupported-file submission through the real API client | Error propagated with status 400 and validation code; rendered red `role="alert"` text was `Unsupported upload type.` |
| Frontend after rejection | Submit button enabled, `aria-busy` false; no `Uploaded Successfully` text |
| File removal and supported-file retry | File selection removed; retry cleared the prior alert and reached document validation, returning 422 for deliberately empty TXT; submit button enabled afterward |
| Files remaining after accepted, rejected, and oversized requests | Upload directory contents matched the pre-test snapshot |
| `node --test tests/uploadValidation.test.js` from `backend` | Seven passed, zero failures (parent plus six subtests) |
| `npm test` from `backend` | 392 passed, one skipped, zero failures; 393 total |
| `npm run build` from `client` | Passed |
| `git diff --check` | Passed |

The regression starts an isolated loopback Express server using the actual AI router, JWT authorization, Multer upload middleware, AI controller for the empty-TXT retry, and production error handler. Database user/revocation lookups are stubbed. The format/size probes exercise the upload boundary and do not claim successful document extraction or AI generation. Frontend verification compiles and interacts with the actual component and uses the real API client against the local endpoint; it is not a browser visual inspection. No live database or AI provider was contacted. The skipped backend test is the opt-in Quiz Arena database integration test.

The first sandboxed run could not connect to loopback (`EACCES`). The subsequent targeted and full-suite runs with loopback access passed. Logs: `output/bug-004-backend-tests.log`, `output/bug-004-client-build.log`.
