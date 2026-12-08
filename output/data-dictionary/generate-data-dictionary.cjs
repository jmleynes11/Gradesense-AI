const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '../..');
const backendRequire = createRequire(path.join(root, 'backend/package.json'));
const modelOrder = ['User', 'Subject', 'Assessment', 'Question', 'AssessmentSession', 'Submission', 'Feedback', 'QuizGame', 'QuizGameQuestion', 'QuizGameAttempt', 'Notification', 'Announcement', 'Report', 'AuditLog', 'Otp', 'PendingAuth', 'OtpRateLimit', 'Class', 'Student'];

const purposes = {
  User: 'Account identity, role, credentials, profile, and signup verification state.',
  Subject: 'Academic subjects, teacher ownership, and enrolled student accounts.',
  Assessment: 'Assessment configuration, question references, schedules, lesson context, and revision data.',
  Question: 'Assessment questions, expected answers, point values, rubrics, and programming metadata.',
  AssessmentSession: 'Server-side assessment clock for a student, separate from a submitted answer record.',
  Submission: 'Student answers, grading state, final results, teacher changes, and processing leases.',
  Feedback: 'Saved strengths, weaknesses, recommendations, and summary associated with a submission.',
  QuizGame: 'Teacher-managed quiz-game configuration, question references, and scoring settings.',
  QuizGameQuestion: 'Multiple-choice game question with exactly four embedded choices.',
  QuizGameAttempt: 'Student game participation, answer snapshots, scores, timing, and completion state.',
  Notification: 'Student notification content, linked records, read status, and duplicate-event key.',
  Announcement: 'Teacher announcement content and subject/student audience.',
  Report: 'Metadata and server file path of an exported PDF or Excel report.',
  AuditLog: 'Recorded actions, actor, affected module, descriptive details, and IP address.',
  Otp: 'Expiring hashed OTP, issue revision, verification attempts, and pending-login binding.',
  PendingAuth: 'Expiring password-verified login awaiting email OTP verification.',
  OtpRateLimit: 'Shared MongoDB-backed OTP request-window counters.',
  Class: 'Legacy class organization retained in source; its routes are not mounted by the active server.',
  Student: 'Additional student-profile schema retained in source; the active subject workflow references User accounts directly.'
};

const common = {
  _id: 'Primary identifier of the document.',
  __v: 'Mongoose document version key.',
  createdAt: 'Record creation timestamp managed by Mongoose.',
  updatedAt: 'Record update timestamp managed by Mongoose.',
  name: 'Display name.',
  teacher: 'User account responsible for this record; the intended role is teacher.',
  student: 'Student User account associated with this record.',
  students: 'User account identifiers for the student audience or enrollment list.',
  assessment: 'Related Assessment document.',
  subjectRef: 'Canonical Subject reference.',
  question: 'Related Question document.',
  submission: 'Related Submission document.',
  quizGame: 'Related QuizGame document.',
  title: 'Display title.',
  description: 'Descriptive text.',
  instructions: 'Instructions displayed to the participant.',
  status: 'Current lifecycle state; allowed values are listed under constraints.',
  difficulty: 'Assigned difficulty level.',
  text: 'Question prompt text.',
  choices: 'Available answer choices.',
  answerKey: 'Expected answer used for scoring.',
  acceptableAnswers: 'Additional accepted answer strings.',
  explanation: 'Explanation supporting the answer.',
  suggestedAnswer: 'Reference response for evaluation or teacher review.',
  sourceEvidence: 'Lesson excerpt or evidence supporting this question.',
  points: 'Maximum points assigned to the question.',
  topic: 'Topic label.',
  rubric: 'Flexible rubric structure; its internal properties are not fixed by this schema.',
  subject: 'Subject display text or association; see reference/type for its actual representation.',
  score: 'Stored score.',
  percentage: 'Stored percentage result.',
  aiScore: 'AI score stored separately from the final teacher-adjusted result.',
  finalScore: 'Final score after grading or teacher review.',
  feedback: 'Feedback text for this answer.',
  strengths: 'Identified strengths.',
  weaknesses: 'Identified weaknesses.',
  recommendations: 'Learning or improvement recommendations.',
  summary: 'Summary text.',
  answer: 'Submitted or expected answer text, according to the containing record.',
  isCorrect: 'Whether the submitted answer was marked correct.',
  startedAt: 'Time participation or the assessment clock began.',
  completedAt: 'Completion timestamp.',
  publishedAt: 'Publication timestamp.',
  expiresAt: 'Expiration timestamp.',
  timeTaken: 'Recorded time spent answering the question, in seconds.',
  correctAnswer: 'Saved correct-answer text or label.',
  questionSequence: 'Saved ordered question identifiers, represented as strings.',
  randomizeQuestions: 'Stored setting for question-order randomization.',
  randomizeChoices: 'Stored setting for answer-choice randomization.',
  message: 'Message body.',
  codeHash: 'HMAC-SHA256 digest of the OTP binding; plaintext code is not stored here.',
  inputHash: 'Fingerprint of feedback input used to identify matching generation input.',
  leaseUntil: 'Expiration time of a background-processing claim.',
  leaseOwner: 'Identifier of the background processor holding the claim.'
};

