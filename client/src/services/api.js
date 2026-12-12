function configuredApiRoot(value, production) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return null;
    const pathname = url.pathname.replace(/\/+$/, "");
    if (pathname && pathname !== "/api") return null;
    const hostname = url.hostname.replace(/\.$/, "");
    if (production && /^(?:localhost|.*\.localhost|127\..*|0\.0\.0\.0|\[::1\]|\[::\])$/.test(hostname)) return null;
    if (url.protocol === "https:" || (!production && url.protocol === "http:")) return url.origin;
  } catch {
    // Missing or malformed configuration is reported when a request is made.
  }
  return null;
}

const configuredUrl = import.meta.env.VITE_API_URL?.trim();
export const API_ROOT = configuredApiRoot(
  configuredUrl || (import.meta.env.DEV ? "http://localhost:5000/api" : ""),
  import.meta.env.PROD,
);
const API_URL = API_ROOT ? `${API_ROOT}/api` : null;

const endpointNotFound = "API endpoint not found. Check the API URL and deployed backend version.";
const backendUnavailable = "The API is unavailable. Check your connection and try again.";

async function authNetworkError(cause) {
  if (globalThis.location?.origin && globalThis.location.origin !== API_ROOT) {
    // A failed cross-origin fetch can mean a network failure or a blocked preflight.
    const healthUrl = `${API_URL}/health`;
    const probe = { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(4000) };
    try {
      await fetch(healthUrl, { ...probe, headers: { "Content-Type": "application/json" } });
    } catch {
      const response = await fetch(healthUrl, { ...probe, mode: "no-cors" }).catch(() => null);
      if (response?.type === "opaque") {
        return Object.assign(new Error("The browser could not read the API response. Check the backend CORS settings for this site.", { cause }), { code: "API_CORS_BLOCKED" });
      }
    }
  }
  return Object.assign(new Error(backendUnavailable, { cause }), { code: "API_UNAVAILABLE" });
}

function token() {
  return localStorage.getItem("gradesense_token");
}

const pendingReads = new Map();

function request(path, options = {}) {
  if ((options.method || "GET") !== "GET" || options.signal) return performRequest(path, options);
  // Share only active identical reads. No persistent cache or stale mutation data.
  const key = `${token() || "anonymous"}:${path}`;
  if (pendingReads.has(key)) return pendingReads.get(key);
  const pending = performRequest(path, options);
  pendingReads.set(key, pending);
  pending.then(() => pendingReads.delete(key), () => pendingReads.delete(key));
  return pending;
}

async function performRequest(path, options = {}) {
  if (!API_URL) {
    throw Object.assign(new Error("The API URL is missing or invalid. Check the site's VITE_API_URL setting."), { code: "API_CONFIG_INVALID" });
  }
  const isAuth = path.startsWith("/auth/");
  const isForm = options.body instanceof FormData;
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      ...options.headers
    }
  }).catch(async (error) => {
    if (isAuth && error instanceof TypeError) throw await authNetworkError(error);
    throw error;
  });

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  if (isAuth && (response.status === 404 || (response.ok && contentType.includes("text/html")))) {
    throw Object.assign(new Error(endpointNotFound), { status: response.status, code: "API_ENDPOINT_NOT_FOUND" });
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const emailFailure = typeof error?.code === "string" && error.code.startsWith("EMAIL_");
    const unavailable = isAuth && response.status >= 500 && !emailFailure;
    throw Object.assign(new Error(unavailable ? backendUnavailable : error?.message || "Request failed"), {
      status: response.status,
      code: unavailable ? "API_UNAVAILABLE" : error?.code,
      submissionId: error?.submissionId,
      retryAfter: error?.retryAfter || Number(response.headers.get("Retry-After")) || 0,
    });
  }

  if (isJson) return response.json();
  if (isAuth) throw Object.assign(new Error("The API returned an unexpected response."), { code: "API_RESPONSE_INVALID" });
  return response.blob();
}

