require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const healthRouter = require('./routes/health');
const authRouter   = require('./routes/auth');
const adminRouter  = require('./routes/admin');
const notificationsRouter = require('./routes/notifications');
const subjectTeacherRouter = require('./routes/subjectTeacher');
const classTeacherRouter = require('./routes/classTeacher');
const publicRouter       = require('./routes/public');
const studentsRouter     = require('./routes/students');

// Initialize cron jobs
require('./cron');

const app = express();
const PORT = process.env.PORT || 5000;

// ── Middleware ─────────────────────────────────────────────────
const cookieParser = require('cookie-parser');
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Clear "database can't be reached" message instead of "Internal server error" when the DB is down
const dbStatus = require('./lib/dbStatus');
dbStatus.start();
app.use('/api', dbStatus.friendlyWhenDown);

// CORS setup
const allowedOrigins = process.env.NODE_ENV === 'production' 
  ? [process.env.CLIENT_URL || '*'] 
  : ['http://localhost:5173', 'http://localhost:8081']; // 8081 = Student App preview (Expo web)

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

// ── Static: uploaded files (profile pictures, etc.) ───────────────
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ── API Routes ─────────────────────────────────────────────────
app.use('/api', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/subject-teacher', subjectTeacherRouter);
app.use('/api/class-teacher', classTeacherRouter);
app.use('/api/public', publicRouter);
app.use('/api/students', studentsRouter);
app.use('/api/analysis', require('./routes/analysis'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/timetable', require('./routes/timetable'));
app.use('/api/app', require('./routes/app'));
app.use('/api/search', require('./routes/search')); // search box on every page (Ctrl+K)
app.use('/api/todo', require('./routes/todo'));
app.use('/api/tuition', require('./routes/tuition')); // head of tuition's own area     // "What to do next" on each dashboard

// ── Production: serve built React app ──────────────────────────
// In production, Express serves the Vite build output as static files.
// Any route that is NOT /api/* falls back to index.html so that
// React Router handles client-side navigation (including direct URL access).
if (process.env.NODE_ENV === 'production') {
  const clientDistPath = path.join(__dirname, '..', 'client', 'dist');

  app.use(express.static(clientDistPath));

  // React Router fallback — must come AFTER all API routes
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// ── Start ──────────────────────────────────────────────────────
// Load the admin's grading scale before taking requests (falls back to the default).
const { loadGradeScale } = require('./lib/grades');
const { backfillSnapshots } = require('./lib/snapshots');
const startupPrisma = require('./lib/prisma'); // the shared client (never disconnected)
loadGradeScale(startupPrisma)
  // Results of exams finalized before the Performance Analyser existed
  .then(() => backfillSnapshots(startupPrisma))
  // Saved results that still list a subject deleted after finalizing get taken again
  .then(() => require('./lib/snapshots').refreshStaleSnapshots(startupPrisma))
  // Running exams missing subjects that were added to a class later get them now
  .then(() => require('./lib/examSubjects').addMissingExamSubjects(startupPrisma))
  .catch((e) => console.error('[startup]', e.message))
  .finally(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[server] Running on http://0.0.0.0:${PORT} (${process.env.NODE_ENV || 'development'})`);
    });
    // Finish any database update the build had to skip (database was full during the deploy)
    if (process.env.NODE_ENV === 'production') require('./scripts/migrate').inBackground();
    // Tuition: the monthly fee reminder, on the day the head of tuition picks
    require('./lib/tuitionFees').startReminderJob(startupPrisma);
  });