const specific = {
  User: {
    name: 'Full display name, synchronized from firstName and lastName by validation middleware.',
    firstName: 'First/given name; required for new accounts and when separate name fields exist.',
    lastName: 'Last/family name; required for new accounts and when separate name fields exist.',
    email: 'Unique account email address; lowercased by the schema.',
    password: 'bcrypt password hash; pre-save middleware hashes a changed password with cost factor 10.',
    role: 'Account authorization role.', subject: 'Optional subject text on the account; not a Subject reference.',
    studentNumber: 'Institutional student identifier; schema default is empty text. Student-account API validation requires a value.',
    profileImage: 'Stored profile-image location.', isActive: 'Whether the account is enabled.',
    agreementAcceptedAt: 'Recorded acceptance time for the signup agreement.',
    emailVerificationRequired: 'Explicit signup-link verification requirement; has no schema default for legacy compatibility.',
    emailVerified: 'Whether signup-link verification has completed; has no schema default.',
    emailVerificationTokenHash: 'SHA-256 digest of the signup verification token.',
    emailVerificationExpires: 'Signup-link token expiration time.', emailVerificationSentAt: 'Time the signup verification message was last reserved/sent.',
    lastLoginAt: 'Last recorded successful login time.'
  },
  Subject: {
    name: 'Subject name; unique together with teacher.', code: 'Uppercased subject code; unique together with teacher. Optional in schema for older data, required by the new-subject API.',
    academicYear: 'Academic year display value.', archived: 'Whether the subject is archived.', students: 'Enrolled student User references.'
  },
  Assessment: {
    subject: 'Denormalized subject name; subjectRef is the canonical relationship.', dueDate: 'Assessment due timestamp.',
    assessmentType: 'Academic activity category.', questions: 'Ordered references to assessment questions.', totalPoints: 'Stored total possible assessment points.',
    isPublished: 'Stored publication flag.', teacherPrompt: 'Teacher-provided generation or customization prompt.',
    passingMark: 'Stored passing-percentage setting; current submission finalization uses 75 rather than reading this field.',
    startDate: 'Opening timestamp.', endDate: 'Closing timestamp.', durationMinutes: 'Configured assessment duration, in minutes.',
    allowPreviousQuestions: 'Stored setting allowing navigation to previous questions.', lockPreviousQuestions: 'Stored setting to lock previous questions.',
    attemptLimit: 'Stored attempt setting; the active submission path and unique index still allow one submission record per student/assessment.',
    allowAnswerReview: 'Stored answer-review setting.', generationId: 'Generation identifier used to track generated assessment content.',
    lessonSummary: 'Summary of the source lesson.', lessonContent: 'Internal cleaned source lesson retained for evaluation; omitted from student assessment reads.',
    topicsIdentified: 'Topics extracted from the source lesson.', keyConcepts: 'Key concepts extracted from the source lesson.',
    unsupportedRequests: 'Requested items that the generation workflow identified as unsupported.',
    'aiGradingConfig.contentAccuracy': 'Stored content-accuracy rubric weight.', 'aiGradingConfig.understanding': 'Stored understanding rubric weight.',
    'aiGradingConfig.organization': 'Stored organization rubric weight.', 'aiGradingConfig.grammarClarity': 'Stored grammar/clarity rubric weight.',
    feedbackRules: 'Stored rules guiding feedback.', learningRecommendations: 'Assessment-level learning recommendations.',
    answerKey: 'Embedded assessment answer-key entries.', 'answerKey[].question': 'Question text in an answer-key entry; this is not an ObjectId reference.',
    'answerKey[].answer': 'Answer text in an answer-key entry.', 'answerKey[].explanation': 'Explanation in an answer-key entry.',
    originalAiVersion: 'Flexible snapshot of the original AI-generated version.', teacherModifiedVersion: 'Flexible snapshot of a teacher-modified version.',
    versionHistory: 'Embedded assessment revision entries.', 'versionHistory[].action': 'Revision action label.',
    'versionHistory[].changedBy': 'User who made the revision.', 'versionHistory[].snapshot': 'Flexible content snapshot for the revision.',
    'versionHistory[].createdAt': 'Revision timestamp; defaults to the current time.', pdfHash: 'Source-content hash used with teacher in a unique sparse index.',
    'tokenUsage.prompt': 'Recorded prompt token count.', 'tokenUsage.completion': 'Recorded output token count.', 'tokenUsage.total': 'Recorded total token count.'
  },
  Question: {
    type: 'Question format.', order: 'Question ordering value.',
    'programming.language': 'Configured programming language or empty text.', 'programming.allowedLanguages': 'Stored language options; array items have no enum validator.',
    'programming.starterCode': 'Initial code supplied to a student.', 'programming.expectedOutput': 'Reference output for teacher review.',
    'programming.sampleInput': 'Example input.', 'programming.sampleOutput': 'Example output.',
    'programming.timeLimitSeconds': 'Stored execution-time setting in seconds; current implementation does not execute submitted code.'
  },
  AssessmentSession: { startedAt: 'Server-side assessment start timestamp.', expiresAt: 'Server-side assessment deadline; this field does not have a TTL index.' },
  Submission: {
    answers: 'Embedded answer snapshots; individual answer items have no _id.', supportingDocument: 'Stored supporting-upload location.',
    score: 'Submission score; the grading workflow may explicitly store null while evaluation is incomplete.',
    percentage: 'Submission percentage; may be null while evaluation is incomplete.', aiPercentage: 'AI percentage stored separately from the final result.',
    aiGradingStatus: 'Aggregate essay-grading state.', finalScore: 'Final submission points; may be null while evaluation is incomplete.',
    finalPercentage: 'Final percentage; may be null while evaluation is incomplete.', teacherOverrideScore: 'Submission-level score assigned by a teacher override.',
    attemptNumber: 'Stored attempt number; current submission creation uses one.', timeExpired: 'Whether submission timing was recorded as expired.',
    overrideReason: 'Reason recorded for a teacher score change.', teacherComments: 'Submission-level teacher comments.',
    modifiedBy: 'User responsible for the recorded modification.', gradedBy: 'User recorded as grading/reviewing the submission.',
    totalPossiblePoints: 'Total possible points for the saved answer set.', gradedPointsEarned: 'Points earned on graded answers; can be null when no answer is graded.',
    gradedPossiblePoints: 'Possible points represented by the graded answers.', gradedQuestionCount: 'Number of evaluated questions.',
    pendingQuestionCount: 'Number of questions still awaiting evaluation.', passStatus: 'Pass/fail result or not_applicable while a final result is unavailable.',
    submittedAt: 'Submission timestamp.', modifiedAt: 'Recorded teacher-modification timestamp.', gradedAt: 'Final grading timestamp.',
    gradingLeaseUntil: 'Expiration of the submission-grading processing claim.', gradingLeaseOwner: 'Identifier of the processor holding the grading claim.',
    'overallFeedback.status': 'Overall-feedback generation state.', 'overallFeedback.generatedAt': 'Overall-feedback generation timestamp.',
    'answers[].questionType': 'Saved question format.', 'answers[].questionText': 'Question-text snapshot taken for the result.',
    'answers[].correctAnswer': 'Saved correct answer; essay snapshots use empty text in the submission service.',
    'answers[].pointsPossible': 'Possible points for this answer snapshot.', 'answers[].answer': 'Student response text.',
    'answers[].score': 'Answer score; null represents an ungraded answer.', 'answers[].teacherFeedback': 'Teacher comments for this answer.',
    'answers[].aiStatus': 'Answer-level AI or teacher-review state.', 'answers[].aiError': 'Internal grading-error information.',
    'answers[].rubricBreakdown': 'Flexible per-criterion grading result.', 'answers[].missingOrIncorrectConcepts': 'Concepts missing or incorrectly expressed in the answer.',
    'answers[].suggestions': 'Answer-specific improvement guidance.',
    'answers[].plagiarismReport.similarityPercentage': 'Local word-set overlap percentage with another response; not proof of plagiarism.',
    'answers[].plagiarismReport.matchingStudent': 'Other student User account with the highest detected overlap.',
    'answers[].plagiarismReport.matchingStudentName': 'Saved display name of the matching student.',
    'answers[].plagiarismReport.highlightedText': 'Detected matching phrases.', 'answers[].plagiarismReport.status': 'Heuristic similarity-risk category.',
    'answers[].aiContentReport.probability': 'Heuristic AI-writing category; not a verified authorship probability.',
    'answers[].aiContentReport.confidencePercentage': 'Writing-pattern heuristic score represented as a percentage.',
    'answers[].aiContentReport.reasoning': 'Explanation of the writing-pattern indicator.',
    'answers[].aiContentReport.writingPatternAnalysis': 'Recorded writing-pattern observations.',
    'answers[].codeLanguage': 'Submitted programming language.', 'answers[].codeSubmission': 'Saved submitted source code.',
    'answers[].sampleInput': 'Saved sample input.', 'answers[].expectedOutput': 'Saved expected output.'
  },
  QuizGame: {
    questions: 'References to QuizGameQuestion records.', timePerQuestion: 'Configured question duration in seconds.',
    enablePoints: 'Whether points are enabled in game configuration.', enableStreak: 'Whether streak bonuses are enabled.',
    showCorrectAnswer: 'Whether correct answers are shown in game configuration.', showLeaderboard: 'Whether the leaderboard is shown in game configuration.',
    allowReplay: 'Stored replay setting; the database still enforces one attempt record per student/game.',
    'scoring.correctPoints': 'Base points for a correct response.', 'scoring.speedBonusWithin5': 'Bonus for a response within five seconds.',
    'scoring.speedBonusWithin10': 'Bonus for a response within ten seconds.', 'scoring.streakBonus2': 'Configured two-answer streak bonus.',
    'scoring.streakBonus3': 'Configured three-answer streak bonus.', 'scoring.streakBonus5': 'Configured five-answer streak bonus.',
    closedAt: 'Game closure timestamp.'
  },
  QuizGameQuestion: {
    questionText: 'Game question prompt.', choices: 'Four embedded answer choices; each choice receives an ObjectId.',
    'choices[].label': 'Choice label A, B, C, or D.', 'choices[].value': 'Choice text.',
    correctChoiceId: 'Identifier of a choice embedded in this question; no Mongoose ref is declared.',
    correctAnswer: 'Correct choice label A, B, C, or D.', createdBy: 'User account that created the question.'
  },
  QuizGameAttempt: {
    answers: 'Embedded submitted game answers; individual items have no _id.', score: 'Total game points.',
    correctAnswers: 'Number of correct answers.', incorrectAnswers: 'Number of incorrect answers.', unansweredQuestions: 'Number of unanswered questions.',
    accuracy: 'Recorded answer-accuracy percentage.', bestStreak: 'Longest recorded correct-answer streak.',
    completionTime: 'Recorded total completion time in seconds.', rank: 'Recorded leaderboard position.',
    'answers[].questionId': 'Related QuizGameQuestion record.', 'answers[].selectedChoiceId': 'Selected embedded choice identifier; no Mongoose ref is declared.',
    'answers[].selectedAnswer': 'Saved selected-answer text.', 'answers[].correctChoiceId': 'Saved correct embedded choice identifier; no Mongoose ref is declared.',
    'answers[].pointsEarned': 'Points earned for this response.'
  },
  Notification: {
    subject: 'Related Subject record.', eventKey: 'Event identifier used to deduplicate notifications per student when the value is a string.',
    action: 'Optional event/action label.', type: 'Notification category.', isRead: 'Whether the student has read this notification.'
  },
  Announcement: { subject: 'Optional Subject audience reference.', students: 'Recipient student User references.' },
  Report: { subject: 'Related Subject record.', type: 'Export format.', fileName: 'Generated report file name.', filePath: 'Server-side report location.' },
  AuditLog: { actor: 'User associated with the recorded action.', action: 'Action identifier.', module: 'Application module label.', details: 'Action details.', ipAddress: 'Recorded request IP address.' },
  Otp: {
    _id: 'Service-generated deterministic user/purpose identifier; String, not ObjectId.', user: 'Logical User identifier; no Mongoose ref option is declared.',
    purpose: 'OTP operation label; no enum is declared in the schema.', revision: 'Issuance revision used to protect replacement codes from older requests.',
    pendingId: 'Logical PendingAuth identifier; no Mongoose ref option is declared.', attempts: 'Reserved verification-attempt count.',
    expiresAt: 'OTP expiration; TTL cleanup index is declared.', lastSentAt: 'Last issuance time used for send cooldown.'
  },
  PendingAuth: {
    _id: 'Service-generated pending JWT identifier (jti); String, not ObjectId.', user: 'Logical User identifier; no Mongoose ref option is declared.',
    expiresAt: 'Pending login expiration; TTL cleanup index is declared.'
  },
  OtpRateLimit: {
    _id: 'Rate-limit key identifying a user/IP request window; String, not ObjectId.', hits: 'Number of requests counted in the window.',
    expiresAt: 'Request-window expiration; TTL cleanup index is declared.'
  },
  Class: { className: 'Legacy class name.', schoolYear: 'Legacy school-year text.', subject: 'Legacy subject-name text.' },
  Student: { user: 'Related student-role User account.', gradeLevel: 'Student grade-level text.', section: 'Student section text.', guardianName: 'Guardian display name.' }
};

