import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth, getRolePath } from './contexts/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';

import LoginPage              from './pages/LoginPage';
import RoleSwitcherPage       from './pages/RoleSwitcherPage';
import PublicResults          from './pages/public/PublicResults';
import AppDownloadPage        from './pages/public/AppDownloadPage';

// Admin module
import AdminLayout            from './pages/admin/AdminLayout';
import DashboardHome          from './pages/admin/DashboardHome';
import ClassesPage            from './pages/admin/ClassesPage';
import ClassDetailPage        from './pages/admin/ClassDetailPage';
import TeachersPage           from './pages/admin/TeachersPage';
import SubjectsPage           from './pages/admin/SubjectsPage';
import GradingPage            from './pages/admin/GradingPage';
import SchoolDetailsPage      from './pages/admin/SchoolDetailsPage';
import SetupWizardPage        from './pages/admin/SetupWizardPage';
import MessagesPage           from './pages/admin/MessagesPage';
import AssistantPage          from './pages/admin/AssistantPage';
import AnalyserPage           from './pages/analysis/AnalyserPage';
import QuickAnswersPage       from './pages/admin/QuickAnswersPage';
import AtRiskPage             from './pages/admin/AtRiskPage';
import AttendancePage         from './pages/attendance/AttendancePage';
import TimetablePage          from './pages/timetable/TimetablePage';
import StudentAppPage         from './pages/admin/StudentAppPage';
import StudyBotPage           from './pages/admin/StudyBotPage';
import PhotoDayPage           from './pages/admin/PhotoDayPage';
import StudentsPage           from './pages/admin/StudentsPage';
import ExamsPage              from './pages/admin/ExamsPage';
import ExamResultsPage        from './pages/admin/ExamResultsPage';
import StudentProfilePage     from './pages/students/StudentProfilePage';

// Class Teacher module
import ClassTeacherLayout     from './pages/class-teacher/ClassTeacherLayout';
import ClassTeacherDashboard  from './pages/class-teacher/ClassTeacherDashboard';
import ExamReviewPage         from './pages/class-teacher/ExamReviewPage';
import SubjectTeacherLayout   from './pages/subject-teacher/SubjectTeacherLayout';
import SubjectTeacherDashboard from './pages/subject-teacher/SubjectTeacherDashboard';
import MarksEntryPage         from './pages/subject-teacher/MarksEntryPage';
import SubjectMarksPage       from './pages/subject-teacher/SubjectMarksPage';
import ClassExamsPage         from './pages/class-teacher/ClassExamsPage';
import MyClassPage            from './pages/class-teacher/MyClassPage';
import MyTimetablePage        from './pages/timetable/MyTimetablePage';
import TuitionLayout          from './pages/tuition/TuitionLayout';
import TuitionDashboard       from './pages/tuition/TuitionDashboard';
import TuitionStudentsPage    from './pages/tuition/TuitionStudentsPage';
import TuitionClassesPage     from './pages/tuition/TuitionClassesPage';
import TuitionTeachersPage    from './pages/tuition/TuitionTeachersPage';
import TuitionFeesPage        from './pages/tuition/TuitionFeesPage';
import TuitionMessagesPage    from './pages/tuition/TuitionMessagesPage';
import TuitionResultsPage     from './pages/tuition/TuitionResultsPage';
import TuitionStudentReport   from './pages/tuition/TuitionStudentReport';
import TuitionFeeReportPage   from './pages/tuition/TuitionFeeReportPage';

// Root redirect: if logged in → go to active role's dashboard; else → /login
// Exception: if accessed via a results.<school domain> address, serve PublicResults directly
// so the browser URL stays put with no redirect.
function RootRedirect() {
  const { isAuthenticated, activeRole } = useAuth();

  // Hostname-based shortcut for the results subdomain.
  // window.location.hostname is 'localhost' in development, so this is production-safe.
  if (window.location.hostname.startsWith('results.')) {
    return <PublicResults />;
  }

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (activeRole)        return <Navigate to={getRolePath(activeRole)} replace />;
  return <Navigate to="/role-select" replace />;
}

