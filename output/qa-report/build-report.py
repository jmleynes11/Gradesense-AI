from pathlib import Path
from copy import deepcopy
from zipfile import ZipFile, ZIP_DEFLATED
import json, hashlib, re, datetime, collections
from lxml import etree as E

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'output/qa-report'
EV=ROOT/'GRADESENSE_AI_TESTING_EVIDENCE'
REF=Path(r'C:\Users\jmley\Desktop\SYSTEM TESTING.docx')
FINAL=ROOT/'GRADESENSE_AI_SYSTEM_TESTING_REPORT.docx'
data=json.loads((EV/'test-results.json').read_text(encoding='utf-8'))
cases=data['results']; byid={r['id']:r for r in cases}
counts=json.loads((EV/'counts-audit.json').read_text())
env=json.loads((EV/'execution-start.json').read_text()); db=json.loads((EV/'database-environment.json').read_text())
tz=datetime.timezone(datetime.timedelta(hours=8))
start=min(datetime.datetime.fromisoformat(r['timestamp'].replace('Z','+00:00')) for r in cases).astimezone(tz)
end=max(datetime.datetime.fromisoformat(r['timestamp'].replace('Z','+00:00')) for r in cases).astimezone(tz)
passed=sum(r['status']=='PASS' for r in cases);failed=sum(r['status']=='FAIL' for r in cases);nt=sum(r['status']=='NOT TESTED' for r in cases);executed=passed+failed;rate=passed/executed*100

def flat(x):
 if isinstance(x,str):return x
 return json.dumps(x,ensure_ascii=False,separators=(', ', ': '))

actuals={
'API-004':'HTTP 201; configured Groq generation returned an unpublished draft with two MCQs. API client elapsed 1,384.65 ms. Provider log records Groq success; answer-key checks are TC-F-040 and TC-F-052.',
'TC-F-002':'HTTP 200; otpRequired=true; pending token returned without a full session token.',
'TC-F-005':'HTTP 200; QA teacher identity returned; no password in the public user response.',
'TC-F-006':'HTTP 200; empty fixture teacher dashboard returned zero students, subjects and assessments.',
'TC-F-007':'HTTP 200; empty fixture student dashboard returned zero completed/pending assessments.',
'TC-F-008':'API and direct MongoDB counts agreed: 20 users, 30 assessments, 7 subjects and 24 submissions at the check time.',
'TC-F-009':'HTTP 201; disposable subject ID and normalized subject code returned.',
'TC-F-010':'HTTP 200; disposable student appears once in the subject roster.',
'TC-F-011':'HTTP 200; description updated to QA updated description. DB-004 independently verified storage.',
'TC-F-012':'HTTP 201; requested published state was replaced by draft and isPublished=false.',
'TC-F-014':'HTTP 201; MCQ stored with four choices, Ampere key and 2 points.',
'TC-F-015':'HTTP 201; true/false question stored with True key and 3 points.',
'TC-F-016':'HTTP 201; identification stored with battery key, cell alternate and 5 points.',
'TC-F-018':'HTTP 200; draft description changed to Disposable assessment edited in QA.',
'TC-F-019':'HTTP 200; assessment became published through the explicit publish endpoint.',
'TC-F-020':'HTTP 200; server session started at 01:03:48.130 UTC with expiry 01:33:48.130 UTC on 8 November 2026.',
'TC-F-021':'HTTP 201; MCQ correct 2/2, false answer to True key 0/3, alternate cell accepted 5/5. Final score 7/10, 70%.',
'TC-F-023':'HTTP 200; student grade history includes the saved 7/10, 70% result.',
'TC-F-024':'HTTP 200; currentAverage=70 and completedAssessments=1.',
'TC-F-025':'HTTP 200; assessmentAverage=70, classAverage=70 and passingRate=0 for the fixture teacher.',
'TC-F-026':'HTTP 200; subject/publication and graded-result notifications returned for the disposable student.',
'TC-F-027':'HTTP 201; draft game stored with a 15-second question time.',
'TC-F-029':'HTTP 201; four choices stored with correct answer A, Battery.',
'TC-F-031':'HTTP 200; game became active.',
'TC-F-032':'HTTP 201; enrolled student received an attempt ID and the question payload.',
'TC-F-033':'HTTP 200; correctAnswers=1, accuracy=100, score=150 from 100 base points and 50 speed points.',
'TC-F-035':'HTTP 200; fixture student ranked 1 with score 150 and accuracy 100.',
'TC-F-036':'HTTP 200; teacher result details contain the disposable game attempt.',
'TC-F-038':'HTTP 200; 43,904-byte PDF downloaded. Extracted text contains one submitted student, 7/10 and 70%.',
'TC-F-039':'HTTP 200; 8,169-byte Excel workbook downloaded. Content verification is recorded in TC-F-053.',
'TC-F-040':'Two distinct MCQs returned, each with four unique choices and its answer key among the choices.',
'TC-F-042':'HTTP 200; response reports 1 question, 1 submission, 1 feedback and 2 notifications deleted. DB-011 verifies zero remaining assessment/question/submission records.',
'TC-F-043':'HTTP 200 Subject deleted. DB-015 independently verifies its absence.',
'TC-F-049':'HTTP 201; QA Managed teacher account created without a password in the response.',
'TC-F-050':'HTTP 200; account isActive=false and lastName=Updated; DB-013 verifies storage.',
'TC-F-052':'Generated current-unit key amperes matches Current is measured in amperes. Voltage-source key battery matches A battery provides voltage to a circuit.',
'TC-F-053':'Workbook has Assessment Summary and Student Submissions sheets. Saved numeric score=7 and percentage fraction=0.7 match the database-verified result.',
'DB-001':'Direct MongoDB read returned the created subject, exact code and fixture teacher reference.',
'DB-003':'HTTP 200; repeated enrollment returned exactly one student entry.',
'DB-004':'Direct MongoDB read returned description QA updated description.',
'DB-005':'Assessment has three existing question references and totalPoints=10.',
'DB-006':'Stored submission has score=7, percentage=70, totalPossiblePoints=10 and three answer records.',
'DB-007':'Stored game attempt is completed with score=150 and accuracy=100.',
'DB-008':'After disconnect/reconnect, the subject still stored description QA preserved. This was a database reconnection, not a database/server restart.',
'DB-011':'Direct counts for deleted assessment, its questions and its submissions are [0, 0, 0].',
'DB-013':'Direct read confirms isActive=false and lastName=Updated.',
'DB-014':'Direct user query returned zero records for the deleted disposable managed user.',
'DB-015':'Direct subject query returned zero records for the deleted disposable subject.',
'SEC-009':'HTTP 200; all three student question objects omit answerKey and suggestedAnswer.',
'SEC-011':'Before submission, start response disclosed correctAnswer=A and correctAnswerValue=Battery.',
'SEC-013':'Stored password has bcrypt prefix $2b$10$ and differs from the submitted disposable plaintext. The harness verified password matching without writing the hash or plaintext to evidence.',
'SEC-016':'After HTTP 200 logout, the same bearer token still returned HTTP 200 from /api/auth/me with QA teacher identity.',
'SEC-018':'Unauthenticated GET to the generated /uploads/reports/assessment-...pdf returned HTTP 200 and the same 43,904 report bytes.',
'SEC-019':'Browser Logout returned to the login screen and removed the local token and cached user. This does not revoke a copied bearer token (SEC-016).',
'COMP-001':'Installed Google Chrome 156.0.8078.80 rendered the desktop login at 1440 x 1000; no initial pageerror event was recorded.',
'COMP-002':'Installed Microsoft Edge 156.0.4314.58 rendered the desktop login at 1440 x 1000.',
'UI-001':'Invalid credentials is visibly displayed after an incorrect-password login.',
'UI-002':'QA teacher identity, role navigation and dashboard statistics rendered; initial privacy notice was visible and later acknowledged.',
'UI-003':'Subjects heading and loading skeleton appeared on navigation. Completed controls were separately verified in UI-008.',
'UI-004':'Assessment Management and Create Assessment Draft appeared on navigation; loading skeleton also visible. Ready state is UI-009.',
'UI-005':'Quiz Arena loading indicator appeared during navigation; completed lobby is UI-010.',
'UI-006':'At the 390 x 844 emulated viewport, document scrollWidth=390 and innerWidth=390; no horizontal page overflow.',
'UI-007':'QA student dashboard displayed 100% for a separate one-question setup submission worth 10/10. This is distinct from the primary 7/10 grading test.',
'UI-008':'Subjects finished loading and displayed Create Subject and the empty subject state.',
'UI-009':'Assessments finished loading and displayed Create Assessment Draft and its controls.',
'UI-010':'Teacher Quiz Arena lobby finished loading, with Create Quiz Game controls and an empty game state. Manual review corrected a case-sensitive harness title comparison; no application change or rerun was needed.',
}

