# GradeSense AI — Data Dictionary

Prepared: 7 November 2026. Source: all 19 Mongoose model definitions in the current local working tree. This documents schema declarations, including uncommitted implementation; it is not an inspection of a live database.

## Reading the dictionary

- MongoDB uses collections and embedded documents. Collection names below are resolved from the loaded Mongoose models.
- `ObjectId` is a MongoDB identifier (12 bytes; normally shown as 24 hexadecimal characters). References are application-level relationships, not relational foreign-key constraints enforced by MongoDB.
- `String`, `Number`, `Boolean`, `Date`, and `Mixed` are Mongoose schema types. `Number` does not itself require an integer. `Mixed` has no fixed nested structure. No SQL VARCHAR sizes, decimal precision, numeric bounds, or string lengths are inferred.
- `Required` reports the schema validator. `No` means no required validator is declared; it does not mean the application always accepts omission or that null is valid for every value. API and service validation may be stricter.
- Defaults apply to undefined values. An explicitly stored null is distinct from a missing field; grading services intentionally use null for some pending scores.
- `[]` in a field path means an embedded array item. Child requirements apply to each item that exists; they do not require the array to contain an item.
- Most arrays implicitly default to an empty array in Mongoose. Plain nested-object containers are represented by their dotted child paths.
- Models with timestamps enabled receive `createdAt` and `updatedAt`. `AssessmentSession`, `Otp`, `PendingAuth`, and `OtpRateLimit` have no automatic timestamp pair. `__v` is the Mongoose version key.
- Document `_id` values are normally generated ObjectIds. `Otp`, `PendingAuth`, and `OtpRateLimit` instead declare String identifiers assigned by the service.
- Embedded `Assessment.answerKey`, `Assessment.versionHistory`, and `QuizGameQuestion.choices` items receive ObjectIds. `Submission.answers` and `QuizGameAttempt.answers` disable embedded `_id`.
- Indexes listed here are schema declarations. Their presence in a deployed database has not been verified. `unique` is a database-index constraint, not a Mongoose validation rule. TTL cleanup is asynchronous and does not establish exact deletion at the expiry instant.

## Collection inventory

| Model | Collection | Purpose |
| --- | --- | --- |
| User | `users` | Account identity, role, credentials, profile, and signup verification state. |
| Subject | `subjects` | Academic subjects, teacher ownership, and enrolled student accounts. |
| Assessment | `assessments` | Assessment configuration, question references, schedules, lesson context, and revision data. |
| Question | `questions` | Assessment questions, expected answers, point values, rubrics, and programming metadata. |
| AssessmentSession | `assessmentsessions` | Server-side assessment clock for a student, separate from a submitted answer record. |
| Submission | `submissions` | Student answers, grading state, final results, teacher changes, and processing leases. |
| Feedback | `feedbacks` | Saved strengths, weaknesses, recommendations, and summary associated with a submission. |
| QuizGame | `quizgames` | Teacher-managed quiz-game configuration, question references, and scoring settings. |
| QuizGameQuestion | `quizgamequestions` | Multiple-choice game question with exactly four embedded choices. |
| QuizGameAttempt | `quizgameattempts` | Student game participation, answer snapshots, scores, timing, and completion state. |
| Notification | `notifications` | Student notification content, linked records, read status, and duplicate-event key. |
| Announcement | `announcements` | Teacher announcement content and subject/student audience. |
| Report | `reports` | Metadata and server file path of an exported PDF or Excel report. |
| AuditLog | `auditlogs` | Recorded actions, actor, affected module, descriptive details, and IP address. |
| Otp | `otps` | Expiring hashed OTP, issue revision, verification attempts, and pending-login binding. |
| PendingAuth | `pendingauths` | Expiring password-verified login awaiting email OTP verification. |
| OtpRateLimit | `otpratelimits` | Shared MongoDB-backed OTP request-window counters. |
| Class | `classes` | Legacy class organization retained in source; its routes are not mounted by the active server. |
| Student | `students` | Additional student-profile schema retained in source; the active subject workflow references User accounts directly. |

## Field definitions

### 1. User — `users`

Account identity, role, credentials, profile, and signup verification state.

Source: [backend/models/User.js](../../backend/models/User.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `name` | String | Yes | Not declared | None declared | — | Full display name, synchronized from firstName and lastName by validation middleware. |
| `firstName` | String | Conditional (see description) | Not declared | trim | — | First/given name; required for new accounts and when separate name fields exist. |
| `lastName` | String | Conditional (see description) | Not declared | trim | — | Last/family name; required for new accounts and when separate name fields exist. |
| `email` | String | Yes | Not declared | lowercase; Unique index | — | Unique account email address; lowercased by the schema. |
| `password` | String | Yes | Not declared | Excluded from default selection | — | bcrypt password hash; pre-save middleware hashes a changed password with cost factor 10. |
| `role` | String | No | "student" | Allowed: "admin", "teacher", "student" | — | Account authorization role. |
| `subject` | String | No | Not declared | None declared | — | Optional subject text on the account; not a Subject reference. |
| `studentNumber` | String | No | "" | trim | — | Institutional student identifier; schema default is empty text. Student-account API validation requires a value. |
| `profileImage` | String | No | "" | None declared | — | Stored profile-image location. |
| `isActive` | Boolean | No | true | None declared | — | Whether the account is enabled. |
| `agreementAcceptedAt` | Date | No | Not declared | None declared | — | Recorded acceptance time for the signup agreement. |
| `emailVerificationRequired` | Boolean | No | Not declared | Excluded from default selection | — | Explicit signup-link verification requirement; has no schema default for legacy compatibility. |
| `emailVerified` | Boolean | No | Not declared | Excluded from default selection | — | Whether signup-link verification has completed; has no schema default. |
| `emailVerificationTokenHash` | String | No | Not declared | Excluded from default selection; Indexed; Sparse index | — | SHA-256 digest of the signup verification token. |
| `emailVerificationExpires` | Date | No | Not declared | Excluded from default selection | — | Signup-link token expiration time. |
| `emailVerificationSentAt` | Date | No | Not declared | Excluded from default selection | — | Time the signup verification message was last reserved/sent. |
| `lastLoginAt` | Date | No | Not declared | None declared | — | Last recorded successful login time. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"email":1}` | `{"unique":true}` |
| `{"emailVerificationTokenHash":1}` | `{"sparse":true}` |

### 2. Subject — `subjects`

Academic subjects, teacher ownership, and enrolled student accounts.

Source: [backend/models/Subject.js](../../backend/models/Subject.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `name` | String | Yes | Not declared | trim | — | Subject name; unique together with teacher. |
| `code` | String | No | Not declared | trim; uppercase | — | Uppercased subject code; unique together with teacher. Optional in schema for older data, required by the new-subject API. |
| `description` | String | No | "" | trim | — | Descriptive text. |
| `academicYear` | String | No | "" | trim | — | Academic year display value. |
| `archived` | Boolean | No | false | None declared | — | Whether the subject is archived. |
| `teacher` | ObjectId | Yes | Not declared | None declared | User | User account responsible for this record; the intended role is teacher. |
| `students` | Array<ObjectId> | No | [] (Mongoose implicit default) | None declared | User | Enrolled student User references. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"teacher":1,"name":1}` | `{"unique":true}` |
| `{"teacher":1,"code":1}` | `{"unique":true,"sparse":true}` |
| `{"students":1,"archived":1}` | `{}` |