function description(modelName, field) {
  if (specific[modelName]?.[field]) return specific[modelName][field];
  const leaf = field.split('.').at(-1).replace(/\[\]$/, '');
  if (leaf === '_id' && field.includes('[]')) return 'Mongoose-generated identifier of this embedded document.';
  if (common[leaf]) return common[leaf];
  throw new Error(`Missing description: ${modelName}.${field}`);
}

function formatDefault(p, field, topLevel, schema) {
  if (topLevel && field === '__v') return '0 on initial insertion';
  if (topLevel && schema.options.timestamps && ['createdAt', 'updatedAt'].includes(field)) return 'Managed timestamp';
  if (Object.hasOwn(p.options, 'default')) {
    const value = p.options.default;
    return value === Date.now ? 'Current time (Date.now)' : typeof value === 'function' ? 'Function-generated' : JSON.stringify(value);
  }
  if (p.instance === 'Array') return '[] (Mongoose implicit default)';
  if (field === '_id' && p.instance === 'ObjectId') return 'Generated ObjectId';
  return 'Not declared';
}

function inspectFields(modelName, schema, prefix = '') {
  const fields = [];
  for (const [name, p] of Object.entries(schema.paths)) {
    const field = prefix + name;
    const element = p.embeddedSchemaType || p.caster;
    const reference = p.options.ref || element?.options.ref || null;
    const required = field === '_id' ? 'MongoDB identifier' : name === '_id' ? 'Generated' : name === '__v' ? 'Managed' : p.options.required === true ? 'Yes' : typeof p.options.required === 'function' ? 'Conditional (see description)' : 'No';
    const constraints = [];
    if (p.enumValues?.length) constraints.push(`Allowed: ${p.enumValues.map(v => JSON.stringify(v)).join(', ')}`);
    for (const key of ['trim', 'lowercase', 'uppercase']) if (p.options[key]) constraints.push(key);
    if (p.options.select === false) constraints.push('Excluded from default selection');
    if (p.options.unique) constraints.push('Unique index');
    if (p.options.index && !p.options.unique) constraints.push('Indexed');
    if (p.options.sparse) constraints.push('Sparse index');
    for (const key of ['min', 'max', 'minlength', 'maxlength']) if (p.options[key] !== undefined) constraints.push(`${key}: ${p.options[key]}`);
    if (modelName === 'QuizGameQuestion' && field === 'choices') constraints.push('Exactly 4 items (custom validator)');
    if (name === '_id') constraints.push(prefix ? 'Embedded identifier' : 'Primary identifier / unique MongoDB index');
    const type = p.schema ? 'Array<Embedded document>' : p.instance === 'Array' ? `Array<${element?.instance || 'Mixed'}>` : p.instance;
    fields.push({ field, type, required, default: formatDefault(p, name, !prefix, schema), constraints, reference, description: description(modelName, field) });
    if (p.schema) fields.push(...inspectFields(modelName, p.schema, `${field}[].`));
  }
  return fields;
}