def observed(r):
 if r['status']=='NOT TESTED':return flat(r['actual'])
 if isinstance(r['actual'],dict) and r['actual'].get('summary'):return r['actual']['summary']
 if r['id'] in actuals:return actuals[r['id']]
 a=r['actual']
 if isinstance(a,dict):
  response=a.get('response')
  if isinstance(response,dict) and response.get('message'):return f"HTTP {a.get('http')}; {response['message']}"+(f" [{response['code']}]" if response.get('code') else '')
  if r['id'].startswith('PT-'):
   if 'samplesMs' in a:return 'Samples ms '+', '.join(f'{x:.3f}' for x in a['samplesMs'])+f"; mean {a['meanMs']:.3f} ms."+(' Zero HTTP errors.' if a.get('errors')==0 else '')
   if 'loadEventMs' in a:return f"Chrome first recorded loadEventEnd={a['loadEventMs']:.3f} ms; DOMContentLoaded={a['domContentLoadedMs']:.3f} ms. One development navigation sample."
  if response is not None:return f"HTTP {a.get('http')}; "+flat(response)
 return flat(a)

def input_text(r):
 i=r['input']
 if r['status']=='NOT TESTED':return 'No execution input used; the required resource, environment or post-correction state is identified in the actual-result reason.'
 if r['id']=='SEC-019':return 'Chrome student-fixture session; visible Logout control; gradesense_token and gradesense_user localStorage entries.'
 if r['id']=='SEC-003':return 'GET /api/auth/me with Authorization: Bearer invalid.jwt.token; no valid session token.'
 if r['id']=='TC-F-008':return 'Admin fixture bearer token; GET /api/admin/dashboard; direct countDocuments on User, Assessment, Subject and Submission.'
 if r['id']=='SEC-011':return 'The enrolled student start response from POST /api/quiz-games/6aefca765cd3d2fd2995f21b/start; same request as TC-F-032.'
 if r['id']=='IV-004':return flat(i)+' Password and confirmation were matching five-character strings, below the eight-character minimum.'
 if r['id']=='IV-005':return flat(i)+' Password and confirmation differed; both values are withheld.'
 if r['id'].startswith('UI-') or r['id'].startswith('COMP-'):return 'Installed desktop browser and disposable role fixture; viewport '+('390 x 844' if r['id']=='UI-006' else '1440 x 1000')+'.'
 if r['id'].startswith('DB-') and not i:return 'Disposable record IDs from the preceding creation/update; direct scoped Mongoose query.'
 if r['id']=='SEC-013':return 'Disposable teacher user; plaintext held only in process memory; select +password used for storage verification.'
 if r['id']=='TC-F-052':return 'Two generated question objects in TC-F-040 and the electricity lesson supplied in API-004.'
 if r['id']=='TC-F-053':return 'Downloaded fixture-assessment-report.xlsx; Student Submissions row 2 and workbook sheet names.'
 if not i:return 'See objective and the linked executed request/evidence; no additional input.' if r['status']!='NOT TESTED' else 'No execution input used.'
 return flat(i)

def steps_text(r):
 if r['status']=='NOT TESTED':return 'No execution steps completed; the specific blocking scope or resource is recorded below.'
 i=r['input']
 if r['id']=='SEC-016':return '1. POST /api/auth/logout with the full teacher fixture token. 2. Retain and reuse that same token in GET /api/auth/me. 3. Verify whether the server rejects the logged-out token.'
 if r['id']=='SEC-019':return '1. Open the fixture student dashboard. 2. Click Logout. 3. Verify the login form appears and local token/user entries are absent.'
 if r['id'] in ['API-007','SEC-020','SEC-021']:return '1. Connect socket.io-client to the local backend with the named fixture token. 2. Observe announcement delivery, explicit student reconnect, or teacher denial as specified. 3. Record actual events/connection results and close the socket.'
 if r['id']=='SEC-003':return '1. GET /api/auth/me with the literal invalid.jwt.token bearer value. 2. Verify HTTP 401 and Invalid token in the actual response.'
 if r['id']=='TC-F-008':return '1. GET /api/admin/dashboard using the admin fixture. 2. Execute countDocuments for users, assessments, subjects and submissions. 3. Compare each API statistic with the corresponding database count.'
 if r['id']=='SEC-011':return '1. Publish the disposable one-question game. 2. Start it as the enrolled student. 3. Inspect returned question fields before any answer submission.'
 if r['id'] in ['PT-001','PT-002','PT-003']:return f"1. Send five sequential GET requests to {i['path']} at concurrency 1. 2. Measure each response with Node performance.now through body consumption. 3. Record sample times and HTTP-error count."
 if r['id']=='PT-004':return '1. Run five sequential Subject.findById(...).select(_id description).lean() reads for the fixture subject. 2. Measure each round trip with Node performance.now. 3. Record the sample times.'
 if r['id']=='PT-007':return '1. Launch installed Chrome headless at 1440 x 1000. 2. Navigate to the Vite development frontend. 3. Read PerformanceNavigationTiming DOMContentLoaded and load-event timestamps; retain the first measured sample.'
 if i.get('method'):return ('1. Use no bearer token. ' if i.get('role')=='none' else f"1. Authenticate with the {i.get('role','specified')} fixture. ")+f"2. Send {i['method']} {i['path']} with the recorded input. 3. Inspect the status/body; query storage where stated in the actual result."
 if r['id'].startswith('DB-') or r['id']=='SEC-013':return '1. Select only the disposable fixture record(s). 2. Execute the scoped database query/comparison. 3. Compare persisted fields or absence with the expected result.'
 if r['id'].startswith('UI-') or r['id'].startswith('COMP-'):return '1. Open the local frontend in the recorded browser. 2. Perform the named navigation/form action using the role fixture; acknowledge the privacy notice if shown. 3. Inspect the DOM and capture the screenshot.'
 return '1. Load the recorded execution output. 2. Compare the named fields or lesson facts. 3. Record the observed outcome and evidence.'

