# BUG-007 verification

Execution date: 10 November 2026 (Asia/Manila). Runtime: Node v24.14.0, Windows PowerShell. Existing unrelated workspace changes were retained.

## Finding

The assertion was incorrect. No limiter implementation change was required.

`backend/middleware/otpLimiter.js` uses MongoDB-backed, clock-aligned fixed buckets. The stored expiry is the next bucket boundary. Its rejection handler returns `max(1, ceil((resetTime - Date.now()) / 1000))` in both the Retry-After header and JSON. A response with 30 seconds remaining is valid near an hourly boundary. The independent OTP issuance cooldown is 60 seconds; it does not impose a 60-second minimum on rate-limit responses.

Limits retained:

| Operation | Per user | Per IP | Window |
|---|---:|---:|---|
| Send | 5 requests | 20 requests | Fixed hour |
| Verify | 10 requests | 30 requests | Fixed 15 minutes |

Send attempts rejected by the issuance cooldown still consume the request counters, as before.

## Before correction

1. `node --test tests/otp.test.js` in `backend`, restricted environment: 16 passed, six failed, zero skipped. All six failures were local HTTP connections denied with EACCES; these did not reproduce the assertion.
2. Same unchanged command with localhost access: 22 passed, zero failed, zero skipped. This did not reproduce the time-sensitive assertion at the current wall clock.
3. Created a temporary sibling copy `backend/tests/otp.bug007-repro.cjs` from the original test source. Only replaced the HTTP helper's `now = originalDateNow()` with the controlled time and Node Date timer mocking below, and added logging immediately before the original assertion:

```js
now = Date.UTC(2026, 10, 3, 12, Number(process.env.BUG007_MINUTE), 30);
mock.timers.enable({ apis: ["Date"], now });
```

Both Date APIs must agree so pending-token creation, JWT verification and pending-record expiry remain consistent. Ran `node --test --test-name-pattern='HTTP per-user limits' tests/otp.bug007-repro.cjs` with BUG007_MINUTE set separately to 0 and 59. The temporary test file was removed after reproduction.

| Synthetic UTC clock | Status | Header Retry-After | JSON retryAfter | Original `> 60` assertion |
|---|---:|---:|---:|---|
| 2026-11-03 12:00:30.000 | 429 | 3570 | 3570 | Pass |
| 2026-11-03 12:59:30.000 | 429 | 30 | 30 | Fail |

Raw logs: `reproduce-minute-0.log` (one passed, exit 0), `reproduce-minute-59.log` (one failed at the original assertion, exit 1).

## Correction and coverage

Modified only `backend/tests/otp.test.js` plus the execution report and this evidence directory for BUG-007. The HTTP helper accepts an optional frozen Date clock. Timer mocks reset after each test. The two original rate-limit scenarios now run at five controlled positions and assert exact headers and limiter JSON, including rounded one-second values immediately before reset.

| Synthetic UTC start | Send Retry-After | Verify Retry-After |
|---|---:|---:|
| 12:00:00.000 | 3600 | 900 |
| 12:07:30.000 | 3150 | 450 |
| 12:59:00.000 | 60 | 60 |
| 12:59:30.000 | 30 | 30 |
| 12:59:59.999 | 1 | 1 |

The per-user cases exercise two pending registrations for the same user, five send attempts before the sixth is limited, and ten verification requests before the eleventh is limited. They inspect counter hits and reset timestamps. At the quarter-hour boundary, verification resets while the hourly send cap remains active. At the hourly boundary both counters reset; a remaining issuance cooldown still rejects a resend for its actual remaining duration. Fresh pending tokens at advanced times avoid confusing token expiry with limiter reset.

The per-IP cases use separate accounts for twenty sends and thirty verification requests before the next request is limited. They check exact retry header/body values and acceptance after each relevant boundary. Malformed verification codes keep those aggregation probes independent of random code values and successful-verification account changes.

`backend/middleware/otpLimiter.js` was not edited. Its inspected SHA256 is `3FC14B3BA63A2C1EDC85E34E90EF45208797B73F2E6F040AE065F4D56B14A24D`.

## Actual results after correction

| Command, working directory `backend` | Passed | Failed | Skipped | Total | Exit |
|---|---:|---:|---:|---:|---:|
| `node --test tests/otp.test.js` | 30 | 0 | 0 | 30 | 0 |
| `node --test tests/*.test.js` | 400 | 0 | 1 | 401 | 0 |

The full suite includes all thirty final OTP tests. The skipped case is the opt-in Quiz Arena authenticated API/MongoDB integration test; RUN_QUIZ_GAME_INTEGRATION was not enabled. Logs: `otp-tests.log`, `backend-tests.log`. `git diff --check` returned exit 0 (existing line-ending warnings were emitted).

OTP verification uses real local HTTP, routing, JWT and limiter code with in-memory MongoDB model doubles and mocked email delivery. It does not validate live Atlas atomicity, TTL cleanup, multi-instance sharing, reverse-proxy addressing, actual email delivery or browser behavior. No new product defect or successful live OTP flow is inferred from these results. Original planned system-case counts remain historical.
