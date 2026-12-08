# GradeSense AI testing evidence

Actual local execution on 08 November 2026, Asia/Manila. The final ledger contains 153 unique planned cases: 142 executed, 134 PASS, 8 FAIL and 11 NOT TESTED. Pass rate: 134 / 142 × 100 = 94.37%. The existing automated suite is a separate population: 357 PASS and 1 FAIL out of 358.

## Primary records

| File | Purpose |
|---|---|
| test-results.json | Final case IDs, inputs, expected/observed results, timestamps, status and evidence references. |
| api-transcript.json | Actual methods, endpoint paths, HTTP statuses, response bodies and client elapsed times. Credentials and tokens are redacted at capture. Includes fixture setup and repeated performance requests. |
| counts-audit.json | Counts by category; NOT TESTED cases excluded from executed-case pass rates. |
| defects.json | Eight OPEN records: seven product/configuration defects and one existing automated-test assertion failure. |
| report-data-audit.json; final-quality-audit.json | Report totals, unique IDs, existing evidence references, blank approval fields and template preservation checks. |
| secret-exposure-audit.json | Exact configured-secret and JWT-shape scan results; secret values are not printed. |

## Runtime, database and performance

execution-start.json records measured host/runtime details. database-environment.json records the actual database engine and installed backend package versions. configuration-presence.json records presence only, not secret values. source-inventory.json records file hashes from the inspected source.

backend-startup-network-retry.log records successful Atlas startup and actual provider/runtime events. backend-startup.log retains the initial restricted-network failure. frontend startup logs retain the transport recovery history; frontend-build.log records the completed build.

Performance samples are in test-results.json and api-transcript.json. PT-007 retains the first Chrome navigation measurement; browser-environment.json records a later navigation sample. Provider-only log times and complete API client times have different boundaries.

automated-tests.log and automated-tests-network-retry.log retain both baseline attempts. The first run had localhost transport failures. The host-network run has one unresolved Retry-After assertion. Neither run is a post-correction regression result.

## Screenshots and generated files

PNG files are actual Chrome/Edge captures. UI-004, UI-005 and UI-006 show initial navigation/loading states; the later *_Ready.png files show completed controls. UI-007 is viewport emulation, not a physical smartphone. UI-008 shows a separate one-question 10/10 dashboard fixture, distinct from the primary weighted 7/10 test.

fixture-assessment-report.pdf and fixture-assessment-report.xlsx are actual application exports from the disposable weighted 7/10 assessment. export-content-verification.json records their content checks. The unauthenticated download check accessed only this generated disposable report.

fixtures/ and fixture-file-manifest.json retain the actual upload inputs and hashes. The PPTX fixture is a minimal slide-XML archive accepted by the implemented extractor; its result does not establish complete PowerPoint interoperability.

## Execution history and cleanup

Console/error logs retain actual harness interruptions and recovery. harness-adjudication.json preserves the original UI-010 false failure and its evidence-based correction: the captured title was uppercase. No application change or post-fix rerun occurred. previous-unexecuted-scope.json preserves cases later executed for the first time during coverage completion.

Fixture manifests, cleanup.json, cleanup console logs and final-cleanup-verification.json document scoped cleanup. The final verification found zero users for recorded run prefixes and zero remaining linked records for the explicitly checked first/last fixture IDs. generated-server-file-cleanup.json records removal of the generated server exports; evidence copies remain here. service-stop-verification.json records local listening-port state after stopping the QA-started services.

No application source/configuration correction, post-correction retest, human expert evaluation or authorized signature was recorded. The completed report is in the project root. SHA256SUMS.txt covers the evidence files except itself; it is an integrity manifest, not an assertion of independent certification.