defect_data=[
dict(id='BUG-001',module='Signup email verification',severity='High',priority='High',cases='TC-F-004',description='Public signup is blocked by the current email-link configuration.',steps='POST /api/auth/register with valid disposable teacher details and agreementAccepted=true.',expected='Create an unverified account and return verificationRequired=true.',actual='HTTP 503 EMAIL_CONFIG_INVALID. Backend log identifies FRONTEND_URL; the existing .env does not define it.',action='Configure the actual frontend URL in the existing backend environment, then execute a real controlled-mailbox signup and verification flow.',evidence='api-transcript.json; configuration-presence.json; backend-startup-network-retry.log'),
dict(id='BUG-002',module='Quiz Arena edit and close',severity='High',priority='High',cases='TC-F-030; TC-F-037',description='Game edit and close return HTTP 500 while populating a retired class relationship.',steps='Create a disposable subject/game. PUT /api/quiz-games/:id with a new description. Publish the game, then PATCH /api/quiz-games/:id/close.',expected='Return HTTP 200 with the updated game or completed status.',actual='Both calls returned Cannot populate path `class` because it is not in your schema. The QuizGame schema uses subjectRef.',action='Replace obsolete class population with the implemented subject relationship; verify returned state and persisted state for edit/close/archive operations.',evidence='api-transcript.json; backend/controllers/quizGameController.js; backend/models/QuizGame.js'),
dict(id='BUG-003',module='Quiz Arena answer confidentiality',severity='High',priority='High',cases='SEC-011',description='The attempt-start payload reveals the correct answer before a student submits.',steps='Publish a one-question game and POST /api/quiz-games/:id/start as the enrolled disposable student.',expected='Deliver question and choices without correct-answer fields before submission.',actual='HTTP 201 payload included correctAnswer=A and correctAnswerValue=Battery.',action='Withhold keys from the start payload and calculate correctness on the server. Verify the student client still completes the game.',evidence='api-transcript.json; test-results.json'),
dict(id='BUG-004',module='Upload validation',severity='Medium',priority='Medium',cases='IV-017',description='An unsupported file extension is reported as an internal server failure.',steps='POST multipart /api/ai/generate-quiz as a fixture teacher with harmless text named lesson.exe.',expected='A 4xx validation response explaining the unsupported type.',actual='HTTP 500 with message Unsupported upload type. The file was rejected; no code was executed.',action='Assign an explicit client-error status to unsupported-file validation and verify the frontend error presentation.',evidence='api-transcript.json; backend/middleware/uploadMiddleware.js'),
dict(id='BUG-005',module='Session invalidation',severity='High',priority='High',cases='SEC-015; SEC-016; SEC-019',description='Logout clears browser state but leaves a copied full bearer token valid.',steps='POST /api/auth/logout with the disposable full token, then GET /api/auth/me using that same token.',expected='The logged-out server session cannot be reused.',actual='Logout returned HTTP 200; the subsequent session request returned HTTP 200 and the fixture identity. Browser Logout separately cleared local storage.',action='Define and implement server-side session invalidation or token revocation; then repeat the copied-token check. Assess the existing seven-day JWT lifetime.',evidence='api-transcript.json; SEC-019_UI_Logout.png; backend/routes/authRoutes.js; client/src/context/AuthContext.jsx'),
dict(id='BUG-006',module='Report download authorization',severity='High',priority='High',cases='SEC-018',description='Generated assessment reports are served by the unauthenticated static uploads route.',steps='Generate the disposable assessment PDF through the authorized reports endpoint. GET its known /uploads/reports/assessment-...pdf URL without a bearer token.',expected='Require authorization before returning a report containing student identifiers and grades.',actual='HTTP 200; 43,904 bytes returned without authentication, matching the generated disposable PDF. No existing student report was accessed.',action='Serve private exports through an authenticated owner-scoped handler, remove public static report access, and review existing exported-file exposure.',evidence='api-transcript.json; fixture-assessment-report.pdf; backend/server.js'),
dict(id='BUG-007',module='Automated OTP rate-limit test',severity='Medium',priority='Medium',cases='AUTO-BASELINE',description='One existing baseline automated test failed a Retry-After assertion.',steps='Execute the unchanged backend Node test suite with localhost networking enabled.',expected='The test HTTP per-user limits are shared between pending logins; send and verify counters are independent completes all assertions.',actual='The response was 429, but assert.ok(Number(Retry-After) > 60) failed at tests/otp.test.js:357. The limiter uses wall-clock fixed windows; a boundary-sensitive assertion is a possible explanation, not a verified root cause.',action='Inspect the failed test and fixed-window semantics using a controlled clock. Product behavior is not established by this isolated assertion failure; do not close without evidence.',evidence='automated-tests-network-retry.log; backend/tests/otp.test.js:349; backend/middleware/otpLimiter.js'),
]
defect_data.append(dict(id='BUG-008',module='Coding submission grading state',severity='High',priority='High',cases='TC-F-059; TC-F-060',description='An unreviewed coding submission is finalized as a failing zero while its feedback says it is saved for teacher review.',steps='Publish a five-point coding question, start as the enrolled student and submit Python print("Hello"). Query the stored record before any teacher override.',expected='Store the code for teacher review without including an unreviewed zero in finalized grades.',actual='HTTP 201; MongoDB stored status=graded, score=0 and answer aiStatus=not_applicable. Feedback was Coding submission saved for teacher review. A later ordinary teacher override stored 5/5; it did not change the application behavior.',action='Represent unreviewed coding answers as pending, exclude them from finalized totals/analytics until reviewed, then execute the original submit case after a real correction.',evidence='api-transcript.json; test-results.json; coverage-console.log; backend/services/submissionService.js'))
(EV/'defects.json').write_text(json.dumps(defect_data,indent=2),encoding='utf-8')

summary=f'{len(cases)} planned cases: {executed} executed, {passed} PASS, {failed} FAIL and {nt} NOT TESTED. Executed-case pass rate: {rate:.2f}%.'
precondition='P1: Local frontend and API running with the unchanged configured Atlas database. P2: Disposable users/records only. Protected-module tests used full JWT fixtures issued by the existing signSession helper; they do not demonstrate completed OTP login. P3: Prerequisite records were created in the same fixture run; unrelated database records were not selected for mutations.'

md=['# GradeSense AI Test Execution Results','',summary,'','Testing date: '+start.strftime('%d %B %Y')+'; case timestamps '+start.strftime('%H:%M:%S')+' to '+end.strftime('%H:%M:%S')+' Asia/Manila. Individual UTC timestamps remain in test-results.json.','','## Environment','',f"- Host: Windows kernel {env['release']}; CPU {env['cpu']}; {env['logicalCpus']} logical processors; {env['memoryBytes']/1024**3:.2f} GiB physical RAM reported by Node os.totalmem().",
'- Runtime: Node v24.22.1; Express 5.2.1; Mongoose 9.7.1; MongoDB Atlas engine 8.0.37; React 19.2.7; Vite 8.0.16; Tailwind CSS 3.4.19.',
'- Browsers: installed Chrome 156.0.8078.80 and Edge 156.0.4314.58, headless desktop sessions at 1440 x 1000. Chrome mobile viewport emulation: 390 x 844.',
'- Frontend http://127.0.0.1:5173; existing default API http://localhost:5000/api; direct QA calls http://127.0.0.1:5000.',
'- Disk capacity, physical display, adapter/link speed and marketed OS edition were not measured. CIM access was denied.',
'- Initial sandbox database/localhost failures were followed by host-network execution of the same configuration. Frontend build succeeded in the recorded 24.28 s. Source changes present before testing were retained.',
'','## Architecture and implemented modules','',
'React pages in client/src/pages use the shared API service and role-dependent DashboardLayout. Express server.js mounts authentication, subjects, assessments, questions, submissions, student, AI, admin, reports, notifications and quiz-games routes. JWT protection loads active users from MongoDB; role middleware gates protected APIs. Public signup uses email-link verification; all roles use pending OTP login via Resend. Full JWTs persist in browser localStorage.',
'','Subjects are the canonical academic relationship. Assessment references teacher, subject and questions; Submission references assessment/student and stores answer-level points. AssessmentSession records server timing. QuizGame references subject/questions; QuizGameAttempt enforces a unique game/student index. Notification, Feedback, Report and AuditLog hold supporting records. Otp, PendingAuth and OtpRateLimit support authentication. Legacy Class/Student models and unmounted classRoutes do not establish an active Classes module.',
'','Quiz generation uses configured Groq openai/gpt-oss-20b with eligible OpenAI fallback; Groq success was observed for quiz generation and live essay grading. Profile/password/photo changes, announcements, notification read state, socket delivery/reconnect, coding submission and teacher grading were executed. Independent human scoring comparison remains pending. Backup/restore handlers are mock responses, not a functioning recovery mechanism.',
'','## Scope and methodology','',precondition,
'','The ledger counts unique planned QA cases once. Supporting fixture-setup requests, repeated normal performance samples and harness recovery attempts are retained in logs but are not additional independent cases. UI-010 initially logged FAIL because a case-sensitive title comparison expected Quiz Arena while the captured DOM displayed QUIZ ARENA; manual review of the same screenshot/DOM establishes PASS. No application correction or post-fix retest occurred.',
'','The existing automated suite is separate: first restricted run 351 PASS, 6 FAIL, 1 skipped out of 358; host-network run 357 PASS, 1 FAIL, 0 skipped out of 358. The six restricted failures were localhost EACCES transport failures. The remaining host-network failure is the OTP Retry-After assertion, BUG-007. Many suite cases mock MongoDB/AI; their passes are not counted as live system/database/AI passes.',
'','## Results by category','','| Category | Planned | Executed | PASS | FAIL | NOT TESTED | Pass rate |','|---|---:|---:|---:|---:|---:|---:|']
for cat,c in counts.items():md.append(f"| {cat} | {c['executed']+c['notTested']} | {c['executed']} | {c['pass']} | {c['fail']} | {c['notTested']} | {c['passRate'] if c['passRate'] is not None else 'N/A'}{'%' if c['passRate'] is not None else ''} |")
md.extend([f'| TOTAL | {len(cases)} | {executed} | {passed} | {failed} | {nt} | {rate:.2f}% |','','## Detailed case records',''])
for r in cases:
 md.extend([f"### {r['id']} {r['objective']}",'',f"- Module/category: {r['module']} / {r['category']}",f"- Status: **{r['status']}**; timestamp: {r['timestamp']}",'- Preconditions: '+precondition,'- Actual input: '+input_text(r),'- Steps: '+steps_text(r),'- Expected: '+r['expected'],'- Actual: '+observed(r),'- Evidence: `GRADESENSE_AI_TESTING_EVIDENCE/'+r['evidence'].replace('; ','`; `GRADESENSE_AI_TESTING_EVIDENCE/')+'`',''])