### 3. Assessment — `assessments`

Assessment configuration, question references, schedules, lesson context, and revision data.

Source: [backend/models/Assessment.js](../../backend/models/Assessment.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `title` | String | Yes | Not declared | None declared | — | Display title. |
| `description` | String | No | Not declared | None declared | — | Descriptive text. |
| `subjectRef` | ObjectId | Yes | Not declared | Indexed | Subject | Canonical Subject reference. |
| `subject` | String | Yes | Not declared | None declared | — | Denormalized subject name; subjectRef is the canonical relationship. |
| `dueDate` | Date | No | Not declared | None declared | — | Assessment due timestamp. |
| `instructions` | String | Yes | "Read each question carefully before answering." | None declared | — | Instructions displayed to the participant. |
| `assessmentType` | String | Yes | Not declared | Allowed: "quiz", "seatwork", "assignment", "exam", "activity", "programming" | — | Academic activity category. |
| `teacher` | ObjectId | Yes | Not declared | None declared | User | User account responsible for this record; the intended role is teacher. |
| `questions` | Array<ObjectId> | No | [] (Mongoose implicit default) | None declared | Question | Ordered references to assessment questions. |
| `totalPoints` | Number | No | 0 | None declared | — | Stored total possible assessment points. |
| `status` | String | No | "draft" | Allowed: "draft", "published", "closed", "archived" | — | Current lifecycle state; allowed values are listed under constraints. |
| `isPublished` | Boolean | No | false | None declared | — | Stored publication flag. |
| `difficulty` | String | No | "medium" | Allowed: "easy", "medium", "hard" | — | Assigned difficulty level. |
| `teacherPrompt` | String | No | Not declared | None declared | — | Teacher-provided generation or customization prompt. |
| `passingMark` | Number | No | 75 | None declared | — | Stored passing-percentage setting; current submission finalization uses 75 rather than reading this field. |
| `startDate` | Date | No | Not declared | None declared | — | Opening timestamp. |
| `endDate` | Date | No | Not declared | None declared | — | Closing timestamp. |
| `durationMinutes` | Number | No | 30 | None declared | — | Configured assessment duration, in minutes. |
| `allowPreviousQuestions` | Boolean | No | true | None declared | — | Stored setting allowing navigation to previous questions. |
| `lockPreviousQuestions` | Boolean | No | false | None declared | — | Stored setting to lock previous questions. |
| `randomizeQuestions` | Boolean | No | true | None declared | — | Stored setting for question-order randomization. |
| `randomizeChoices` | Boolean | No | true | None declared | — | Stored setting for answer-choice randomization. |
| `attemptLimit` | Number | No | 1 | None declared | — | Stored attempt setting; the active submission path and unique index still allow one submission record per student/assessment. |
| `allowAnswerReview` | Boolean | No | true | None declared | — | Stored answer-review setting. |
| `generationId` | String | No | Not declared | Indexed | — | Generation identifier used to track generated assessment content. |
| `lessonSummary` | String | No | Not declared | None declared | — | Summary of the source lesson. |
| `lessonContent` | String | No | Not declared | None declared | — | Internal cleaned source lesson retained for evaluation; omitted from student assessment reads. |
| `topicsIdentified` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Topics extracted from the source lesson. |
| `keyConcepts` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Key concepts extracted from the source lesson. |
| `unsupportedRequests` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Requested items that the generation workflow identified as unsupported. |
| `aiGradingConfig.contentAccuracy` | Number | No | 40 | None declared | — | Stored content-accuracy rubric weight. |
| `aiGradingConfig.understanding` | Number | No | 30 | None declared | — | Stored understanding rubric weight. |
| `aiGradingConfig.organization` | Number | No | 20 | None declared | — | Stored organization rubric weight. |
| `aiGradingConfig.grammarClarity` | Number | No | 10 | None declared | — | Stored grammar/clarity rubric weight. |
| `feedbackRules` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Stored rules guiding feedback. |
| `learningRecommendations` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Assessment-level learning recommendations. |
| `answerKey` | Array<Embedded document> | No | [] (Mongoose implicit default) | None declared | — | Embedded assessment answer-key entries. |
| `answerKey[].question` | String | No | Not declared | None declared | — | Question text in an answer-key entry; this is not an ObjectId reference. |
| `answerKey[].answer` | String | No | Not declared | None declared | — | Answer text in an answer-key entry. |
| `answerKey[].explanation` | String | No | Not declared | None declared | — | Explanation in an answer-key entry. |
| `answerKey[]._id` | ObjectId | Generated | Generated ObjectId | Embedded identifier | — | Mongoose-generated identifier of this embedded document. |
| `originalAiVersion` | Mixed | No | Not declared | None declared | — | Flexible snapshot of the original AI-generated version. |
| `teacherModifiedVersion` | Mixed | No | Not declared | None declared | — | Flexible snapshot of a teacher-modified version. |
| `versionHistory` | Array<Embedded document> | No | [] (Mongoose implicit default) | None declared | — | Embedded assessment revision entries. |
| `versionHistory[].action` | String | No | Not declared | None declared | — | Revision action label. |
| `versionHistory[].changedBy` | ObjectId | No | Not declared | None declared | User | User who made the revision. |
| `versionHistory[].snapshot` | Mixed | No | Not declared | None declared | — | Flexible content snapshot for the revision. |
| `versionHistory[].createdAt` | Date | No | Current time (Date.now) | None declared | — | Revision timestamp; defaults to the current time. |
| `versionHistory[]._id` | ObjectId | Generated | Generated ObjectId | Embedded identifier | — | Mongoose-generated identifier of this embedded document. |
| `pdfHash` | String | No | Not declared | None declared | — | Source-content hash used with teacher in a unique sparse index. |
| `tokenUsage.prompt` | Number | No | Not declared | None declared | — | Recorded prompt token count. |
| `tokenUsage.completion` | Number | No | Not declared | None declared | — | Recorded output token count. |
| `tokenUsage.total` | Number | No | Not declared | None declared | — | Recorded total token count. |
| `publishedAt` | Date | No | Not declared | None declared | — | Publication timestamp. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"subjectRef":1}` | `{}` |
| `{"generationId":1}` | `{}` |
| `{"teacher":1,"pdfHash":1}` | `{"unique":true,"sparse":true}` |
| `{"teacher":1,"status":1,"updatedAt":-1,"_id":-1}` | `{}` |
| `{"subjectRef":1,"status":1,"publishedAt":-1}` | `{}` |

### 4. Question — `questions`

Assessment questions, expected answers, point values, rubrics, and programming metadata.

Source: [backend/models/Question.js](../../backend/models/Question.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `teacher` | ObjectId | Yes | Not declared | None declared | User | User account responsible for this record; the intended role is teacher. |
| `assessment` | ObjectId | No | Not declared | None declared | Assessment | Related Assessment document. |
| `type` | String | Yes | Not declared | Allowed: "multiple_choice", "true_false", "identification", "essay", "coding" | — | Question format. |
| `text` | String | Yes | Not declared | None declared | — | Question prompt text. |
| `choices` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Available answer choices. |
| `answerKey` | String | No | Not declared | None declared | — | Expected answer used for scoring. |
| `acceptableAnswers` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Additional accepted answer strings. |
| `explanation` | String | No | Not declared | None declared | — | Explanation supporting the answer. |
| `suggestedAnswer` | String | No | Not declared | None declared | — | Reference response for evaluation or teacher review. |
| `sourceEvidence` | String | No | Not declared | None declared | — | Lesson excerpt or evidence supporting this question. |
| `order` | Number | No | 0 | None declared | — | Question ordering value. |
| `points` | Number | No | 1 | None declared | — | Maximum points assigned to the question. |
| `subject` | String | No | Not declared | None declared | — | Subject display text or association; see reference/type for its actual representation. |
| `topic` | String | No | Not declared | None declared | — | Topic label. |
| `rubric` | Mixed | No | Not declared | None declared | — | Flexible rubric structure; its internal properties are not fixed by this schema. |
| `programming.language` | String | No | "" | Allowed: "Java", "Python", "JavaScript", "C++", "C#", "" | — | Configured programming language or empty text. |
| `programming.allowedLanguages` | Array<String> | No | ["Java","Python","JavaScript","C++","C#"] | None declared | — | Stored language options; array items have no enum validator. |
| `programming.starterCode` | String | No | Not declared | None declared | — | Initial code supplied to a student. |
| `programming.expectedOutput` | String | No | Not declared | None declared | — | Reference output for teacher review. |
| `programming.sampleInput` | String | No | Not declared | None declared | — | Example input. |
| `programming.sampleOutput` | String | No | Not declared | None declared | — | Example output. |
| `programming.timeLimitSeconds` | Number | No | 2 | None declared | — | Stored execution-time setting in seconds; current implementation does not execute submitted code. |
| `difficulty` | String | No | "medium" | Allowed: "easy", "medium", "hard" | — | Assigned difficulty level. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

None declared beyond the MongoDB primary `_id` index.

### 5. AssessmentSession — `assessmentsessions`

Server-side assessment clock for a student, separate from a submitted answer record.

Source: [backend/models/AssessmentSession.js](../../backend/models/AssessmentSession.js). Automatic timestamps: disabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `assessment` | ObjectId | Yes | Not declared | None declared | Assessment | Related Assessment document. |
| `student` | ObjectId | Yes | Not declared | None declared | User | Student User account associated with this record. |
| `startedAt` | Date | Yes | Not declared | None declared | — | Server-side assessment start timestamp. |
| `expiresAt` | Date | Yes | Not declared | None declared | — | Server-side assessment deadline; this field does not have a TTL index. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"assessment":1,"student":1}` | `{"unique":true}` |

