const prisma = require('../lib/prisma');
const { getSchool, saveSchool } = require('../lib/school');

// Public: the web app and report cards read the school's details before anyone logs in.
exports.getSchool = async (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json(await getSchool(prisma));
};

// Admin: change them.
exports.updateSchool = async (req, res) => {
  try {
    const school = await saveSchool(prisma, req.body || {});
    await prisma.auditLog.create({
      data: { tableName: 'app_settings', recordId: 'school_profile', action: 'UPDATE', changedById: req.user.userId, newValue: { ...school, logo: school.logo ? '(picture)' : null } },
    }).catch((e) => console.error('[school] audit', e.message));
    res.json(school);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
};

// ── First-time setup guide ────────────────────────────────────
// A brand-new school (no classes or no subjects yet, and not skipped) is guided through setup
// when its admin first logs in. A school that already runs (like Matha) never sees it.
const SETUP_KEY = 'school_setup';

exports.getSetup = async (req, res) => {
  try {
    const [flag, profile, classes, subjects, teachers, students] = await Promise.all([
      prisma.appSetting.findUnique({ where: { key: SETUP_KEY } }),
      prisma.appSetting.findUnique({ where: { key: 'school_profile' } }),
      prisma.class.count(), prisma.subject.count(),
      prisma.user.count({ where: { roles: { hasSome: ['ClassTeacher', 'SubjectTeacher'] } } }),
      prisma.student.count(),
    ]);
    const done = !!flag?.value?.done;
    res.json({ needed: !done && (classes === 0 || subjects === 0), done, steps: { school: !!profile && !profile.value?.unconfigured, classes, subjects, teachers, students } });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

exports.finishSetup = async (req, res) => {
  try {
    const value = { done: true, at: new Date().toISOString() };
    await prisma.appSetting.upsert({ where: { key: SETUP_KEY }, create: { key: SETUP_KEY, value }, update: { value } });
    res.json({ done: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