md.extend(['## Defects and remaining issues',''])
for b in defect_data:md.extend([f"### {b['id']} {b['module']}",'',f"Severity: {b['severity']}. Priority: {b['priority']}. Status: OPEN. Cases: {b['cases']}.",'',b['description'],'','Reproduce: '+b['steps'],'','Expected: '+b['expected'],'','Actual: '+b['actual'],'','Required correction: '+b['action'],'','Evidence: '+b['evidence'],''])
md.extend(['## Correction and retesting','', 'No application source or configuration correction was implemented. All eight defect records remain OPEN. There is no correction date, verified fix, post-correction retest or regression result. Host-network retries and harness locator corrections are testing-environment recovery, not product fixes.','', 'Cleanup removed the disposable fixtures and server-side generated reports; evidence copies remain. final-cleanup-verification.json records zero remaining users for the recorded run prefixes and zero linked records for the explicitly audited first/last fixture IDs. The configured backend starts its existing grading/reminder workers; no claim is made that startup was a read-only operation.','', 'ISO/IEC 25010 edition is not identified in the inspected project methodology. The supplied form characteristics are used for a qualitative technical discussion only; no numerical quality rating or certification is claimed. Human expert evaluation and approval remain pending.'])
(ROOT/'GRADESENSE_AI_TEST_EXECUTION_RESULTS.md').write_text('\n'.join(md)+'\n',encoding='utf-8')

smd=['# GradeSense AI Testing Summary','',summary,'',f'Baseline automated suite: 357 PASS / 1 FAIL / 0 skipped, 358 total, {357/358*100:.2f}% pass rate; reported separately from live cases.','', 'Verified live: teacher/student/admin dashboard APIs, disposable admin account CRUD, subjects and enrollment, draft/edit/publish assessments, MCQ/true-false/identification grading, one-attempt prevention, grade history and analytics, Quiz Arena participation/scoring/results, PDF/Excel downloads, actual Groq generation, database persistence/integrity/deletion, selected input/security checks, Chrome/Edge login and Chrome role navigation/responsiveness.','', '## Open defects','']
for b in defect_data:smd.append(f"- {b['id']} ({b['severity']}): {b['description']} {b['actual']}")
smd.extend(['','## Performance and security','', 'Five sequential samples per endpoint: API health mean 2.894 ms; teacher dashboard mean 264.474 ms; student dashboard mean 186.924 ms. Direct subject lookup mean 35.737 ms, five samples. These are local HTTP/client-to-Atlas timings, not capacity guarantees. First recorded Chrome development navigation load event: 1,247 ms (one sample). Live AI request: 1,478.6 ms as recorded in API-004; provider-only log time is a separate measurement. No response-time SLA was supplied.','', 'Role/ownership denial, incomplete OTP-state denial, invalid-token handling and actual bcrypt storage were observed. Report static access, pre-submit game keys and reusable logged-out tokens remain material security weaknesses. No application fixes or post-fix retests were performed.','', '## Remaining coverage','',f'{nt} cases remain NOT TESTED with individual reasons in the execution record: completed mailbox/OTP flows, independent human scoring comparison, real provider fault/rate-limit behavior, concurrent load/endurance, recovery, unavailable browsers/physical devices and post-correction regression. File extraction checks reached the expected count-validation stage for PDF/DOCX/TXT and a minimal PPTX slide archive; this does not establish full format interoperability.','', '## Deployment assessment','', 'Not ready for deployment approval. Correct the observed confidentiality/session, coding grading-state and Quiz Arena failures, repair signup configuration, resolve the automated assertion failure, then execute the affected cases after actual corrections and complete the missing workflow checks. No human IT expert evaluations or signatures were supplied.'])
smd.extend(['', 'Additional live coverage: profile/password/photo changes, announcements, notification read state, authenticated socket delivery/reconnect, game cascade deletion, an actual Groq essay grade of 10/10 with feedback, coding submission, teacher override to 5/5 and persisted overall feedback. No independent human grading benchmark is claimed.'])
# Use the measured API value exactly, rather than a typed approximation.
ai_elapsed=byid['API-004']['actual']['elapsedMs']
smd=[x.replace('1,478.6 ms',f'{ai_elapsed:,.2f} ms') for x in smd]
(ROOT/'GRADESENSE_AI_TESTING_SUMMARY.md').write_text('\n'.join(smd)+'\n',encoding='utf-8')

W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'; NS={'w':W}; qn=lambda k:'{'+W+'}'+k
with ZipFile(REF) as z:
 parts={i.filename:z.read(i.filename) for i in z.infolist()}; infos=z.infolist()
tree=E.fromstring(parts['word/document.xml']);body=tree.find('w:body',NS);ps=body.findall('w:p',NS);ts=body.findall('w:tbl',NS)

def setp(p,text,size=None,bold=None):
 old=p.find('w:r',NS);props=deepcopy(old.find('w:rPr',NS)) if old is not None and old.find('w:rPr',NS)is not None else E.Element(qn('rPr'))
 for x in list(p):
  if x.tag!=qn('pPr'):p.remove(x)
 r=E.SubElement(p,qn('r'));r.append(props)
 for n in ['u','bdr','shd']:
  for el in props.findall('w:'+n,NS):props.remove(el)
 if size:
  for n in ['sz','szCs']:
   el=props.find('w:'+n,NS)
   if el is None:el=E.SubElement(props,qn(n))
   el.set(qn('val'),str(int(size*2)))
 if bold is not None:
  b=props.find('w:b',NS)
  if b is None:b=E.SubElement(props,qn('b'))
  b.set(qn('val'),'1' if bold else '0')
 t=E.SubElement(r,qn('t'));t.set('{http://www.w3.org/XML/1998/namespace}space','preserve');t.text=text
 return p
def ppr(p):
 x=p.find('w:pPr',NS)
 if x is None:x=E.Element(qn('pPr'));p.insert(0,x)
 return x
def para_after(anchor,text,style=None,size=11,bold=False):
 p=deepcopy(ps[15]);setp(p,text,size,bold);pp=ppr(p)
 for n in ['numPr','pBdr','pageBreakBefore','keepNext']:
  for x in pp.findall('w:'+n,NS):pp.remove(x)
 sp=pp.find('w:spacing',NS)
 if sp is None:sp=E.SubElement(pp,qn('spacing'))
 sp.set(qn('before'),'0');sp.set(qn('after'),'90');sp.set(qn('line'),'240');sp.set(qn('lineRule'),'auto')
 if style:
  st=pp.find('w:pStyle',NS)
  if st is None:st=E.SubElement(pp,qn('pStyle'))
  st.set(qn('val'),style)
 anchor.addnext(p);return p