function reportQuery(params) {
  const query = new URLSearchParams({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  Object.entries(params || {}).forEach(([key, value]) => { if (value !== "" && value != null) query.set(key, value); });
  return query;
}

function gradebookPath(subjectId, studentId) {
  return `/reports/subjects/${encodeURIComponent(subjectId)}/gradebook${studentId ? `/students/${encodeURIComponent(studentId)}` : ""}`;
}

export const api = {
  me: () => request("/auth/me"),
  logout: () => request("/auth/logout", { method: "POST", signal: AbortSignal.timeout(15000) }),
  teacherDashboard: () => request("/assessments/dashboard"),
  login: (data) => request("/auth/login", { method: "POST", body: JSON.stringify(data), signal: AbortSignal.timeout(30000) }),
  sendRegistrationOtp: (pendingToken) => request("/auth/otp/send", { method: "POST", headers: { Authorization: `Bearer ${pendingToken}` }, signal: AbortSignal.timeout(30000) }),
  verifyRegistrationOtp: (pendingToken, code) => request("/auth/otp/verify", { method: "POST", headers: { Authorization: `Bearer ${pendingToken}` }, body: JSON.stringify({ code }), signal: AbortSignal.timeout(30000) }),
  register: (data) => request("/auth/register", { method: "POST", body: JSON.stringify(data), signal: AbortSignal.timeout(45000) }),
  verifyEmail: (token) => request("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }), signal: AbortSignal.timeout(30000) }),
  resendVerification: (email) => request("/auth/resend-verification", { method: "POST", body: JSON.stringify({ email }), signal: AbortSignal.timeout(30000) }),
  updateProfile: (data) => request("/auth/profile", { method: "PUT", body: JSON.stringify(data) }),
  changePassword: (data) => request("/auth/password", { method: "PUT", body: JSON.stringify(data) }),
  updateProfileImage: (file) => {
    const formData = new FormData();
    formData.append("profileImage", file);
    return request("/auth/profile-image", { method: "PUT", body: formData });
  },
  removeProfileImage: () => request("/auth/profile-image", { method: "DELETE" }),
  subjectDashboard: () => request("/subjects"),
  subjectDetails: (id) => request(`/subjects/${id}`),
  createDashboardSubject: (data) => request("/subjects", { method: "POST", body: JSON.stringify(data) }),
  updateDashboardSubject: (id, data) => request(`/subjects/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  archiveDashboardSubject: (id) => request(`/subjects/${id}/archive`, { method: "PATCH" }),
  deleteDashboardSubject: (id) => request(`/subjects/${id}`, { method: "DELETE" }),
  addStudentToSubject: (subjectId, studentId) => request(`/subjects/${subjectId}/students`, { method: "POST", body: JSON.stringify({ studentId }) }),
  removeStudentFromSubject: (subjectId, studentId) => request(`/subjects/${subjectId}/students/${studentId}`, { method: "DELETE" }),
  teacherStudents: () => request("/subjects/students"),
  assessments: (params = {}) => request(`/assessments?${new URLSearchParams(params)}`),
  createAssessment: (data) => request("/assessments", { method: "POST", body: JSON.stringify(data) }),
  assessment: (id) => request(`/assessments/${id}`),
  updateAssessment: (id, data) => request(`/assessments/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteAssessment: (id) => request(`/assessments/${id}`, { method: "DELETE" }),
  publishSummary: (id) => request(`/assessments/${id}/publish-summary`),
  reopenAssessment: (id, data) => request(`/assessments/${id}/reopen`, { method: "POST", body: JSON.stringify(data) }),
  publishAssessment: (id) => request(`/assessments/${id}/publish`, { method: "POST" }),
  restoreOriginalAssessment: (id) => request(`/assessments/${id}/restore-original`, { method: "POST" }),
  assessmentVersions: (id) => request(`/assessments/${id}/versions`),
  assessmentSubmissionStatus: (id) => request(`/assessments/${id}/submission-status`),
  questions: () => request("/questions"),
  createQuestion: (data) => request("/questions", { method: "POST", body: JSON.stringify(data) }),
  updateQuestion: (id, data) => request(`/questions/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteQuestion: (id) => request(`/questions/${id}`, { method: "DELETE" }),
  duplicateQuestion: (id) => request(`/questions/${id}/duplicate`, { method: "POST" }),
  regenerateQuestion: (id) => request(`/questions/${id}/regenerate`, { method: "POST" }),
  reorderQuestions: (assessmentId, orderedQuestionIds) => request(`/questions/assessment/${assessmentId}/reorder`, { method: "PATCH", body: JSON.stringify({ orderedQuestionIds }) }),
  submissions: (assessmentId = "") => request(`/submissions${assessmentId ? `?assessmentId=${assessmentId}` : ""}`),
  submission: (id) => request(`/submissions/${id}`),
  retryOverallFeedback: (id) => request(`/submissions/${encodeURIComponent(id)}/overall-feedback/retry`, { method: "POST" }),
  analytics: (filters) => request(filters ? `/assessments/analytics?${reportQuery({ ...filters, view: "detail" })}` : "/assessments/analytics"),
  generateQuiz: (formData) => request("/ai/generate-quiz", { method: "POST", body: formData }),
  studentDashboard: () => request("/student/dashboard"),
  studentAssessments: () => request("/student/assessments?view=summary"),
  studentAssessment: (id) => request(`/student/assessments/${encodeURIComponent(id)}`),
  assessmentInstructions: (id) => request(`/student/assessments/${encodeURIComponent(id)}?view=instructions`),
  startAssessment: (id) => request(`/student/assessments/${encodeURIComponent(id)}/start`, { method: "POST" }),
  assessmentAttempt: (id, attemptId) => request(`/student/assessments/${encodeURIComponent(id)}/attempt${attemptId ? `?attemptId=${encodeURIComponent(attemptId)}` : ""}`, { signal: AbortSignal.timeout(15000) }),
  saveAssessmentDraft: (id, data) => request(`/student/assessments/${encodeURIComponent(id)}/attempt/draft`, { method: "PUT", body: JSON.stringify(data), signal: AbortSignal.timeout(15000) }),
  recordAssessmentViolation: (id, data) => request(`/student/assessments/${encodeURIComponent(id)}/attempt/violations`, { method: "POST", keepalive: true, body: JSON.stringify(data), signal: AbortSignal.timeout(15000) }),
  studentHistory: (params) => request(params ? `/student/history?${reportQuery({ ...params, view: "report" })}` : "/student/history"),
  submitAssessment: (id, formData) => request(`/submissions/${id}`, { method: "POST", body: formData }),
  overrideSubmission: (id, data) => request(`/submissions/${id}/override`, { method: "PATCH", body: JSON.stringify(data) }),
  overrideSubmissionAnswer: (id, questionId, data) => request(`/submissions/${id}/answers/${questionId}/override`, { method: "PATCH", body: JSON.stringify(data) }),
  adminDashboard: () => request("/admin/dashboard"),
  users: () => request("/admin/users"),
  createUser: (data) => request("/admin/users", { method: "POST", body: JSON.stringify(data) }),
  updateUser: (id, data) => request(`/admin/users/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteUser: (id) => request(`/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
  auditLogs: () => request("/admin/audit-logs"),
  monitoring: () => request("/admin/monitoring"),
  pdfReport: (assessmentId) => request(`/reports/pdf?${new URLSearchParams({ assessmentId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}`),
  excelReport: (assessmentId) => request(`/reports/excel?${new URLSearchParams({ assessmentId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}`),
  gradebook: (subjectId, studentId, params) => request(`${gradebookPath(subjectId, studentId)}${params ? `?${reportQuery(params)}` : ""}`),
  gradebookExport: (subjectId, studentId, format, params) => request(`${gradebookPath(subjectId, studentId)}/export/${format}?${reportQuery(params)}`),
  gradeReports: (params) => request(`/reports/grades?${reportQuery(params)}`),
  gradeReportsExport: (params, format) => request(`/reports/grades/${format}?${reportQuery(params)}`),
  gradeReportSubmission: (id) => request(`/reports/grades/submissions/${encodeURIComponent(id)}`),
  notifications: (type = "") => request(`/notifications${type ? `?type=${type}` : ""}`),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: "PATCH" }),
  markAllNotificationsRead: () => request("/notifications/read-all", { method: "PATCH" }),
  markNotificationsRead: (ids) => request("/notifications/read-all", { method: "PATCH", body: JSON.stringify({ ids }) }),
  sendAnnouncement: (data) => request("/notifications/announcements", { method: "POST", body: JSON.stringify(data) }),
  quizGameTeacherDashboard: () => request("/quiz-games/teacher"),
  createQuizGame: (data) => request("/quiz-games", { method: "POST", body: JSON.stringify(data) }),
  quizGame: (id) => request(`/quiz-games/${id}`),
  updateQuizGame: (id, data) => request(`/quiz-games/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteQuizGame: (id) => request(`/quiz-games/${id}`, { method: "DELETE" }),
  publishQuizGame: (id) => request(`/quiz-games/${id}/publish`, { method: "POST" }),
  closeQuizGame: (id) => request(`/quiz-games/${id}/close`, { method: "PATCH" }),
  archiveQuizGame: (id) => request(`/quiz-games/${id}/archive`, { method: "PATCH" }),
  addQuizGameQuestion: (id, data) => request(`/quiz-games/${id}/questions`, { method: "POST", body: JSON.stringify(data) }),
  updateQuizGameQuestion: (id, questionId, data) => request(`/quiz-games/${id}/questions/${questionId}`, { method: "PUT", body: JSON.stringify(data) }),
  reorderQuizGameQuestions: (id, orderedQuestionIds) => request(`/quiz-games/${id}/questions/reorder`, { method: "PATCH", body: JSON.stringify({ orderedQuestionIds }) }),
  removeQuizGameQuestion: (id, questionId) => request(`/quiz-games/${id}/questions/${questionId}`, { method: "DELETE" }),
  quizGameStudentDashboard: () => request("/quiz-games/student"),
  quizGameStudentResult: (id) => request(`/quiz-games/${encodeURIComponent(id)}/my-result`),
  startQuizGame: (id) => request(`/quiz-games/${id}/start`, { method: "POST" }),
  answerQuizGameQuestion: (attemptId, data) => request(`/quiz-games/attempts/${attemptId}/answers`, { method: "POST", body: JSON.stringify(data) }),
  advanceQuizGameQuestion: (attemptId, questionId) => request(`/quiz-games/attempts/${attemptId}/next`, { method: "POST", body: JSON.stringify({ questionId }) }),
  submitQuizGameAttempt: (attemptId, data) => request(`/quiz-games/attempts/${attemptId}/submit`, { method: "POST", body: JSON.stringify(data) }),
  quizGameLeaderboard: (id) => request(`/quiz-games/${id}/leaderboard`),
  quizGameTeacherLeaderboard: (id) => request(`/quiz-games/${encodeURIComponent(id)}/teacher-leaderboard`),
  quizGameResults: (id) => request(`/quiz-games/${id}/results`),
  quizGameAttemptDetail: (attemptId) => request(`/quiz-games/attempts/${attemptId}`)
};

export function mediaUrl(filePath) {
  if (!filePath) return "";
  if (/^https?:\/\//i.test(filePath)) return filePath;
  return API_ROOT ? `${API_ROOT}${filePath}` : "";
}

export function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
