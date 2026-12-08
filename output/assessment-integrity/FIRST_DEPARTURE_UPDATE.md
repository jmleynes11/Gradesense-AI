# First-departure assessment submission — November 12, 2026

This change supersedes the former three-departure policy and return-confirmation behavior described in IMPLEMENTATION.md.

The Assessment Instructions now show the exact requested IMPORTANT NOTICE in a bold orange warning panel with an accessible warning icon. The first transition to hidden immediately queues automatic submission, including tab switches and browser minimization. The assessment's own Back control submits before leaving. Page navigation/unmount sends an owner-validated keepalive request; React effect replays are excluded. Opening instructions or initially mounting the active assessment does not count as a departure.

The existing violation endpoint now enforces a one-departure limit. Current answers and the attempt freeze can be committed in one revision-checked atomic operation. Existing authentication, attempt ownership, grading, unique submission index, retry queue and recovery logic remain in use. No schema changes were necessary. Submitted attempts cannot resume answering. Results display: “Your assessment has been automatically submitted because you left the assessment page.” Quiz Arena and unrelated modules were not changed.

Verification: full automated suite 434 passed, zero failed, two opt-in integrations skipped; separately enabled assessment MongoDB integration six passed; production frontend build passed with a large-bundle warning. Logs are first-departure-full-tests.log, first-departure-integration.log, first-departure-tests.log, first-departure-ui-final.log and first-departure-build.log in this directory.

Abrupt process termination or loss of connectivity can prevent delivery of browser requests. Keepalive delivery is best effort and subject to browser payload limits. Persisted drafts/activity retry on restoration, and backend expiry remains enforced. Native browser/OS interactions were not manually tested.