def table(index,rows,widths=None):
 tbl=ts[index];oldrows=tbl.findall('w:tr',NS);head=deepcopy(oldrows[0]);sample=deepcopy(oldrows[min(1,len(oldrows)-1)])
 for tr in oldrows:tbl.remove(tr)
 for i,values in enumerate(rows):
  tr=deepcopy(head if i==0 else sample)
  trpr=tr.find('w:trPr',NS)
  if trpr is None:trpr=E.Element(qn('trPr'));tr.insert(0,trpr)
  for n in ['trHeight','cantSplit','tblHeader']:
   for x in trpr.findall('w:'+n,NS):trpr.remove(x)
  E.SubElement(trpr,qn('cantSplit'))
  if i==0:E.SubElement(trpr,qn('tblHeader'))
  cells=tr.findall('w:tc',NS)
  while len(cells)<len(values):tr.append(deepcopy(cells[-1]));cells=tr.findall('w:tc',NS)
  while len(cells)>len(values):tr.remove(cells[-1]);cells=tr.findall('w:tc',NS)
  for j,(c,value) in enumerate(zip(cells,values)):
   cp=c.find('w:tcPr',NS)
   if cp is None:cp=E.Element(qn('tcPr'));c.insert(0,cp)
   va=cp.find('w:vAlign',NS)
   if va is None:va=E.SubElement(cp,qn('vAlign'))
   va.set(qn('val'),'center')
   if widths:
    tw=cp.find('w:tcW',NS)
    if tw is None:tw=E.SubElement(cp,qn('tcW'))
    tw.set(qn('w'),str(int(widths[j]*1440)));tw.set(qn('type'),'dxa')
   pp=c.find('w:p',NS)
   if pp is None:pp=E.SubElement(c,qn('p'))
   for child in list(c):
    if child.tag not in [qn('tcPr')] and child is not pp:c.remove(child)
   setp(pp,str(value),10,i==0)
   prop=ppr(pp)
   for n in ['pBdr','numPr','keepNext']:
    for x in prop.findall('w:'+n,NS):prop.remove(x)
   sp=prop.find('w:spacing',NS)
   if sp is None:sp=E.SubElement(prop,qn('spacing'))
   sp.set(qn('before'),'60');sp.set(qn('after'),'60');sp.set(qn('line'),'240');sp.set(qn('lineRule'),'auto')
  tbl.append(tr)
 if widths:
  grid=tbl.find('w:tblGrid',NS)
  if grid is not None:
   for child in list(grid):grid.remove(child)
   for width in widths:E.SubElement(grid,qn('gridCol')).set(qn('w'),str(int(width*1440)))
  pr=tbl.find('w:tblPr',NS);tw=pr.find('w:tblW',NS)
  if tw is not None:tw.set(qn('w'),str(int(sum(widths)*1440)));tw.set(qn('type'),'dxa')

