const router   = require('express').Router();
const ctrl     = require('../controllers/adminController');
const { authenticate, authorize } = require('../middleware/auth');
const { uploadProfile, uploadCSV } = require('../middleware/upload');

// All admin routes require authentication + Admin role
router.use(authenticate, authorize('Admin'));

// ── Stats ────────────────────────────────────────────────────
router.get('/stats', ctrl.getStats);

// Database size for the dashboard storage meter. DB_STORAGE_LIMIT_MB = the plan's storage, if set in Render.
router.get('/storage', async (req, res) => {
  try {
    const s = await require('../lib/dbStatus').storage();
    const limitMb = Number(process.env.DB_STORAGE_LIMIT_MB) || null;
    res.json({ ...s, limitBytes: limitMb ? limitMb * 1024 * 1024 : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Classes ──────────────────────────────────────────────────
router.get   ('/classes',                          ctrl.getClasses);
router.post  ('/classes',                          ctrl.createClass);
router.put   ('/classes/:id',                      ctrl.updateClass);
router.delete('/classes/:id',                      ctrl.deleteClass);
router.get   ('/classes/:id',                      ctrl.getClassDetail);
router.put   ('/classes/:id/assign-class-teacher', ctrl.assignClassTeacher);
router.post  ('/classes/:id/renumber-rolls',       ctrl.renumberRolls);

// ── Subjects ─────────────────────────────────────────────────
router.get   ('/subjects',     ctrl.getSubjects);
router.post  ('/subjects',     ctrl.createSubject);
router.post  ('/subjects/copy', ctrl.copySubjects);
router.put   ('/subjects/group', ctrl.updateSubjectGroup);
router.put   ('/subjects/:id', ctrl.updateSubject);
router.delete('/subjects/:id', ctrl.deleteSubject);

// ── Grading scale ────────────────────────────────────────────
router.put('/grade-scale', require('../controllers/gradeScaleController').updateGradeScale);

// ── Teachers ─────────────────────────────────────────────────
// Returns ALL teaching-role users (ClassTeacher + SubjectTeacher) for dropdowns
router.get   ('/teachers',     ctrl.getTeachers);
router.post  ('/teachers',     uploadProfile.single('profilePic'), ctrl.createTeacher);
router.put   ('/teachers/:id', uploadProfile.single('profilePic'), ctrl.updateTeacher);
router.delete('/teachers/:id', ctrl.deleteTeacher);

// ── Teacher-Subject Assignments ───────────────────────────────
router.get   ('/teacher-assignments',     ctrl.getAssignments);
router.post  ('/teacher-assignments',     ctrl.createAssignment);
router.delete('/teacher-assignments/:id', ctrl.deleteAssignment);

// ── Students ─────────────────────────────────────────────────
router.get   ('/students',              ctrl.getStudents);
router.post  ('/students',              ctrl.createStudent);
router.put   ('/students/:id',          ctrl.updateStudent);
router.delete('/students/:id',          ctrl.deleteStudent);
router.post  ('/students/bulk-import',  uploadCSV.single('csv'), ctrl.bulkImportStudents);

// ── Exams (Phase 1) ──────────────────────────────────────────
router.get   ('/exams',                      ctrl.getExams);
router.post  ('/exams',                      ctrl.createExam);
router.put   ('/exams/:id',                  ctrl.updateExam);
router.post  ('/exams/:id/subject-config',   ctrl.configExamSubjects);
router.put   ('/exams/:id/max-marks',        ctrl.adminUpdateMaxMarks);
router.get   ('/exams/:id/subjects',         ctrl.examSubjectsOverview);
router.delete('/exams/:id/subjects/:subjectId', ctrl.removeExamSubject);
router.post('/exams/:id/subjects/remove-everywhere', ctrl.removeExamSubjectEverywhere);
router.post  ('/exams/:id/classes',          ctrl.addExamClass);
router.delete('/exams/:id/classes/:classId', ctrl.removeExamClass);
router.put   ('/exams/:id/publish',          ctrl.publishExam);
router.delete('/exams/:id',                  ctrl.deleteExam);

// Get final compiled results for an exam
router.get('/exams/:id/results', ctrl.getExamResults);

// Admin corrects one student's marks (any time, even after the class teacher finalized)
router.get('/exams/:id/students/:studentId/marks', ctrl.getStudentMarks);
router.put('/exams/:id/students/:studentId/marks', ctrl.updateStudentMarks);

// The school's own details (name, logo, address, phones, academic year)
router.put('/school', require('../controllers/schoolController').updateSchool);
// First-time setup guide for a new school
router.get('/setup', require('../controllers/schoolController').getSetup);
router.put('/setup/done', require('../controllers/schoolController').finishSetup);

// Unlock a finalized exam
router.put('/exams/:id/unlock', ctrl.unlockExam);
// Send one class's marks back to its class teacher for review
router.put('/exams/:id/classes/:classId/send-back', ctrl.sendBackClass);

// Export exam results as CSV
router.get('/exams/:id/export', ctrl.exportExamResults);

// Export exam results as Excel
router.get('/exams/:id/export/excel', ctrl.exportExamResultsExcel);

// Export exam results as Word
router.get('/exams/:id/export/word', ctrl.exportExamResultsWord);

// Publish results to public portal
router.put('/exams/:id/publish-results', ctrl.publishPublicResults);
router.put('/exams/:id/unpublish-results', ctrl.unpublishPublicResults);

// ── WhatsApp results to parents ──────────────────────────────
const wa = require('../controllers/whatsappController');
router.get ('/whatsapp/status',  wa.getStatus);
router.post('/whatsapp/send',    wa.send);
router.post('/whatsapp/refresh', wa.refresh);

// ── AI assistant (admin questions about results) ─────────────
const assistant = require('../controllers/assistantController');
router.get ('/assistant/status', assistant.status);
router.post('/assistant',        assistant.ask);

// ── Student App: families, invites, PIN reset ────────────────
const appAdmin = require('../controllers/appAdminController');
router.get ('/app/families',              appAdmin.families);
router.put ('/app/settings',              appAdmin.saveSettings);
router.post('/app/invites',               appAdmin.invite);
router.post('/app/families/:phone/reset', appAdmin.reset);

// ── Study helper ("Bob") of the Student App ──────────────────
const studyBot = require('../controllers/botController');
router.get ('/study-bot',                studyBot.adminGet);
router.put ('/study-bot',                studyBot.adminSave);
router.post('/study-bot/test',           studyBot.adminTest);
router.put ('/study-bot/syllabus',       studyBot.adminSyllabus);
router.get ('/study-bot/reports',        studyBot.adminReports);
router.put ('/study-bot/reports/:id',    studyBot.adminResolve);

// ── School notices to parents (WhatsApp) ─────────────────────
const notices = require('../controllers/noticeController');
router.get ('/notices',             notices.list);
router.post('/notices/recipients',  notices.recipients);
router.post('/notices',             notices.create);
router.get ('/notices/:id',         notices.get);
router.post('/notices/:id/retry',   notices.retry);
router.post('/notices/:id/refresh', notices.refresh);

module.exports = router;