### 6. Submission — `submissions`

Student answers, grading state, final results, teacher changes, and processing leases.

Source: [backend/models/Submission.js](../../backend/models/Submission.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `assessment` | ObjectId | Yes | Not declared | None declared | Assessment | Related Assessment document. |
| `student` | ObjectId | Yes | Not declared | None declared | User | Student User account associated with this record. |
| `answers` | Array<Embedded document> | No | [] (Mongoose implicit default) | None declared | — | Embedded answer snapshots; individual answer items have no _id. |
| `answers[].question` | ObjectId | No | Not declared | None declared | Question | Related Question document. |
| `answers[].questionType` | String | No | Not declared | Allowed: "multiple_choice", "true_false", "identification", "essay", "coding" | — | Saved question format. |
| `answers[].questionText` | String | No | Not declared | None declared | — | Question-text snapshot taken for the result. |
| `answers[].correctAnswer` | String | No | Not declared | None declared | — | Saved correct answer; essay snapshots use empty text in the submission service. |
| `answers[].pointsPossible` | Number | No | 0 | None declared | — | Possible points for this answer snapshot. |
| `answers[].answer` | String | No | Not declared | None declared | — | Student response text. |
| `answers[].score` | Number | No | null | None declared | — | Answer score; null represents an ungraded answer. |
| `answers[].isCorrect` | Boolean | No | Not declared | None declared | — | Whether the submitted answer was marked correct. |
| `answers[].feedback` | String | No | Not declared | None declared | — | Feedback text for this answer. |
| `answers[].teacherFeedback` | String | No | Not declared | None declared | — | Teacher comments for this answer. |
| `answers[].aiScore` | Number | No | Not declared | None declared | — | AI score stored separately from the final teacher-adjusted result. |
| `answers[].aiStatus` | String | No | "not_applicable" | Allowed: "not_applicable", "graded", "local_fallback", "processing", "pending_review", "failed", "teacher_reviewed" | — | Answer-level AI or teacher-review state. |
| `answers[].aiError` | String | No | Not declared | None declared | — | Internal grading-error information. |
| `answers[].finalScore` | Number | No | Not declared | None declared | — | Final score after grading or teacher review. |
| `answers[].rubricBreakdown` | Mixed | No | Not declared | None declared | — | Flexible per-criterion grading result. |
| `answers[].strengths` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Identified strengths. |
| `answers[].weaknesses` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Identified weaknesses. |
| `answers[].missingOrIncorrectConcepts` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Concepts missing or incorrectly expressed in the answer. |
| `answers[].suggestions` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Answer-specific improvement guidance. |
| `answers[].plagiarismReport.similarityPercentage` | Number | No | 0 | None declared | — | Local word-set overlap percentage with another response; not proof of plagiarism. |
| `answers[].plagiarismReport.matchingStudent` | ObjectId | No | Not declared | None declared | User | Other student User account with the highest detected overlap. |
| `answers[].plagiarismReport.matchingStudentName` | String | No | Not declared | None declared | — | Saved display name of the matching student. |
| `answers[].plagiarismReport.highlightedText` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Detected matching phrases. |
| `answers[].plagiarismReport.status` | String | No | "Low Risk" | Allowed: "Low Risk", "Medium Risk", "High Risk" | — | Heuristic similarity-risk category. |
| `answers[].aiContentReport.probability` | String | No | "Low" | Allowed: "Low", "Medium", "High" | — | Heuristic AI-writing category; not a verified authorship probability. |
| `answers[].aiContentReport.confidencePercentage` | Number | No | 0 | None declared | — | Writing-pattern heuristic score represented as a percentage. |
| `answers[].aiContentReport.reasoning` | String | No | Not declared | None declared | — | Explanation of the writing-pattern indicator. |
| `answers[].aiContentReport.writingPatternAnalysis` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Recorded writing-pattern observations. |
| `answers[].codeLanguage` | String | No | Not declared | None declared | — | Submitted programming language. |
| `answers[].codeSubmission` | String | No | Not declared | None declared | — | Saved submitted source code. |
| `answers[].sampleInput` | String | No | Not declared | None declared | — | Saved sample input. |
| `answers[].expectedOutput` | String | No | Not declared | None declared | — | Saved expected output. |
| `supportingDocument` | String | No | Not declared | None declared | — | Stored supporting-upload location. |
| `score` | Number | No | 0 | None declared | — | Submission score; the grading workflow may explicitly store null while evaluation is incomplete. |
| `percentage` | Number | No | 0 | None declared | — | Submission percentage; may be null while evaluation is incomplete. |
| `aiScore` | Number | No | 0 | None declared | — | AI score stored separately from the final teacher-adjusted result. |
| `aiPercentage` | Number | No | 0 | None declared | — | AI percentage stored separately from the final result. |
| `aiGradingStatus` | String | No | "not_required" | Allowed: "not_required", "completed", "partial_fallback", "processing", "pending_review" | — | Aggregate essay-grading state. |
| `finalScore` | Number | No | 0 | None declared | — | Final submission points; may be null while evaluation is incomplete. |
| `finalPercentage` | Number | No | 0 | None declared | — | Final percentage; may be null while evaluation is incomplete. |
| `status` | String | No | "pending" | Allowed: "pending", "submitted", "graded" | — | Current lifecycle state; allowed values are listed under constraints. |
| `teacherOverrideScore` | Number | No | Not declared | None declared | — | Submission-level score assigned by a teacher override. |
| `attemptNumber` | Number | No | 1 | None declared | — | Stored attempt number; current submission creation uses one. |
| `questionSequence` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Saved ordered question identifiers, represented as strings. |
| `startedAt` | Date | No | Not declared | None declared | — | Time participation or the assessment clock began. |
| `timeExpired` | Boolean | No | false | None declared | — | Whether submission timing was recorded as expired. |
| `overrideReason` | String | No | Not declared | None declared | — | Reason recorded for a teacher score change. |
| `teacherComments` | String | No | Not declared | None declared | — | Submission-level teacher comments. |
| `modifiedBy` | ObjectId | No | Not declared | None declared | User | User responsible for the recorded modification. |
| `gradedBy` | ObjectId | No | Not declared | None declared | User | User recorded as grading/reviewing the submission. |
| `totalPossiblePoints` | Number | No | 0 | None declared | — | Total possible points for the saved answer set. |
| `gradedPointsEarned` | Number | No | null | None declared | — | Points earned on graded answers; can be null when no answer is graded. |
| `gradedPossiblePoints` | Number | No | 0 | None declared | — | Possible points represented by the graded answers. |
| `gradedQuestionCount` | Number | No | 0 | None declared | — | Number of evaluated questions. |
| `pendingQuestionCount` | Number | No | 0 | None declared | — | Number of questions still awaiting evaluation. |
| `passStatus` | String | No | "not_applicable" | Allowed: "passed", "failed", "not_applicable" | — | Pass/fail result or not_applicable while a final result is unavailable. |
| `submittedAt` | Date | No | Not declared | None declared | — | Submission timestamp. |
| `modifiedAt` | Date | No | Not declared | None declared | — | Recorded teacher-modification timestamp. |
| `gradedAt` | Date | No | Not declared | None declared | — | Final grading timestamp. |
| `gradingLeaseUntil` | Date | No | Not declared | None declared | — | Expiration of the submission-grading processing claim. |
| `gradingLeaseOwner` | String | No | Not declared | None declared | — | Identifier of the processor holding the grading claim. |
| `overallFeedback.status` | String | No | Not declared | Allowed: "processing", "completed", "failed" | — | Overall-feedback generation state. |
| `overallFeedback.inputHash` | String | No | Not declared | None declared | — | Fingerprint of feedback input used to identify matching generation input. |
| `overallFeedback.summary` | String | No | Not declared | None declared | — | Summary text. |
| `overallFeedback.strengths` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Identified strengths. |
| `overallFeedback.weaknesses` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Identified weaknesses. |
| `overallFeedback.recommendations` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Learning or improvement recommendations. |
| `overallFeedback.generatedAt` | Date | No | Not declared | None declared | — | Overall-feedback generation timestamp. |
| `overallFeedback.leaseUntil` | Date | No | Not declared | None declared | — | Expiration time of a background-processing claim. |
| `overallFeedback.leaseOwner` | String | No | Not declared | None declared | — | Identifier of the background processor holding the claim. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"assessment":1,"student":1}` | `{"unique":true}` |
| `{"student":1,"status":1,"assessment":1}` | `{}` |

### 7. Feedback — `feedbacks`

Saved strengths, weaknesses, recommendations, and summary associated with a submission.

Source: [backend/models/Feedback.js](../../backend/models/Feedback.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `submission` | ObjectId | Yes | Not declared | None declared | Submission | Related Submission document. |
| `student` | ObjectId | Yes | Not declared | None declared | User | Student User account associated with this record. |
| `assessment` | ObjectId | Yes | Not declared | None declared | Assessment | Related Assessment document. |
| `strengths` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Identified strengths. |
| `weaknesses` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Identified weaknesses. |
| `recommendations` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Learning or improvement recommendations. |
| `summary` | String | No | Not declared | None declared | — | Summary text. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"submission":1}` | `{}` |
| `{"student":1,"createdAt":-1}` | `{}` |