const models = modelOrder.map(name => {
  const model = backendRequire(path.join(root, 'backend/models', `${name}.js`));
  return { model: name, collection: model.collection.name, purpose: purposes[name], source: `backend/models/${name}.js`, timestamps: Boolean(model.schema.options.timestamps), fields: inspectFields(name, model.schema), indexes: model.schema.indexes().map(([keys, options]) => ({ keys, options })) };
});

const escapeCell = value => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const lines = [
  '# GradeSense AI — Data Dictionary', '',
  'Prepared: 7 November 2026. Source: all 19 Mongoose model definitions in the current local working tree. This documents schema declarations, including uncommitted implementation; it is not an inspection of a live database.', '',
  '## Reading the dictionary', '',
  '- MongoDB uses collections and embedded documents. Collection names below are resolved from the loaded Mongoose models.',
  '- `ObjectId` is a MongoDB identifier (12 bytes; normally shown as 24 hexadecimal characters). References are application-level relationships, not relational foreign-key constraints enforced by MongoDB.',
  '- `String`, `Number`, `Boolean`, `Date`, and `Mixed` are Mongoose schema types. `Number` does not itself require an integer. `Mixed` has no fixed nested structure. No SQL VARCHAR sizes, decimal precision, numeric bounds, or string lengths are inferred.',
  '- `Required` reports the schema validator. `No` means no required validator is declared; it does not mean the application always accepts omission or that null is valid for every value. API and service validation may be stricter.',
  '- Defaults apply to undefined values. An explicitly stored null is distinct from a missing field; grading services intentionally use null for some pending scores.',
  '- `[]` in a field path means an embedded array item. Child requirements apply to each item that exists; they do not require the array to contain an item.',
  '- Most arrays implicitly default to an empty array in Mongoose. Plain nested-object containers are represented by their dotted child paths.',
  '- Models with timestamps enabled receive `createdAt` and `updatedAt`. `AssessmentSession`, `Otp`, `PendingAuth`, and `OtpRateLimit` have no automatic timestamp pair. `__v` is the Mongoose version key.',
  '- Document `_id` values are normally generated ObjectIds. `Otp`, `PendingAuth`, and `OtpRateLimit` instead declare String identifiers assigned by the service.',
  '- Embedded `Assessment.answerKey`, `Assessment.versionHistory`, and `QuizGameQuestion.choices` items receive ObjectIds. `Submission.answers` and `QuizGameAttempt.answers` disable embedded `_id`.',
  '- Indexes listed here are schema declarations. Their presence in a deployed database has not been verified. `unique` is a database-index constraint, not a Mongoose validation rule. TTL cleanup is asynchronous and does not establish exact deletion at the expiry instant.', '',
  '## Collection inventory', '',
  '| Model | Collection | Purpose |', '| --- | --- | --- |',
  ...models.map(m => `| ${m.model} | \`${m.collection}\` | ${m.purpose} |`), '',
  '## Field definitions', ''
];

