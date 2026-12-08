from pathlib import Path
p=Path(__file__).with_name('build-report.py');s=p.read_text(encoding='utf-8')
updates={
'only Groq success was observed in the live generation. Essay/coding grading, profile editing, announcements and notification controls exist but are not all covered by live execution.':'Groq success was observed for quiz generation and live essay grading. Profile/password/photo changes, announcements, notification read state, socket delivery/reconnect, coding submission and teacher grading were executed. Independent human scoring comparison remains pending.',
'All seven defect records remain OPEN.':'All eight defect records remain OPEN.',
'completed mailbox/OTP flows, live essay/coding and profile/announcement workflows, game deletion through API, real provider fault/rate-limit behavior':'completed mailbox/OTP flows, independent human scoring comparison, real provider fault/rate-limit behavior',
'Correct the observed confidentiality/session and Quiz Arena failures':'Correct the observed confidentiality/session, coding grading-state and Quiz Arena failures',
'Mailbox/OTP completion, live essay/coding/profile/announcement workflows, game DELETE API and post-correction regression are NOT TESTED for the specific reasons in the ledger.':'Mailbox/OTP completion, independent human comparison of AI grades, provider fault injection, capacity/endurance, recovery, unavailable browsers/devices and post-correction regression remain NOT TESTED for their stated reasons.',
'Six product/configuration defects and one separate automated-suite issue remain open. The seven live FAIL cases include two calls affected by the same Quiz Arena population defect.':'Seven product/configuration defects and one separate automated-suite issue remain open. The eight live FAIL cases include two calls affected by the same Quiz Arena population defect.',
'The confidentiality of exported reports and unreleased game answers, server-side logout invalidation, signup configuration and Quiz Arena responses require correction. Missing end-to-end mailbox and workflow coverage prevents a complete readiness determination.':'The confidentiality of exported reports and unreleased game answers, server-side logout invalidation, coding grading state, signup configuration and Quiz Arena responses require correction. Missing mailbox, human-scoring and capacity evidence prevents deployment approval.',
'6. After corrections, repeat the original failed cases, run affected regression checks and complete the remaining workflow, browser/device and capacity coverage.':'6. Keep unreviewed coding answers pending before teacher grading. After actual corrections, repeat failed cases and complete mailbox, human comparison, browser/device and capacity coverage.',
'Live run covered objective types.':'Live run covered objective types, essay grading and teacher coding review.',
'Core tested objective-grading, subject, enrollment, reporting and AI generation paths returned verifiable results.':'Core tested objective/essay grading, subject, enrollment, reporting, profile, announcement and AI generation paths returned verifiable results.',
'Signup and Quiz Arena edit/close failures remain; completed mailbox and several live workflows are pending.':'Signup, Quiz Arena edit/close and premature coding-grade failures remain; mailbox completion and independent human comparisons are pending.',
'GRADESENSE AI An Intelligent Automated Grading and Feedback System for Modern Education':'GRADESENSE AI An Intelligent Automated Grading and Feedback System for Modern Education',
}
for a,b in updates.items():
 if a!=b:
  assert a in s,a
  s=s.replace(a,b)
needle="(EV/'defects.json').write_text"
addition='''defect_data.append(dict(id='BUG-008',module='Coding submission grading state',severity='High',priority='High',cases='TC-F-059; TC-F-060',description='An unreviewed coding submission is finalized as a failing zero while its feedback says it is saved for teacher review.',steps='Publish a five-point coding question, start as the enrolled student and submit Python print("Hello"). Query the stored record before any teacher override.',expected='Store the code for teacher review without including an unreviewed zero in finalized grades.',actual='HTTP 201; MongoDB stored status=graded, score=0 and answer aiStatus=not_applicable. Feedback was Coding submission saved for teacher review. A later ordinary teacher override stored 5/5; it did not change the application behavior.',action='Represent unreviewed coding answers as pending, exclude them from finalized totals/analytics until reviewed, then execute the original submit case after a real correction.',evidence='api-transcript.json; test-results.json; coverage-console.log; backend/services/submissionService.js'))
'''
assert needle in s;s=s.replace(needle,addition+needle,1)
needle="# Use the measured API value exactly, rather than a typed approximation."
s=s.replace(needle,"smd.extend(['', 'Additional live coverage: profile/password/photo changes, announcements, notification read state, authenticated socket delivery/reconnect, game cascade deletion, an actual Groq essay grade of 10/10 with feedback, coding submission, teacher override to 5/5 and persisted overall feedback. No independent human grading benchmark is claimed.'])\n"+needle,1)
p.write_text(s,encoding='utf-8')
print('Coverage narrative and BUG-008 integrated')