replacements={
0:'GRADESENSE AI SYSTEM TESTING REPORT',1:'Actual technical evaluation',2:'Group name: Not supplied',3:'Technical evaluators: Pending actual evaluator input; no IT expert participation or signatures were supplied.',4:'Report completion notes',5:'1. This report records an automated technical QA execution. The form requirement for 10 IT experts remains pending; no expert evaluation is represented as completed.',6:'2. Implemented modules were identified from the current source, routes and running application. Dormant legacy routes were not counted as active features.',7:'3. Failed requests, database checks, browser captures and performance samples are retained in the evidence folder.',8:'4. Detailed case records appear in Appendix A and the companion execution record.',9:'5. No application correction was implemented. All defect records remain open; deployment approval and human evaluation remain pending.',
15:summary+' The tested core workflows operated, but signup configuration, Quiz Arena responses and security controls require correction before deployment approval.',
17:'The execution objectives and outcomes are:',18:'Verify live behavior of implemented modules using disposable records.',19:'Record unsuccessful tests and the exact observed messages.',20:'Measure local endpoint and database timings under stated conditions.',21:'Exercise available Chrome/Edge environments and one mobile viewport emulation.',22:'Check role, ownership, token, answer-key and exported-file access controls.',23:'Verify persisted records directly in MongoDB and confirm disposable-record deletion.',24:'Discuss the supplied software-quality characteristics using technical evidence.',25:'Document correction and retest status without implying a fix occurred.',26:'Determine deployment readiness and identify the missing evidence for approval.',
30:'System name: GradeSense AI',31:'GRADESENSE AI An Intelligent Automated Grading and Feedback System for Modern Education',32:'The current application is a MERN education system with role-specific interfaces, subject enrollment, assessment authoring, AI quiz generation, grading, Quiz Arena, feedback, analytics and exports. Browser pages call an Express API backed by the existing MongoDB Atlas database.',
38:'The executed scope covers the following implemented areas; individual unexecuted cases remain identified in their own records:',39:'Credential validation and pending OTP state; completed mailbox authentication is pending.',40:'API logout and browser-local logout, including copied-token reuse.',41:'Disposable administrator-managed account creation, edit/deactivation and deletion.',42:'Subjects, enrollment, draft/edit/publish assessments, objective submission and Quiz Arena.',43:'Scoped MongoDB insert/read/update/delete and reconnect persistence.',44:'Form/API validation, duplicates, invalid pagination and supported/unsupported file handling.',45:'Observed API error codes, failed responses and selected loading states.',46:'Role-specific browser navigation and usable module controls.',47:'One real Groq quiz-generation request; PDF/DOCX/TXT and minimal PPTX extraction checks.',48:'Authentication, role and ownership denial; password storage and exported-report access.',49:'Sequential local HTTP timings, one browser navigation and direct database-read timings.',50:'Installed headless Chrome/Edge desktop sessions; Chrome 390 x 844 emulation.',51:'Application result values compared with directly stored fixture data.',52:'PDF and Excel exports containing the verified assessment score.',54:'Excluded or incomplete coverage is explicit:',55:'No uncontrolled load tests, destructive production-data operations, external-service fault injection or human acceptance survey. No physical phone/tablet or Safari environment was available.',56:'Mailbox/OTP completion, independent human comparison of AI grades, provider fault injection, capacity/endurance, recovery, unavailable browsers/devices and post-correction regression remain NOT TESTED for their stated reasons.',
58:'The execution combined source inspection, existing automated tests, real HTTP requests, browser interaction and direct MongoDB verification.',59:'Inspect configuration and architecture -> start the unchanged services -> create disposable fixtures -> execute and capture -> compare persisted values -> document defects -> clean fixtures -> complete the report. No product correction/retest stage occurred.',61:precondition+' Baseline automated-suite results are reported separately from live cases. The project methodology does not identify a verified ISO/IEC 25010 edition.',
67:'Disposable QA accounts use example.invalid addresses and generated in-memory passwords. No password, API secret or bearer token is printed in the report. Protected-module JWT fixtures allow role testing without representing mailbox/OTP completion. Distinct fixture runs also supplied one-question 10/10 UI setup records.',
78:'The following integrity observations apply only to the disposable records exercised:',79:'MongoDB _id references: existing assessment/question links and cascade deletion checked in DB-005/DB-011.',80:'MongoDB references are application-managed; no relational SQL foreign-key constraint is claimed.',81:'Subject deletion was blocked while an assessment existed (DB-009).',82:'Required-field rejection observed in IV-001 to IV-010; database schema inspection supports the field inventory.',83:'Numeric objective scores and totals were read directly from MongoDB (DB-006/DB-007).',84:'Duplicate subject, question and roster-membership checks were exercised (DB-002/DB-003/IV-012).',85:'Cross-request transaction atomicity, rollback and concurrent-write isolation were not tested against the configured database.',86:'No functional backup/recovery mechanism exists in the inspected handlers; DB-012 remains NOT TESTED.',
89:'The API tests used the running Express backend. The configured Groq request succeeded; email signup failed before sending due to FRONTEND_URL configuration.',91:'Successful live requests: API health, dashboard/module calls, reports and Groq generation.',92:'Invalid requests: required fields, count/pagination validation and malformed tokens; unsupported uploads incorrectly returned HTTP 500.',93:'Authentication: missing, invalid and OTP-pending tokens rejected on protected APIs.',94:'Actual external provider timeout handling: NOT TESTED (API-005).',95:'Error handling: observed signup 503 and Quiz Arena/upload 500 responses retained verbatim.',96:'Response validation: objective score, generated choices/keys and export values checked.',97:'Live provider rate limits: NOT TESTED. Existing OTP suite had one unresolved Retry-After assertion failure.',98:'External-service failure injection: NOT TESTED; no uncontrolled provider traffic was used.',
102:'API health mean 2.894 ms; teacher dashboard mean 264.474 ms; student dashboard mean 186.924 ms (five sequential samples each).',103:'Minima for these endpoint samples: 2.219 ms, 231.843 ms and 176.370 ms, respectively.',104:'Maxima: 3.460 ms, 366.122 ms and 198.984 ms, respectively. Database _id read mean: 35.737 ms (five samples).',105:'Concurrent request level: 1. Distinct concurrent-user capacity was not tested.',106:'Normal endpoint samples: 0 failed HTTP responses / 15 samples. This excludes intentional validation/security errors and is not a production error-rate estimate.',107:f'First recorded browser load event: 1,247 ms, one sample. AI endpoint elapsed: {ai_elapsed:,.2f} ms, one sample; successful generation. Uptime and capacity are NOT TESTED. No response-time SLA was supplied.',
118:'The following is a qualitative technical review against the characteristics requested by the supplied form.',119:'The inspected project methodology does not identify a verified ISO/IEC 25010 edition. No edition-specific compliance, quality score or certification is asserted.',
127:'No post-correction regression was conducted because no application source or configuration correction was made. The unchanged existing automated suite was executed as a baseline and is reported separately.',
131:f'Pass rate = PASS / (PASS + FAIL) x 100 = {passed} / {executed} x 100 = {rate:.2f}%. The {nt} NOT TESTED cases are excluded. The separate baseline suite passed 357/358 (99.72%).',
135:'Ready for deployment: No.',136:'Passed with minor issues: No; confidentiality and workflow failures remain.',137:'Further improvement: Required.',138:'Overall result: Major corrections and further testing required before deployment approval.',140:'Core tested objective/essay grading, subject, enrollment, reporting, profile, announcement and AI generation paths returned verifiable results. The live grading test produced 7/10 and 70%; separate dashboard setup records produced 10/10 and 100%.',141:summary,
142:'Seven product/configuration defects and one separate automated-suite issue remain open. The eight live FAIL cases include two calls affected by the same Quiz Arena population defect.',143:'The confidentiality of exported reports and unreleased game answers, server-side logout invalidation, coding grading state, signup configuration and Quiz Arena responses require correction. Missing mailbox, human-scoring and capacity evidence prevents deployment approval.',
144:'Technical disposition: Requires further testing after actual corrections. No deployment or human expert approval is recorded.',145:'Human IT expert evaluation and authorized sign-off: Pending. The report is an execution record, not approval to release.',
148:'Required work arising from the observed evidence is:',149:'1. Protect exported reports with owner-scoped authorization and withhold game answer keys until the intended release point.',150:'2. Implement server-side logout invalidation and verify copied-token rejection.',151:'3. Correct retired class population in Quiz Arena edit/status handlers; verify both API responses and stored state.',152:'4. Set the actual frontend URL for signup email links and execute controlled-mailbox signup/OTP flows.',153:'5. Return a client error for unsupported uploads; investigate the OTP Retry-After assertion with a controlled clock.',154:'6. Keep unreviewed coding answers pending before teacher grading. After actual corrections, repeat failed cases and complete mailbox, human comparison, browser/device and capacity coverage.',
156:'Approval is pending actual authorized evaluator input. Names, signatures and approval dates in the approval table are intentionally blank. No participation by 10 IT experts is asserted.',
159:'Complete case records follow below. The supporting Markdown execution record and test-results.json retain the same IDs, outcomes and evidence references. P1/P2/P3 preconditions in Section 5 apply unless a case explicitly states otherwise.',
161:'Actual browser captures are in GRADESENSE_AI_TESTING_EVIDENCE. Selected captures are listed below; HTTP failures are preserved as raw API responses rather than manufactured screenshots.',162:'Login/validation: UI-001_Login_Desktop.png and UI-002_Login_Invalid_Credentials.png.',163:'Teacher/navigation: UI-003_Teacher_Dashboard_Ready.png, UI-009_Subjects_Ready.png and UI-010_Assessments_Ready.png.',164:'Quiz Arena: UI-011_Quiz_Arena_Ready.png. The earlier UI-006 capture shows the actual loading state.',165:'Student/mobile: UI-008_Student_Dashboard.png and UI-007_Mobile_Emulation.png.',166:'Logout/Edge: SEC-019_UI_Logout.png and COMP-002_Edge_Login.png. There are no corrective-action or post-fix screenshots because no fix occurred.',
168:'The following captured files provide the execution trail:',169:'backend-startup.log records the initial sandbox database failure; backend-startup-network-retry.log records successful Atlas connection and runtime service events.',170:'api-transcript.json contains actual method/path/status/body and client elapsed time, with credentials/tokens redacted.',171:'automated-tests.log and automated-tests-network-retry.log retain both baseline attempts; harness errors/recovery logs remain available.',172:'database-environment.json, test-results.json, export-content-verification.json and final-cleanup-verification.json contain the scoped verification results.',173:'Performance samples are recorded in test-results.json; browser-environment.json contains a later browser-navigation sample. Server-only provider log time is not the client-to-endpoint time.',
175:'execution-start.json, database-environment.json, configuration-presence.json, browser-environment.json and source-inventory.json record measured host/runtime, database, redacted configuration and source details. Fixture-file-manifest.json records upload sizes/hashes and the deliberately limited PPTX scope.',177:'Detailed open defect records follow. No correction date, verified fix or post-correction retest exists for these records.',
}
for i,text in replacements.items():setp(ps[i],text)
for i in range(149,154):setp(ps[i],re.sub(r'^\d+\.\s*','',replacements[i]))
titlepr=ppr(ps[0]);st=titlepr.find('w:pStyle',NS);st.set(qn('val'),'Title');setp(ps[0],replacements[0],21,True)