function AppRoutes() {
  return (
    <Routes>
      {/* ── Public ─────────────────────────────────────────── */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/results" element={<PublicResults />} />
      <Route path="/app" element={<AppDownloadPage />} />

      {/* ── Role Selector ──────────────────────────────────── */}
      <Route
        path="/role-select"
        element={
          <ProtectedRoute>
            <RoleSwitcherPage />
          </ProtectedRoute>
        }
      />

      {/* ── First-time setup for a new school (full page, no menu) ── */}
      <Route path="/setup" element={<ProtectedRoute allowedRoles={['Admin']}><SetupWizardPage /></ProtectedRoute>} />

      {/* ── Admin module (nested routes) ───────────────────── */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={['Admin']}>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard"    element={<DashboardHome />} />
        <Route path="classes"      element={<ClassesPage />} />
        <Route path="classes/:id"  element={<ClassDetailPage />} />
        <Route path="teachers"     element={<TeachersPage />} />
        <Route path="subjects"     element={<SubjectsPage />} />
        <Route path="grading"      element={<GradingPage />} />
        <Route path="school"       element={<SchoolDetailsPage />} />
        <Route path="quick-answers" element={<QuickAnswersPage />} />
        <Route path="attendance"   element={<AttendancePage role="admin" />} />
        <Route path="timetable"    element={<TimetablePage />} />
        <Route path="at-risk"      element={<AtRiskPage />} />
        <Route path="student-app"  element={<StudentAppPage />} />
        <Route path="study-bot"    element={<StudyBotPage />} />
        <Route path="photo-day"    element={<PhotoDayPage />} />
        <Route path="messages"     element={<MessagesPage />} />
        <Route path="assistant"    element={<AssistantPage />} />
        <Route path="students"     element={<StudentsPage />} />
        <Route path="exams"        element={<ExamsPage />} />
        <Route path="exams/:id/results" element={<ExamResultsPage />} />
        <Route path="students/:id" element={<StudentProfilePage />} />
      </Route>

      {/* ── Class Teacher ───────────────────────────────────── */}
      <Route
        path="/class-teacher"
        element={
          <ProtectedRoute allowedRoles={['ClassTeacher']}>
            <ClassTeacherLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<ClassTeacherDashboard />} />
        <Route path="my-class" element={<MyClassPage />} />
        <Route path="exams" element={<ClassExamsPage />} />
        <Route path="timetable" element={<MyTimetablePage attendancePath="/class-teacher/attendance" />} />
        <Route path="exams/:id/review" element={<ExamReviewPage />} />
        <Route path="analyser" element={<AnalyserPage role="class-teacher" />} />
        <Route path="attendance" element={<AttendancePage role="class-teacher" />} />
        <Route path="students/:id" element={<StudentProfilePage />} />
      </Route>

      {/* ── Subject Teacher ─────────────────────────────────── */}
      <Route
        path="/subject-teacher"
        element={
          <ProtectedRoute allowedRoles={['SubjectTeacher']}>
            <SubjectTeacherLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<SubjectTeacherDashboard />} />
        <Route path="marks" element={<SubjectMarksPage />} />
        <Route path="timetable" element={<MyTimetablePage attendancePath="/subject-teacher/attendance" />} />
        <Route path="exams/:examId/subjects/:subjectId/marks" element={<MarksEntryPage />} />
        <Route path="analyser" element={<AnalyserPage role="subject-teacher" />} />
        <Route path="attendance" element={<AttendancePage role="subject-teacher" />} />
      </Route>

      {/* ── Tuition (head of tuition only; the admin has no access) ── */}
      <Route
        path="/tuition"
        element={
          <ProtectedRoute allowedRoles={['TuitionHead']}>
            <TuitionLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<TuitionDashboard />} />
        <Route path="students"  element={<TuitionStudentsPage />} />
        <Route path="classes"   element={<TuitionClassesPage />} />
        <Route path="teachers"  element={<TuitionTeachersPage />} />
        <Route path="fees"      element={<TuitionFeesPage />} />
        <Route path="messages"  element={<TuitionMessagesPage />} />
        <Route path="results"   element={<TuitionResultsPage />} />
        <Route path="fee-report" element={<TuitionFeeReportPage />} />
        <Route path="students/:id" element={<TuitionStudentReport />} />
      </Route>

      {/* ── Root + catch-all ────────────────────────────────────── */}
      <Route path="/" element={<RootRedirect />} />
      <Route path="*" element={
        <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', minHeight:'100vh', gap:16 }}>
          <p style={{ fontSize:'4rem' }}>404</p>
          <p style={{ fontSize:'1.25rem', color:'#64748b' }}>Page not found</p>
          <button style={{ padding:'10px 24px', background:'#1e3a8a', color:'white', border:'none', borderRadius:8, cursor:'pointer' }} onClick={() => window.history.back()}>Go Back</button>
        </div>
      } />
    </Routes>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
