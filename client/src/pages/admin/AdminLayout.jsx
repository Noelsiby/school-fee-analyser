import AppShell from '../../components/shell/AppShell';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../../hooks/useApi';

// The admin menu, grouped so things are easy to find.
// AI Assistant (/admin/assistant) is built but switched off: add it back here and set ANTHROPIC_API_KEY to use it.
const SECTIONS = [
  { items: [{ path: '/admin/dashboard', label: 'Dashboard', icon: '📊' }] },
  {
    title: 'Every day',
    items: [
      { path: '/admin/attendance', label: 'Attendance', icon: '✅' },
      { path: '/admin/messages',   label: 'Messages to parents', icon: '📢' },
      { path: '/admin/timetable',  label: 'Timetable', icon: '🗓️' },
    ],
  },
  {
    title: 'Exams & results',
    items: [
      { path: '/admin/exams',         label: 'Exams', icon: '📝' },
      { path: '/admin/grading',       label: 'Grading', icon: '🏅' },
      { path: '/admin/at-risk',       label: 'At-risk students', icon: '⚠️' },
      { path: '/admin/quick-answers', label: 'Quick Answers', icon: '🔎' },
    ],
  },
  {
    title: 'School setup',
    items: [
      { path: '/admin/classes',  label: 'Classes', icon: '🏛️' },
      { path: '/admin/students', label: 'Students', icon: '👦' },
      { path: '/admin/teachers', label: 'Teachers', icon: '👩‍🏫' },
      { path: '/admin/subjects', label: 'Subjects', icon: '📚' },
      { path: '/admin/school',   label: 'School details', icon: '🏫' },
    ],
  },
  {
    title: 'Parents & app',
    items: [
      { path: '/admin/student-app', label: 'Student App', icon: '📱' },
      { path: '/admin/study-bot',   label: 'Study helper', icon: '🤖' },
      { path: '/admin/photo-day',   label: 'Photo day', icon: '📷' },
    ],
  },
];

// "+ New" in the top bar: the things the office starts most often
const QUICK_NEW = [
  { icon: '📝', label: 'New exam', to: '/admin/exams?new=1' },
  { icon: '👦', label: 'New student', to: '/admin/students?new=1' },
  { icon: '📢', label: 'Message to parents', to: '/admin/messages' },
  { icon: '✅', label: 'Take attendance', to: '/admin/attendance' },
  { icon: '🏛️', label: 'New class', to: '/admin/classes?new=1' },
];

export default function AdminLayout() {
  const { apiCall } = useApi();
  const navigate = useNavigate();
  // A brand-new school (no classes or subjects yet) starts with the setup guide
  useEffect(() => {
    apiCall('/api/admin/setup').then((s) => { if (s?.needed) navigate('/setup', { replace: true }); }).catch(() => {});
  }, [apiCall, navigate]);
  return <AppShell role="Admin" roleLabel="Administrator" sections={SECTIONS} quickNew={QUICK_NEW} />;
}