### 8. QuizGame — `quizgames`

Teacher-managed quiz-game configuration, question references, and scoring settings.

Source: [backend/models/QuizGame.js](../../backend/models/QuizGame.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `title` | String | Yes | Not declared | None declared | — | Display title. |
| `description` | String | No | Not declared | None declared | — | Descriptive text. |
| `teacher` | ObjectId | Yes | Not declared | None declared | User | User account responsible for this record; the intended role is teacher. |
| `subjectRef` | ObjectId | Yes | Not declared | Indexed | Subject | Canonical Subject reference. |
| `subject` | String | Yes | Not declared | None declared | — | Subject display text or association; see reference/type for its actual representation. |
| `topic` | String | No | Not declared | None declared | — | Topic label. |
| `instructions` | String | No | "Answer each multiple-choice question as quickly and accurately as you can." | None declared | — | Instructions displayed to the participant. |
| `questions` | Array<ObjectId> | No | [] (Mongoose implicit default) | None declared | QuizGameQuestion | References to QuizGameQuestion records. |
| `timePerQuestion` | Number | No | 15 | None declared | — | Configured question duration in seconds. |
| `randomizeQuestions` | Boolean | No | true | None declared | — | Stored setting for question-order randomization. |
| `randomizeChoices` | Boolean | No | true | None declared | — | Stored setting for answer-choice randomization. |
| `enablePoints` | Boolean | No | true | None declared | — | Whether points are enabled in game configuration. |
| `enableStreak` | Boolean | No | true | None declared | — | Whether streak bonuses are enabled. |
| `showCorrectAnswer` | Boolean | No | true | None declared | — | Whether correct answers are shown in game configuration. |
| `showLeaderboard` | Boolean | No | true | None declared | — | Whether the leaderboard is shown in game configuration. |
| `allowReplay` | Boolean | No | true | None declared | — | Stored replay setting; the database still enforces one attempt record per student/game. |
| `scoring.correctPoints` | Number | No | 100 | None declared | — | Base points for a correct response. |
| `scoring.speedBonusWithin5` | Number | No | 50 | None declared | — | Bonus for a response within five seconds. |
| `scoring.speedBonusWithin10` | Number | No | 25 | None declared | — | Bonus for a response within ten seconds. |
| `scoring.streakBonus2` | Number | No | 20 | None declared | — | Configured two-answer streak bonus. |
| `scoring.streakBonus3` | Number | No | 50 | None declared | — | Configured three-answer streak bonus. |
| `scoring.streakBonus5` | Number | No | 100 | None declared | — | Configured five-answer streak bonus. |
| `status` | String | No | "draft" | Allowed: "draft", "active", "completed", "archived" | — | Current lifecycle state; allowed values are listed under constraints. |
| `publishedAt` | Date | No | Not declared | None declared | — | Publication timestamp. |
| `closedAt` | Date | No | Not declared | None declared | — | Game closure timestamp. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"subjectRef":1}` | `{}` |
| `{"teacher":1,"updatedAt":-1}` | `{}` |
| `{"subjectRef":1,"status":1,"publishedAt":-1}` | `{}` |

### 9. QuizGameQuestion — `quizgamequestions`

Multiple-choice game question with exactly four embedded choices.

Source: [backend/models/QuizGameQuestion.js](../../backend/models/QuizGameQuestion.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `questionText` | String | Yes | Not declared | None declared | — | Game question prompt. |
| `choices` | Array<Embedded document> | No | [] (Mongoose implicit default) | Exactly 4 items (custom validator) | — | Four embedded answer choices; each choice receives an ObjectId. |
| `choices[].label` | String | Yes | Not declared | Allowed: "A", "B", "C", "D" | — | Choice label A, B, C, or D. |
| `choices[].value` | String | Yes | Not declared | None declared | — | Choice text. |
| `choices[]._id` | ObjectId | Generated | Generated ObjectId | Embedded identifier | — | Mongoose-generated identifier of this embedded document. |
| `correctChoiceId` | ObjectId | No | Not declared | None declared | — | Identifier of a choice embedded in this question; no Mongoose ref is declared. |
| `correctAnswer` | String | Yes | Not declared | Allowed: "A", "B", "C", "D" | — | Correct choice label A, B, C, or D. |
| `subject` | String | No | Not declared | None declared | — | Subject display text or association; see reference/type for its actual representation. |
| `createdBy` | ObjectId | Yes | Not declared | None declared | User | User account that created the question. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

None declared beyond the MongoDB primary `_id` index.

### 10. QuizGameAttempt — `quizgameattempts`

Student game participation, answer snapshots, scores, timing, and completion state.

Source: [backend/models/QuizGameAttempt.js](../../backend/models/QuizGameAttempt.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `quizGame` | ObjectId | Yes | Not declared | None declared | QuizGame | Related QuizGame document. |
| `student` | ObjectId | Yes | Not declared | None declared | User | Student User account associated with this record. |
| `answers` | Array<Embedded document> | No | [] (Mongoose implicit default) | None declared | — | Embedded submitted game answers; individual items have no _id. |
| `answers[].questionId` | ObjectId | Yes | Not declared | None declared | QuizGameQuestion | Related QuizGameQuestion record. |
| `answers[].selectedChoiceId` | ObjectId | No | Not declared | None declared | — | Selected embedded choice identifier; no Mongoose ref is declared. |
| `answers[].selectedAnswer` | String | No | Not declared | None declared | — | Saved selected-answer text. |
| `answers[].correctChoiceId` | ObjectId | No | Not declared | None declared | — | Saved correct embedded choice identifier; no Mongoose ref is declared. |
| `answers[].correctAnswer` | String | No | Not declared | None declared | — | Saved correct-answer text or label. |
| `answers[].isCorrect` | Boolean | No | false | None declared | — | Whether the submitted answer was marked correct. |
| `answers[].pointsEarned` | Number | No | 0 | None declared | — | Points earned for this response. |
| `answers[].timeTaken` | Number | No | 0 | None declared | — | Recorded time spent answering the question, in seconds. |
| `score` | Number | No | 0 | None declared | — | Total game points. |
| `correctAnswers` | Number | No | 0 | None declared | — | Number of correct answers. |
| `incorrectAnswers` | Number | No | 0 | None declared | — | Number of incorrect answers. |
| `unansweredQuestions` | Number | No | 0 | None declared | — | Number of unanswered questions. |
| `accuracy` | Number | No | 0 | None declared | — | Recorded answer-accuracy percentage. |
| `bestStreak` | Number | No | 0 | None declared | — | Longest recorded correct-answer streak. |
| `completionTime` | Number | No | 0 | None declared | — | Recorded total completion time in seconds. |
| `rank` | Number | No | Not declared | None declared | — | Recorded leaderboard position. |
| `status` | String | No | "in_progress" | Allowed: "in_progress", "completed" | — | Current lifecycle state; allowed values are listed under constraints. |
| `questionSequence` | Array<String> | No | [] (Mongoose implicit default) | None declared | — | Saved ordered question identifiers, represented as strings. |
| `startedAt` | Date | No | Current time (Date.now) | None declared | — | Time participation or the assessment clock began. |
| `completedAt` | Date | No | Not declared | None declared | — | Completion timestamp. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"quizGame":1,"student":1}` | `{"unique":true}` |
| `{"student":1,"completedAt":-1,"createdAt":-1}` | `{}` |

