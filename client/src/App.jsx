import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import DashboardLayout from "./layouts/DashboardLayout";
import Login from "./pages/auth/Login";
import AdminDashboard from "./pages/admin/AdminDashboard";
import UserManagement from "./pages/admin/UserManagement";
import AuditLogs from "./pages/admin/AuditLogs";
import TeacherDashboard from "./pages/teacher/TeacherDashboard";
import Analytics from "./pages/teacher/Analytics";
import Assessments from "./pages/teacher/Assessments";
import AIGenerator from "./pages/teacher/AIGenerator";
import TeacherQuizGame from "./pages/teacher/TeacherQuizGame";
import Submissions from "./pages/teacher/Submissions";
import GradeReports from "./pages/teacher/GradeReports";
import Announcements from "./pages/teacher/Announcements";
import Subjects from "./pages/teacher/Subjects";
import StudentDashboard from "./pages/student/StudentDashboard";
import StudentAssessments from "./pages/student/StudentAssessments";
import StudentQuizGames from "./pages/student/StudentQuizGames";
import GradeHistory from "./pages/student/GradeHistory";
import MySubjects from "./pages/student/MySubjects";
import DataPrivacyNotice from "./components/DataPrivacyNotice";
import ProfileSettings from "./pages/teacher/ProfileSettings";
import { notificationTarget } from "./services/notificationTarget";

function Dashboard() {
  const { user } = useAuth();
  const [destination, setDestination] = useState(null);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [verificationLink, setVerificationLink] = useState(() => window.location.hash.startsWith("#verify-email") ? window.location.hash : "");

  useEffect(() => {
    const checkVerificationLink = () => setVerificationLink(window.location.hash.startsWith("#verify-email") ? window.location.hash : "");
    window.addEventListener("hashchange", checkVerificationLink);
    return () => window.removeEventListener("hashchange", checkVerificationLink);
  }, []);

  function navigateFromNotification(notification) {
    const { page, ...context } = notificationTarget(notification);
    navigate(page, { ...context, notificationKey: `${notification._id}:${Date.now()}` });
  }

  function navigate(page, context = {}) {
    setDestination({ ...context, page, userId: user.id });
  }

  function openSubmissions(assessmentId = "") {
    navigate("Submissions", { assessmentId });
  }

  useEffect(() => {
    if (!user) {
      setDestination(null);
      return;
    }
    setShowPrivacy(["teacher", "student"].includes(user.role) && !sessionStorage.getItem(`privacy_seen_${user.id}`));
  }, [user]);

  if (!user || verificationLink) return <Login key={verificationLink || "auth"} onVerificationReturn={() => setVerificationLink("")} />;

  const currentDestination = destination && destination.userId === user.id ? destination : {};
  const {
    page: active = "Dashboard", subjectId = "", subjectName = "", assessmentId = "", submissionId,
    gameId, results, notificationKey,
  } = currentDestination;

  const pages = {
    admin: {
      Dashboard: <AdminDashboard />,
      Users: <UserManagement />,
      "Audit Logs": <AuditLogs />,
      Settings: <ProfileSettings />,
    },
    teacher: {
      Dashboard: <TeacherDashboard onNavigate={navigate} />,
      Subjects: <Subjects onNavigate={navigate} onCreateAssessment={(id) => navigate("Assessments", { subjectId: id })} onViewSubmissions={openSubmissions} />,
      Assessments: <Assessments initialSubjectId={subjectId} onViewSubmissions={openSubmissions} />,
      "AI Quiz Generator": <AIGenerator key={subjectId} initialSubjectId={subjectId} />,
      "Quiz Game": <TeacherQuizGame onExit={() => navigate("Dashboard")} />,
      Analytics: <Analytics onViewSubmissions={openSubmissions} />,
      Submissions: <Submissions assessmentId={assessmentId} onClearAssessment={() => openSubmissions()} />,
      "Grade Reports": <GradeReports key={subjectId} initialSubjectId={subjectId} />,
      Announcements: <Announcements />,
      Settings: <ProfileSettings />,
    },
    student: {
      Dashboard: <StudentDashboard onNavigate={navigate} />,
      "My Subjects": <MySubjects key={notificationKey || "subjects"} initialSubjectId={subjectId} onNavigate={navigate} />,
      "My Assessments": <StudentAssessments key={notificationKey || `assessments:${subjectId}:${assessmentId}`} initialAssessmentId={assessmentId} initialSubjectId={subjectId} subjectName={subjectName} />,
      "Quiz Games": <StudentQuizGames key={notificationKey || `games:${subjectId}`} initialGameId={gameId} initialView={results ? "complete" : "dashboard"} initialSubjectId={subjectId} subjectName={subjectName} />,
      "Grades & Feedback": <GradeHistory key={notificationKey || "grades"} initialSubmissionId={submissionId} initialAssessmentId={assessmentId} />,
      Leaderboard: <StudentQuizGames initialView="leaderboard" />,
      Settings: <ProfileSettings />,
    }
  };

  return (
    <DashboardLayout active={active} setActive={navigate} onNotificationNavigate={navigateFromNotification}>
      {showPrivacy && (
        <DataPrivacyNotice
          role={user.role}
          onClose={() => {
            sessionStorage.setItem(`privacy_seen_${user.id}`, "true");
            setShowPrivacy(false);
          }}
        />
      )}
      {pages[user.role]?.[active] || <p role="status">This destination is unavailable for your account.</p>}
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Dashboard />
    </AuthProvider>
  );
}
