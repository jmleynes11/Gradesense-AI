# Student fullscreen examination mode

Start Assessment requests native fullscreen synchronously from the click handler, before awaiting the existing start API. Once the existing attempt and monitoring are active, a student-only shell attribute hides both sidebar variants and the dashboard header, removes the sidebar padding, and expands assessment content. The assessment title, existing timer, questions, question navigation, and submit button remain available. The assessment Back control remains in the component but is hidden and disabled while active.

Fullscreen exit and same-document browser back events call the existing monitor's departure method. Cross-document navigation continues through the existing pagehide/unmount submission logic. A fullscreen exit while the start API is pending is retained until monitoring becomes active. Repeated departure events use the existing request coalescing and backend duplicate protections. Successful submission stops listeners before leaving fullscreen and restores the normal layout. Failed starts also restore presentation. Unsupported or denied fullscreen retains focus layout with a notice; denial alone does not submit.

No additional timers, backend changes, schema changes, or API endpoints were introduced. Instructions before Start, teacher/admin layouts, and Quiz Arena behavior remain unchanged.

Changed files:

- client/src/pages/student/StudentAssessments.jsx
- client/src/layouts/DashboardLayout.jsx
- client/src/index.css
- backend/tests/studentSubmissionUi.test.js

Added files:

- client/src/services/assessmentExaminationMode.js
- backend/tests/assessmentExaminationMode.test.js

Validation: full suite 440 passed, zero failed, two opt-in database integration tests skipped. Frontend build passed with a large-chunk warning. Scoped whitespace checks passed. Logs: fullscreen-full-tests.log, fullscreen-targeted.log, fullscreen-build.log. Automated tests simulate Fullscreen API events; native browser/OS fullscreen behavior was not manually exercised.