### 11. Notification — `notifications`

Student notification content, linked records, read status, and duplicate-event key.

Source: [backend/models/Notification.js](../../backend/models/Notification.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `student` | ObjectId | Yes | Not declared | None declared | User | Student User account associated with this record. |
| `subject` | ObjectId | No | Not declared | None declared | Subject | Related Subject record. |
| `assessment` | ObjectId | No | Not declared | None declared | Assessment | Related Assessment document. |
| `submission` | ObjectId | No | Not declared | None declared | Submission | Related Submission document. |
| `quizGame` | ObjectId | No | Not declared | None declared | QuizGame | Related QuizGame document. |
| `eventKey` | String | No | Not declared | None declared | — | Event identifier used to deduplicate notifications per student when the value is a string. |
| `action` | String | No | Not declared | None declared | — | Optional event/action label. |
| `title` | String | Yes | Not declared | None declared | — | Display title. |
| `message` | String | Yes | Not declared | None declared | — | Message body. |
| `type` | String | No | "assessments" | Allowed: "subjects", "assessments", "seatworks", "assignments", "exams", "quiz_games", "grades", "feedback", "announcements", "learning_recommendations" | — | Notification category. |
| `isRead` | Boolean | No | false | None declared | — | Whether the student has read this notification. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"student":1,"createdAt":-1}` | `{}` |
| `{"student":1,"isRead":1}` | `{}` |
| `{"student":1,"eventKey":1}` | `{"unique":true,"partialFilterExpression":{"eventKey":{"$type":"string"}}}` |

### 12. Announcement — `announcements`

Teacher announcement content and subject/student audience.

Source: [backend/models/Announcement.js](../../backend/models/Announcement.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `teacher` | ObjectId | Yes | Not declared | None declared | User | User account responsible for this record; the intended role is teacher. |
| `subject` | ObjectId | No | Not declared | None declared | Subject | Optional Subject audience reference. |
| `students` | Array<ObjectId> | No | [] (Mongoose implicit default) | None declared | User | Recipient student User references. |
| `title` | String | Yes | Not declared | None declared | — | Display title. |
| `message` | String | Yes | Not declared | None declared | — | Message body. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

None declared beyond the MongoDB primary `_id` index.

### 13. Report — `reports`

Metadata and server file path of an exported PDF or Excel report.

Source: [backend/models/Report.js](../../backend/models/Report.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `teacher` | ObjectId | Yes | Not declared | None declared | User | User account responsible for this record; the intended role is teacher. |
| `subject` | ObjectId | No | Not declared | None declared | Subject | Related Subject record. |
| `student` | ObjectId | No | Not declared | None declared | User | Student User account associated with this record. |
| `type` | String | Yes | Not declared | Allowed: "pdf", "excel" | — | Export format. |
| `fileName` | String | No | Not declared | None declared | — | Generated report file name. |
| `filePath` | String | No | Not declared | None declared | — | Server-side report location. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

None declared beyond the MongoDB primary `_id` index.

### 14. AuditLog — `auditlogs`

Recorded actions, actor, affected module, descriptive details, and IP address.

Source: [backend/models/AuditLog.js](../../backend/models/AuditLog.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `actor` | ObjectId | No | Not declared | None declared | User | User associated with the recorded action. |
| `action` | String | Yes | Not declared | None declared | — | Action identifier. |
| `module` | String | No | Not declared | None declared | — | Application module label. |
| `details` | String | No | Not declared | None declared | — | Action details. |
| `ipAddress` | String | No | Not declared | None declared | — | Recorded request IP address. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"createdAt":-1}` | `{}` |
| `{"action":1,"createdAt":-1}` | `{}` |