models.forEach((m, index) => {
  lines.push(`### ${index + 1}. ${m.model} — \`${m.collection}\``, '', m.purpose, '', `Source: [${m.source}](../../${m.source}). Automatic timestamps: ${m.timestamps ? 'enabled' : 'disabled'}.`, '',
    '| Field | Type | Required | Default | Constraints / transformations | Reference | Description |',
    '| --- | --- | --- | --- | --- | --- | --- |');
  for (const f of m.fields) lines.push(`| ${[ `\`${f.field}\``, f.type, f.required, f.default, f.constraints.join('; ') || 'None declared', f.reference || '—', f.description ].map(escapeCell).join(' | ')} |`);
  lines.push('', '**Declared secondary indexes**', '');
  if (!m.indexes.length) lines.push('None declared beyond the MongoDB primary `_id` index.', '');
  else {
    lines.push('| Key fields / direction | Options |', '| --- | --- |');
    for (const idx of m.indexes) lines.push(`| \`${escapeCell(JSON.stringify(idx.keys))}\` | \`${escapeCell(JSON.stringify(idx.options))}\` |`);
    lines.push('');
  }
});

lines.push('## Relationship summary', '',
  '| Parent / target | Referencing field | Cardinality / enforcement |', '| --- | --- | --- |',
  '| User (teacher) | Subject.teacher | One teacher to many subjects; required reference |',
  '| User (student) | Subject.students[] | A subject lists many students; a student can appear in multiple subjects |',
  '| Subject | Assessment.subjectRef | One subject to many assessments; required reference |',
  '| User (teacher) | Assessment.teacher | One teacher to many assessments; required reference |',
  '| Assessment / Question | Assessment.questions[] and Question.assessment | Question membership is stored in both directions; Question.assessment is optional in the schema |',
  '| Assessment + User (student) | AssessmentSession.assessment + student | At most one session per assessment/student pair, enforced by a unique compound index |',
  '| Assessment + User (student) | Submission.assessment + student | At most one submission record per assessment/student pair, enforced by a unique compound index |',
  '| Submission | Feedback.submission | Reference is required but not unique; schema permits multiple feedback records per submission |',
  '| Subject / User (teacher) | QuizGame.subjectRef / teacher | Many games may reference the same subject and teacher |',
  '| QuizGameQuestion | QuizGame.questions[] | Game contains references to questions; exclusive ownership is not enforced by the schema |',
  '| QuizGame + User (student) | QuizGameAttempt.quizGame + student | At most one stored attempt record per game/student pair, enforced by a unique compound index |',
  '| User (student) | Notification.student | One student to many notifications |',
  '| User | Otp.user / PendingAuth.user | Logical ObjectId links; no Mongoose ref option is declared |',
  '| PendingAuth | Otp.pendingId | Logical String link; no Mongoose ref option is declared |', '',
  'No cascade-delete rule is declared by these schemas. Relationship targets, role restrictions, and deletion behavior depend on controllers/services; ObjectId references alone do not enforce existence or role.', '',
  '## Constraints and implementation notes', '',
  '1. `User.email` has a unique index. `studentNumber` is not declared unique and has no fixed length.',
  '2. New users require separate first and last names. Legacy accounts can omit them until the name-field condition applies. Public signup writes the email-verification flags explicitly; those flags have no schema defaults.',
  '3. `Subject` declares compound uniqueness for `(teacher, name)` and sparse compound uniqueness for `(teacher, code)`. The latter is not a partial index specifically filtering for a populated code.',
  '4. `Assessment` declares sparse compound uniqueness for `(teacher, pdfHash)`. Sparse compound indexing must not be described as uniqueness only when pdfHash exists: a document with teacher present can participate in that index.',
  '5. `Notification` declares unique `(student, eventKey)` only for documents whose eventKey is a string, through a partial filter.',
  '6. Allowed enum values come directly from the schema. Labels such as passingMark, attemptLimit, allowReplay, and timeLimitSeconds describe stored configuration, not proof that every related behavior is implemented.',
  '7. Active submission creation prevents a second submission. The stored attemptLimit field does not remove the unique assessment/student constraint. Quiz-game replay likewise does not create independent attempt-history records under the current unique index.',
  '8. Submission finalization currently uses a 75 percent pass threshold rather than the Assessment.passingMark value. Pending essay totals may be explicitly null despite zero schema defaults on aggregate score fields.',
  '9. Coding metadata is stored, but the inspected submission service saves code for teacher review rather than executing it. Similarity and AI-content report values are heuristic indicators.',
  '10. Otp, PendingAuth, and OtpRateLimit declare TTL indexes on expiresAt with expireAfterSeconds: 0. AssessmentSession.expiresAt has no declared TTL index.',
  '11. OTP timing and attempt limits are service/configuration rules, not min/max or enum validators on these fields: five-minute OTP lifetime, maximum five attempts, 60-second send cooldown, and 15-minute pending-login lifetime.',
  '12. `Class` is a legacy model used by retained controller/migration/seed code; its router is not mounted by the active server. `Student` is a retained additional profile schema; active academic student references target User. These models are included for source completeness, not as evidence of a live populated collection.',
  '13. `Announcement` and `Report` are used by active notification/report controllers. Report records describe export files; report.type allows pdf or excel, with Excel files generated as XLSX.', '',
  '## Copy-ready documentation paragraph', '',
  'The GradeSense AI data dictionary defines the structure and meaning of data declared in the application’s MongoDB schemas. It identifies each collection, field name, data type, required-field rule, default value, allowed value, index constraint, reference, and purpose. The principal academic data comprises users, subjects, assessments, questions, assessment sessions, submissions, feedback, quiz games, notifications, announcements, reports, and audit logs. Separate authentication schemas store expiring OTP data, pending logins, and request-limit counters. Embedded answer and choice structures are documented using dotted paths. The dictionary also distinguishes schema constraints from application rules and identifies legacy schemas retained in the codebase.', ''
);

fs.writeFileSync(path.join(__dirname, 'GradeSense-AI-Data-Dictionary.md'), lines.join('\n'), 'utf8');
fs.writeFileSync(path.join(__dirname, 'schema-data.json'), JSON.stringify({ prepared: '2026-11-07', basis: 'Current local Mongoose model definitions; no live database connection', models }, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ models: models.length, fieldRows: models.reduce((sum, m) => sum + m.fields.length, 0), indexDefinitions: models.reduce((sum, m) => sum + m.indexes.length, 0), output: path.join(__dirname, 'GradeSense-AI-Data-Dictionary.md') }, null, 2));