table(0,[['Item','Details'],['Project/System Name','GradeSense AI'],['Project Title','GRADESENSE AI An Intelligent Automated Grading and Feedback System for Modern Education'],['Version','Backend/client package 1.0.0; current working tree at b406a6bc9a32440e0d4a8c688a26a8aa80d574b1 with pre-existing changes'],['Testing Date',start.strftime('%d %B %Y')+'; '+start.strftime('%H:%M:%S')+' to '+end.strftime('%H:%M:%S')+' Asia/Manila (case ledger)'],['Testing Environment','Local frontend/API; existing configured MongoDB Atlas database; disposable QA records'],['Tested By','Automated technical QA execution by Codex; human expert evaluation pending'],['Developer/Development Team','Not supplied'],['Test Report Version','1.0'],['Status','Execution report complete; human approval pending']],[2.1,7.4])
table(1,[['User Type','Description','Access Level'],['Administrator','Account management, statistics and audit/monitoring APIs.','Admin role'],['Teacher','Own subjects, enrollment, assessments, questions, grading review, games, analytics and reports.','Teacher role and ownership checks'],['Student','Enrolled subjects, published assessments, submissions, personal grades, games and notifications.','Student role and enrollment/record ownership']],[1.2,5.7,2.6])
modules=[['No.','Module/Feature','Description'],['1','Authentication and profiles','Signup email link, pending OTP login, JWT session, profile/password/photo controls.'],['2','Dashboards','Teacher, student and administrator data summaries.'],['3','Admin users and audit','Account CRUD, activation status, audit/monitoring. Backup/restore are mocks.'],['4','Subjects and enrollment','Teacher-owned subjects and student membership; legacy Class routes are unmounted.'],['5','Assessments and questions','Draft/edit/publish, question bank, version snapshots, timed start and publication controls.'],['6','AI quiz generator','Lesson text and PDF/DOCX/PPTX/TXT extraction, Groq generation and eligible OpenAI fallback.'],['7','Submission grading and feedback','MCQ, true/false, identification, essay/coding fields and teacher overrides. Live run covered objective types, essay grading and teacher coding review.'],['8','Quiz Arena','Game questions, publishing, student attempt, points, streak settings, results and leaderboard.'],['9','Analytics and reports','Student history, teacher analytics, assessment PDF/Excel export.'],['10','Notifications and announcements','Student notification records/socket delivery, reminders and teacher announcements.'],['11','MongoDB persistence','Users, academic records, sessions, grades, reports, audit and OTP collections.']]
table(2,modules,[.45,2.1,6.95])
types=[['Testing Type','Purpose','Performed?']]
for name,purpose,performed in [('Unit Testing','Existing Node suite; many dependencies mocked','Yes; separate baseline'),('Integration Testing','Existing HTTP tests and real API/MongoDB checks','Yes; bounded scope'),('System Testing','Run frontend/API/Atlas and selected role workflows','Partial'),('Functional Testing','Live implemented-module calls and browser controls','Yes'),('Usability Testing','Technical UI observation; no participant survey','Selected cases'),('Performance Testing','Measured normal sequential requests and queries','Selected cases'),('Security Testing','Safe auth, ownership, storage and disclosure checks','Selected cases'),('Compatibility Testing','Installed Chrome/Edge and viewport emulation','Selected cases'),('Database Testing','Scoped CRUD and persisted values','Yes'),('API Testing','Real HTTP and AI service calls','Yes'),('Regression Testing','Repeat after actual product correction','NOT TESTED; no correction'),('User Acceptance Testing','Human users/IT experts','NOT TESTED; none supplied')]:types.append([name,purpose,performed])
table(3,types,[1.7,5.4,2.4])
table(4,[['Component','Specification'],['Processor',env['cpu']+'; 12 logical processors reported by Node os.cpus()'],['RAM',f"{env['memoryBytes']:,} bytes ({env['memoryBytes']/1024**3:.2f} GiB), Node os.totalmem()"],['Storage','Capacity/free space not measured; CIM access unavailable'],['Display Resolution','Physical display not measured. Browser viewport/screen emulation 1440 x 1000; mobile viewport 390 x 844.'],['Network','Loopback HTTP plus configured remote Atlas/Groq connections; adapter, link speed and latency path not measured'],['Other','Desktop-hosted automated headless sessions; no separate physical phone/tablet tested']],[1.7,7.8])
table(5,[['Software','Version / observed configuration'],['Operating System','Windows_NT kernel 10.0.26200; marketed edition not verified'],['Web Browser','Chrome 156.0.8078.80; Edge 156.0.4314.58; installed binaries in headless mode'],['Programming Language','JavaScript/JSX; Node v24.22.1; Python used for artifact processing'],['Framework','Express 5.2.1; React/React DOM 19.2.7; Vite 8.0.16; Tailwind CSS 3.4.19'],['Database','Existing configured MongoDB Atlas; buildInfo.version 8.0.37; Mongoose 9.7.1; MongoDB driver 7.3.0'],['Web Server','Node HTTP/Express on port 5000; Vite development server on 127.0.0.1:5173'],['API/LLM Service','Groq model openai/gpt-oss-20b (live success); configured OpenAI gpt-4o-mini fallback not invoked; Resend configured, mailbox flow pending'],['Other Dependencies','OpenAI SDK 6.44.0; Resend 6.37.0; Multer 2.2.0; bcryptjs 3.0.3; jsonwebtoken 9.0.3. Installed versions, not only manifest ranges.']],[1.7,7.8])
table(6,[['Data Category','Description','Number / scope'],['User Accounts','Disposable example.invalid teacher/student/admin fixtures; one managed-user CRUD case. Generated passwords kept only in memory.','Multiple isolated fixture runs; IDs in transcripts and cleanup records'],['Sample Transactions','Subject/enrollment, objective assessment, student submission and one Quiz Arena attempt.','Primary assessment 3 objective items; game 1 MCQ'],['Test Questions/Content','Electricity lesson, 2 actual Groq-generated MCQs and separate one-question UI setup quizzes.','AI request: 2 MCQs; fixture runs recorded separately'],['Database Records','Only fixture-owned records targeted for mutations; primary score independently read as 7/10, 70%.','Zero audited remaining fixtures after cleanup'],['Other','Readable PDF/DOCX, TXT lesson, minimal PPTX slide archive, harmless .exe name and oversized TXT.','Upload maximum checked at 10 MiB + 1 byte']],[1.5,5.7,2.3])
r=byid['TC-F-021']
table(7,[['Field','Details'],['Test Case ID',r['id']],['Module',r['module']],['Test Objective',r['objective']],['Precondition','P1/P2/P3; enrolled student; assessment published with 2/3/5-point items; server start session exists.'],['Test Input','Ampere; False; cell, bound to their stored question IDs.'],['Test Steps',steps_text(r)],['Expected Result',r['expected']],['Actual Result',observed(r)],['Status',r['status']],['Remarks','DB-006 verified stored totals. Full per-case records appear in Appendix A.']],[1.4,8.1])
def case_table(idx,cat,headers):
 rows=[headers]
 for r in cases:
  if r['category']==cat:rows.append([r['id'],r['module'],r['objective'],r['expected'],observed(r),r['status']])
 table(idx,rows,[.8,1.0,1.8,1.65,3.45,.8])
case_table(8,'Functional',['Test Case ID','Module','Test Description','Expected Result','Actual Result','Status'])
case_table(9,'Input Validation',['Test ID','Input Area','Test Condition','Expected Behavior','Actual Behavior','Status'])
case_table(10,'Database',['Test ID','Operation / Area','Test','Expected Result','Actual Result','Status'])
case_table(11,'API',['Test ID','API / Service','Request Objective','Expected Response','Actual Response','Status'])
case_table(12,'Performance',['Test ID','Metric / Area','Test Condition','Expected','Actual','Status'])
case_table(13,'Security',['Test ID','Security Area','Test Procedure','Expected Result','Actual Result','Status'])
table(14,[['Browser','Version','Result','Remarks'],['Google Chrome','156.0.8078.80','PASS COMP-001','Desktop login. Additional Chrome role/navigation/responsive cases are separately listed.'],['Microsoft Edge','156.0.4314.58','PASS COMP-002','Desktop login only; full role workflows were not repeated in Edge.'],['Mozilla Firefox','Not executed','NOT TESTED COMP-003','No Firefox execution in this setup.'],['Safari','Unavailable','NOT TESTED COMP-004','No macOS/iOS Safari environment.']],[1.3,1.5,2.0,4.7])
table(15,[['Device / mode','OS','Screen / viewport','Result'],['Desktop-hosted browser','Windows kernel 10.0.26200','1440 x 1000 emulated browser screen/viewport','Chrome/Edge login PASS within browser cases; physical monitor not measured'],['Laptop as separate device','Not tested','Not measured','NOT TESTED COMP-005; no separate-device execution'],['Tablet as separate device','Not tested','Not measured','NOT TESTED COMP-005'],['Smartphone as physical device','Not tested','390 x 844 Chrome viewport emulation only','Physical device NOT TESTED COMP-005; emulated no-overflow check PASS UI-006']],[1.7,1.7,2.4,3.7])
rows=[['Test ID','Usability Criterion','Expected Result','Actual Result','Status']]
for r in cases:
 if r['category']=='Usability':rows.append([r['id'],r['objective'],r['expected'],observed(r),r['status']])