### 15. Otp — `otps`

Expiring hashed OTP, issue revision, verification attempts, and pending-login binding.

Source: [backend/models/Otp.js](../../backend/models/Otp.js). Automatic timestamps: disabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `_id` | String | MongoDB identifier | Not declared | Primary identifier / unique MongoDB index | — | Service-generated deterministic user/purpose identifier; String, not ObjectId. |
| `user` | ObjectId | Yes | Not declared | None declared | — | Logical User identifier; no Mongoose ref option is declared. |
| `purpose` | String | Yes | Not declared | None declared | — | OTP operation label; no enum is declared in the schema. |
| `codeHash` | String | No | Not declared | None declared | — | HMAC-SHA256 digest of the OTP binding; plaintext code is not stored here. |
| `revision` | String | Yes | Not declared | None declared | — | Issuance revision used to protect replacement codes from older requests. |
| `pendingId` | String | Yes | Not declared | None declared | — | Logical PendingAuth identifier; no Mongoose ref option is declared. |
| `attempts` | Number | No | 0 | None declared | — | Reserved verification-attempt count. |
| `expiresAt` | Date | Yes | Not declared | None declared | — | OTP expiration; TTL cleanup index is declared. |
| `lastSentAt` | Date | Yes | Not declared | None declared | — | Last issuance time used for send cooldown. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"expiresAt":1}` | `{"expireAfterSeconds":0}` |

### 16. PendingAuth — `pendingauths`

Expiring password-verified login awaiting email OTP verification.

Source: [backend/models/PendingAuth.js](../../backend/models/PendingAuth.js). Automatic timestamps: disabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `_id` | String | MongoDB identifier | Not declared | Primary identifier / unique MongoDB index | — | Service-generated pending JWT identifier (jti); String, not ObjectId. |
| `user` | ObjectId | Yes | Not declared | None declared | — | Logical User identifier; no Mongoose ref option is declared. |
| `expiresAt` | Date | Yes | Not declared | None declared | — | Pending login expiration; TTL cleanup index is declared. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"expiresAt":1}` | `{"expireAfterSeconds":0}` |

