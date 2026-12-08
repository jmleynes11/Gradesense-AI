# Initial audit — before application fixes

Fresh evidence: `baseline-network-tests.log` (400 pass, 1 opt-in skip), `client-build.log`, `baseline-complete-workflows.json` (79 executed; 56 pass, 23 fail). Earlier repository QA reports are historical evidence only.

Confirmed defect groups:

1. Admin creation accepts malformed emails and one-character passwords.
2. Deleting a nonexistent account falsely succeeds.
3. Schema validation is serialized as HTTP 500, and internal database errors are returned verbatim.
4. Compound sparse unique assessment hash index includes teachers with a missing hash, preventing multiple manually created assessments.
5. Invalid True/False answer keys silently become True; negative question points are accepted.
6. Question reordering accepts foreign references and incomplete arrays; assessment creation accepts foreign question references.
7. Question updates accept changes to teacher and assessment ownership.
8. Published questions remain editable; closing a published assessment permits unrelated content edits.
9. Answer normalization erases meaningful punctuation: C# matches C++; valid C++/C# choices collapse into duplicates.
10. Configurable passing marks are ignored by submission totals and teacher total overrides.
11. A missing total override score silently overwrites a valid grade with zero. The subsequent dashboard failure is caused by this overwrite.
12. Student leaderboard access lacks enrollment and visibility checks.
13. Quiz Game updates permit owner and subject reassignment.
14. Assessment deletion leaves AssessmentSession records behind.
15. Subject deletion ignores referencing Quiz Games, leaving orphaned games.

Additional paths requiring independent reproduction: Quiz Game incomplete reorder (initial case followed the unauthorized transfer and received 404), assessment mass assignment, generated forbidden choice handling, account reference deletion, frontend stale-session recovery, and upload error serialization.

Dependency advisories: registry reports 15 backend and 8 frontend affected package entries. These are advisory matches; application-specific exploitation has not been established. No dependencies changed at this point.

Environment: local startup configuration and MongoDB ping verified. Production URL variables are absent locally. No production deployment/inbox delivery has been verified. BugBug discovery returned an unavailable-tool error; no BugBug project was changed. Tests use a dedicated `gradesense_qa_` database; configured user database documents were not read or changed.