table(16,rows,[.8,2,1.7,4.2,.8])
quality=[['Quality Characteristic','Evaluation Focus','Technical result'],['Functional Suitability','Completeness and correctness','Objective grading and core tested flows returned verified results. Signup, Quiz Arena edit/close and premature coding-grade failures remain; mailbox completion and independent human comparisons are pending.'],['Performance Efficiency','Time behavior and capacity','Normal sequential timings measured; no supplied SLA, concurrent capacity, resource profile or endurance result.'],['Compatibility','Browser and interoperability behavior','Chrome/Edge login rendered. Chrome role UI and emulated width exercised. Safari/Firefox, real devices and complete Office-file interoperability not established.'],['Interaction Capability','Navigation, readability and feedback','Visible login error, role navigation, loading indicators and ready controls observed. Mobile dashboard had no horizontal overflow. No human usability study or satisfaction score.'],['Reliability','Failure handling and recovery','Normal sampled requests completed; existing suite has one unresolved assertion failure. External fault injection, availability and real recovery not tested.'],['Security','Authentication, access and confidentiality','Role/ownership denials and bcrypt storage observed. Pre-submit keys, public report files and reusable logged-out tokens remain open High-severity defects.'],['Maintainability','Modularity and testability','Separate routes/controllers/services/models and 358 existing tests support diagnosis. Retired class population remains in live game handlers; baseline failure unresolved. No maintainability score assigned.'],['Flexibility','Adaptability and installability','Existing configuration was used successfully after network access was enabled. Missing frontend URL blocks signup. Alternate hosting/scaling/migration not tested.'],['Safety','Impact and controls','No safety-critical control function was identified. Grade/identity confidentiality and scoring integrity are addressed under Security and Functional Suitability; no formal safety assessment performed.']]
table(17,quality,[1.7,2.1,5.7])
table(18,[['Defect ID','Module','Description','Severity','Priority','Status']]+[[b['id'],b['module'],b['description']+' Cases '+b['cases'],b['severity'],b['priority'],'OPEN']for b in defect_data],[.8,1.8,4.1,1,1,.8])
table(20,[['Defect ID','Corrective Action','Date Fixed','Retest Result','Final Status']]+[[b['id'],'No correction implemented. Required work: '+b['action'],'Not fixed','No post-correction retest','OPEN']for b in defect_data],[.8,5.2,1,1.6,.9])
table(21,[['Test ID','Previously Passed Function','Retest Result','Status'],['REG-001','Affected functions after a future correction','No product correction occurred; no post-correction regression run. Baseline suite is separate.','NOT TESTED']],[1,2.5,4.5,1.5])
rows=[['Category (NOT TESTED)','Executed','PASS','FAIL','Pass Rate']]
for cat in ['Functional','Input Validation','Database','API','Performance','Security','Compatibility','Usability','Regression']:
 c=counts[cat];rows.append([f"{cat} ({c['notTested']})",str(c['executed']),str(c['pass']),str(c['fail']),f"{c['passRate']:.2f}%" if c['passRate']is not None else 'N/A'])
rows.append([f'TOTAL ({nt})',str(executed),str(passed),str(failed),f'{rate:.2f}%'])
table(22,rows,[3.8,1.4,1.4,1.4,1.5])
table(23,[['Role','Name','Signature','Date'],['Test Engineer/Tester','','',''],['Developer','','',''],['Project Leader','','',''],['Technical Adviser','','',''],['Project Adviser','','','']],[2.3,2.5,2.8,1.9])

# Complete Appendix A without replacing the template or its section structure.
anchor=ps[159]
for r in cases:
 anchor=para_after(anchor,f"{r['id']}  {r['module']}  {r['status']}",'Heading3',11,True)
 pp=ppr(anchor);kn=E.SubElement(pp,qn('keepNext'));kn.set(qn('val'),'1')
 for text in ['Objective: '+r['objective'].rstrip('.')+'. Preconditions: P1/P2/P3; '+('unexecuted scope as stated below.' if r['status']=='NOT TESTED' else 'role and prerequisite are specified by the input/steps.'),'Actual input: '+input_text(r),'Actual steps: '+steps_text(r),'Expected: '+r['expected'],'Actual: '+observed(r),'Evidence and remarks: '+r['evidence']+('. '+r.get('remarks','') if r.get('remarks') else '')+' Timestamp '+r['timestamp']]:anchor=para_after(anchor,text,size=10)

anchor=ps[177]
for b in defect_data:
 anchor=para_after(anchor,b['id']+' '+b['module'],'Heading3',12,True)
 for text in [f"Severity {b['severity']}; priority {b['priority']}; status OPEN. Test references: {b['cases']}.",b['description'],'Steps to reproduce: '+b['steps'],'Expected behavior: '+b['expected'],'Observed behavior: '+b['actual'],'Correction required: '+b['action'],'Correction date and retest: No correction implemented; no date or post-correction result. Evidence: '+b['evidence']]:anchor=para_after(anchor,text,size=10)

# Keep source headings with their following text/table after content expansion.
for p in tree.findall('.//w:body/w:p',NS):
 prop=ppr(p);style=prop.find('w:pStyle',NS)
 heading=style is not None and style.get(qn('val'),'').lower().startswith('heading')
 blank=not ''.join(p.itertext()).strip()
 if heading or blank:
  for name in ['keepNext','keepLines']:
   item=prop.find('w:'+name,NS)
   if item is None:item=E.SubElement(prop,qn(name))
   item.set(qn('val'),'1')
parts['word/document.xml']=E.tostring(tree,xml_declaration=True,encoding='UTF-8',standalone=True)
with ZipFile(FINAL,'w',ZIP_DEFLATED) as z:
 for info in infos:z.writestr(info,parts[info.filename])
with ZipFile(REF)as a,ZipFile(FINAL)as b:
 preserved={n:hashlib.sha256(a.read(n)).hexdigest() for n in a.namelist() if n!='word/document.xml'}
 assert all(b.read(n)==a.read(n)for n in preserved),'Unexpected package modification'
(OUT/'artifact.md').write_text(f'''# Template execution contract
Reference: {REF}
SHA256: {hashlib.sha256(REF.read_bytes()).hexdigest()}
Reference rendering: template-native.pdf and template-render/page-01.png through page-24.png. All 24 page patterns reviewed in six contact sheets; native Word export used after packaged renderer failed because no bundled LibreOffice exists on this Windows runtime.
Page system: one 11 x 8.5 inch landscape section. Margins top 1, bottom 0.5, left/right 0.75 inch. Original section properties retained byte-for-byte.
Typography and structure: source Title/Heading 1/Heading 2/Heading 3/normal definitions retained; direct heading typography retained. Title assigned the source Title style with original 21-point appearance. Original body paragraph slots P0 to P178 and tables T0 to T23 are the stable document.xml locators. The 24 numbered sections, subsection headings, original separators and table order remain. Generic instruction/blank content slots were filled with verified information or specific pending status.
Tables: source table style/borders retained. Data rows cloned from actual source rows. Row heights allowed to expand, headers repeat, column grids adapted to content, cell text set to 10 pt with 3 pt vertical paragraph spacing to prevent truncation. This density adaptation implements the user's readability requirement while retaining the source landscape form and table schemas.
Slot map: document.xml direct body paragraphs filled by replacements in build-report.py. T0 document metadata; T1 roles; T2 implemented modules; T3 test types; T4/T5 environment; T6 test data; T7 full sample case; T8 functional; T9 validation; T10 database; T11 API; T12 performance; T13 security; T14/T15 browser/device; T16 UI; T17 qualities; T18 defects; T19 source severity definitions unchanged; T20 corrective status; T21 regression; T22 counts; T23 approval. Appendix A adds complete records via cloned source paragraphs. Appendix E adds full defect descriptions. Human names/signatures/dates in T23 intentionally blank.
Package: every part except word/document.xml is preserve-only and verified byte-identical. No theme, style, numbering, header/footer, relationship or opaque part was removed. Inventory in package-preservation.json.
Fidelity gates: source hash unchanged; one section/landscape geometry; all 24 numbered sections retained; all table schemas retained; row additions and Appendix A/E expansion are intended. Final native Word render must be visually reviewed for clipping, wrapping and table continuation.
''',encoding='utf-8')
(OUT/'package-preservation.json').write_text(json.dumps(preserved,indent=2),encoding='utf-8')
(EV/'report-data-audit.json').write_text(json.dumps({'uniqueCaseIds':len(byid),'planned':len(cases),'executed':executed,'pass':passed,'fail':failed,'notTested':nt,'passRate':round(rate,2),'allPassHaveEvidence':all(r.get('evidence')for r in cases if r['status']=='PASS'),'openDefects':len(defect_data),'applicationCorrections':0,'postCorrectionRetests':0,'humanApprovals':0,'templateSha256':hashlib.sha256(REF.read_bytes()).hexdigest()},indent=2),encoding='utf-8')
print(summary);print(FINAL)