### 17. OtpRateLimit — `otpratelimits`

Shared MongoDB-backed OTP request-window counters.

Source: [backend/models/OtpRateLimit.js](../../backend/models/OtpRateLimit.js). Automatic timestamps: disabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `_id` | String | MongoDB identifier | Not declared | Primary identifier / unique MongoDB index | — | Rate-limit key identifying a user/IP request window; String, not ObjectId. |
| `hits` | Number | No | Not declared | None declared | — | Number of requests counted in the window. |
| `expiresAt` | Date | No | Not declared | None declared | — | Request-window expiration; TTL cleanup index is declared. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

| Key fields / direction | Options |
| --- | --- |
| `{"expiresAt":1}` | `{"expireAfterSeconds":0}` |

### 18. Class — `classes`

Legacy class organization retained in source; its routes are not mounted by the active server.

Source: [backend/models/Class.js](../../backend/models/Class.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `className` | String | Yes | Not declared | None declared | — | Legacy class name. |
| `subject` | String | Yes | Not declared | None declared | — | Legacy subject-name text. |
| `schoolYear` | String | Yes | Not declared | None declared | — | Legacy school-year text. |
| `teacher` | ObjectId | Yes | Not declared | None declared | User | User account responsible for this record; the intended role is teacher. |
| `students` | Array<ObjectId> | No | [] (Mongoose implicit default) | None declared | User | User account identifiers for the student audience or enrollment list. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

None declared beyond the MongoDB primary `_id` index.

### 19. Student — `students`

Additional student-profile schema retained in source; the active subject workflow references User accounts directly.

Source: [backend/models/Student.js](../../backend/models/Student.js). Automatic timestamps: enabled.

| Field | Type | Required | Default | Constraints / transformations | Reference | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `user` | ObjectId | Yes | Not declared | None declared | User | Related student-role User account. |
| `gradeLevel` | String | No | Not declared | None declared | — | Student grade-level text. |
| `section` | String | No | Not declared | None declared | — | Student section text. |
| `guardianName` | String | No | Not declared | None declared | — | Guardian display name. |
| `_id` | ObjectId | MongoDB identifier | Generated ObjectId | Primary identifier / unique MongoDB index | — | Primary identifier of the document. |
| `createdAt` | Date | No | Managed timestamp | None declared | — | Record creation timestamp managed by Mongoose. |
| `updatedAt` | Date | No | Managed timestamp | None declared | — | Record update timestamp managed by Mongoose. |
| `__v` | Number | Managed | 0 on initial insertion | None declared | — | Mongoose document version key. |

**Declared secondary indexes**

None declared beyond the MongoDB primary `_id` index.

## Relationship summary

| Parent / target | Referencing field | Cardinality / enforcement |
| --- | --- | --- |
| User (teacher) | Subject.teacher | One teacher to many subjects; required reference |
| User (student) | Subject.students[] | A subject lists many students; a student can appear in multiple subjects |
| Subject | Assessment.subjectRef | One subject to many assessments; required reference |
| User (teacher) | Assessment.teacher | One teacher to many assessments; required reference |
| Assessment / Question | Assessment.questions[] and Question.assessment | Question membership is stored in both directions; Question.assessment is optional in the schema |
| Assessment + User (student) | AssessmentSession.assessment + student | At most one session per assessment/student pair, enforced by a unique compound index |
| Assessment + User (student) | Submission.assessment + student | At most one submission record per assessment/student pair, enforced by a unique compound index |
| Submission | Feedback.submission | Reference is required but not unique; schema permits multiple feedback records per submission |
| Subject / User (teacher) | QuizGame.subjectRef / teacher | Many games may reference the same subject and teacher |
| QuizGameQuestion | QuizGame.questions[] | Game contains references to questions; exclusive ownership is not enforced by the schema |
| QuizGame + User (student) | QuizGameAttempt.quizGame + student | At most one stored attempt record per game/student pair, enforced by a unique compound index |
| User (student) | Notification.student | One student to many notifications |
| User | Otp.user / PendingAuth.user | Logical ObjectId links; no Mongoose ref option is declared |
| PendingAuth | Otp.pendingId | Logical String link; no Mongoose ref option is declared |

No cascade-delete rule is declared by these schemas. Relationship targets, role restrictions, and deletion behavior depend on controllers/services; ObjectId references alone do not enforce existence or role.

## Constraints and implementation notes

1. `User.email` has a unique index. `studentNumber` is not declared unique and has no fixed length.
2. New users require separate first and last names. Legacy accounts can omit them until the name-field condition applies. Public signup writes the email-verification flags explicitly; those flags have no schema defaults.
3. `Subject` declares compound uniqueness for `(teacher, name)` and sparse compound uniqueness for `(teacher, code)`. The latter is not a partial index specifically filtering for a populated code.
4. `Assessment` declares sparse compound uniqueness for `(teacher, pdfHash)`. Sparse compound indexing must not be described as uniqueness only when pdfHash exists: a document with teacher present can participate in that index.
5. `Notification` declares unique `(student, eventKey)` only for documents whose eventKey is a string, through a partial filter.
6. Allowed enum values come directly from the schema. Labels such as passingMark, attemptLimit, allowReplay, and timeLimitSeconds describe stored configuration, not proof that every related behavior is implemented.
7. Active submission creation prevents a second submission. The stored attemptLimit field does not remove the unique assessment/student constraint. Quiz-game replay likewise does not create independent attempt-history records under the current unique index.
8. Submission finalization currently uses a 75 percent pass threshold rather than the Assessment.passingMark value. Pending essay totals may be explicitly null despite zero schema defaults on aggregate score fields.
9. Coding metadata is stored, but the inspected submission service saves code for teacher review rather than executing it. Similarity and AI-content report values are heuristic indicators.
10. Otp, PendingAuth, and OtpRateLimit declare TTL indexes on expiresAt with expireAfterSeconds: 0. AssessmentSession.expiresAt has no declared TTL index.
11. OTP timing and attempt limits are service/configuration rules, not min/max or enum validators on these fields: five-minute OTP lifetime, maximum five attempts, 60-second send cooldown, and 15-minute pending-login lifetime.
12. `Class` is a legacy model used by retained controller/migration/seed code; its router is not mounted by the active server. `Student` is a retained additional profile schema; active academic student references target User. These models are included for source completeness, not as evidence of a live populated collection.
13. `Announcement` and `Report` are used by active notification/report controllers. Report records describe export files; report.type allows pdf or excel, with Excel files generated as XLSX.

## Copy-ready documentation paragraph

The GradeSense AI data dictionary defines the structure and meaning of data declared in the application’s MongoDB schemas. It identifies each collection, field name, data type, required-field rule, default value, allowed value, index constraint, reference, and purpose. The principal academic data comprises users, subjects, assessments, questions, assessment sessions, submissions, feedback, quiz games, notifications, announcements, reports, and audit logs. Separate authentication schemas store expiring OTP data, pending logins, and request-limit counters. Embedded answer and choice structures are documented using dotted paths. The dictionary also distinguishes schema constraints from application rules and identifies legacy schemas retained in the codebase.
