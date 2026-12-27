/**
 * botController.js — the study helper ("Bob") of the Student App, and the admin side of it.
 * Parent side: settings, ask, report. Admin side: settings, syllabus, "looks wrong" reports.
 * Nothing about a child is sent to the AI except class, board, subject names and (optionally)
 * the weaker subjects with percentages.
 */
const prisma = require('../lib/prisma');
const bot = require('../lib/studyBot');
const att = require('../lib/attendance');
const { getSchool } = require('../lib/school');
const { focusFor } = require('./appController');

const fail = (res, err) => { console.error('[bot]', err); res.status(500).json({ error: 'Something went wrong. Please try again.' }); };
// "Class 3 A" and "Class 3 B" share one syllabus: take the section off ("10-A" → "10"; "LKG" stays).
const baseClass = (name) => { const m = String(name || '').trim().match(/^(.*\d)[\s-]*[A-Za-z]$/); return m ? m[1].trim() : String(name || '').trim(); };
const boardFor = (s, className) => s.classBoards?.[baseClass(className)] || s.board;

// ── Parent app ───────────────────────────────────────────────────────────────────────────
// GET /api/app/children/:childId/bot
exports.info = async (req, res) => {
  try {
    const s = await bot.getBotSettings(prisma);
    if (!s.enabled) return res.json({ enabled: false });
    const c = req.child;
    const day = att.todayIST();
    const u = await prisma.botUsage.findUnique({ where: { studentId_day: { studentId: c.id, day } } });
    const focus = await focusFor(c.id);
    res.json({
      enabled: true, name: s.name, board: boardFor(s, c.className), languages: s.languages,
      dailyLimit: s.dailyLimit, left: Math.max(0, s.dailyLimit - (u?.count || 0)),
      focus: focus.subjects, saveChats: s.saveChats,
    });
  } catch (err) { fail(res, err); }
};

// POST /api/app/children/:childId/bot/ask  { question, language, history:[{role,content}] }
exports.ask = async (req, res) => {
  try {
    const s = await bot.getBotSettings(prisma);
    if (!s.enabled) return res.status(403).json({ error: 'The study helper is not switched on.' });
    const c = req.child;
    const question = String(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ error: 'Type your question.' });
    if (question.length > bot.MAX_QUESTION) return res.status(400).json({ error: `Please keep the question under ${bot.MAX_QUESTION} letters.` });
    const language = s.languages.includes(req.body?.language) ? req.body.language : s.languages[0];

    const day = att.todayIST();
    const used = await prisma.botUsage.findUnique({ where: { studentId_day: { studentId: c.id, day } } });
    if ((used?.count || 0) >= s.dailyLimit) return res.status(429).json({ error: `You have used today's ${s.dailyLimit} questions. Come back tomorrow!`, left: 0 });

    const month = day.slice(0, 7);
    const spent = await prisma.botUsage.aggregate({ where: { day: { startsWith: month } }, _sum: { costMicros: true } });
    if ((spent._sum.costMicros || 0) >= bot.BUDGET_MICROS()) return res.status(503).json({ error: 'The study helper is resting for this month. Please ask your teacher.' });

    const history = (Array.isArray(req.body?.history) ? req.body.history : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-bot.MAX_HISTORY).map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
    while (history.length && history[0].role !== 'user') history.shift();

    const [school, subjects, syl, focus] = await Promise.all([
      getSchool(prisma),
      prisma.subject.findMany({ where: { classId: c.classId }, select: { name: true }, orderBy: { name: 'asc' } }),
      bot.getSyllabus(prisma),
      focusFor(c.id),
    ]);
    const system = bot.systemPrompt({
      botName: s.name, schoolName: school.name || 'the school', board: boardFor(s, c.className), className: baseClass(c.className),
      subjects: subjects.map((x) => x.name), syllabus: syl[baseClass(c.className)] || {}, language, focus: focus.text,
    });

    let r;
    try { r = await bot.ask({ system, history, question }); }
    catch (e) {
      console.error('[bot] ai', e?.message);
      return res.status(502).json({ error: 'I could not think of an answer just now. Please try again in a moment.' });
    }

    // Count the question (refused ones too, so it cannot be used to hammer the service)
    await prisma.botUsage.upsert({
      where: { studentId_day: { studentId: c.id, day } },
      create: { studentId: c.id, day, count: 1, costMicros: r.costMicros || 0 },
      update: { count: { increment: 1 }, costMicros: { increment: r.costMicros || 0 } },
    });
    if (s.saveChats) {
      await prisma.botChat.create({ data: { studentId: c.id, className: c.className, question, answer: r.answer } }).catch(() => {});
      await prisma.botChat.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 864e5) } } }).catch(() => {});
    }
    const left = Math.max(0, s.dailyLimit - (used?.count || 0) - 1);
    if (!r.inScope) return res.json({ inScope: false, answer: r.answer || bot.REFUSAL, left });
    res.json({ inScope: true, subject: r.subject, confident: r.confident, answer: r.answer, left });
  } catch (err) { fail(res, err); }
};

// POST /api/app/children/:childId/bot/report  { question, answer, subject, note }
exports.report = async (req, res) => {
  try {
    const q = String(req.body?.question || '').trim().slice(0, 600), a = String(req.body?.answer || '').trim().slice(0, 3000);
    if (!q || !a) return res.status(400).json({ error: 'Nothing to report.' });
    const recent = await prisma.botReport.count({ where: { studentId: req.child.id, createdAt: { gt: new Date(Date.now() - 864e5) } } });
    if (recent >= 10) return res.status(429).json({ error: 'You have already sent many reports today. Thank you!' });
    await prisma.botReport.create({ data: {
      studentId: req.child.id, className: req.child.className, subject: String(req.body?.subject || '').slice(0, 60) || null,
      question: q, answer: a, note: String(req.body?.note || '').slice(0, 300) || null,
    } });
    res.status(201).json({ ok: true });
  } catch (err) { fail(res, err); }
};

// ── Admin ────────────────────────────────────────────────────────────────────────────────
// GET /api/admin/study-bot
exports.adminGet = async (req, res) => {
  try {
    const [settings, syllabus, classes, open, monthSpent] = await Promise.all([
      bot.getBotSettings(prisma), bot.getSyllabus(prisma),
      prisma.class.findMany({ select: { name: true, subjects: { select: { name: true } } } }),
      prisma.botReport.count({ where: { status: 'open' } }),
      prisma.botUsage.aggregate({ where: { day: { startsWith: att.todayIST().slice(0, 7) } }, _sum: { costMicros: true, count: true } }),
    ]);
    const groups = new Map();
    for (const c of classes) {
      const k = baseClass(c.name);
      const g = groups.get(k) || { name: k, subjects: new Set() };
      c.subjects.forEach((x) => g.subjects.add(x.name));
      groups.set(k, g);
    }
    const grouped = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    res.json({
      settings, boards: bot.BOARDS, languages: bot.LANGUAGES, syllabus,
      classes: grouped.map((g) => ({ name: g.name, subjects: [...g.subjects].sort() })),
      openReports: open, aiReady: bot.aiReady(),
      month: { questions: monthSpent._sum.count || 0, spentUsd: +((monthSpent._sum.costMicros || 0) / 1e6).toFixed(2), budgetUsd: +(bot.BUDGET_MICROS() / 1e6).toFixed(2) },
    });
  } catch (err) { fail(res, err); }
};

// POST /api/admin/study-bot/test — asks one tiny question so the admin can see WHY the helper fails
exports.adminTest = async (req, res) => {
  const provider = process.env.BOT_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : 'anthropic');
  if (!bot.aiReady()) return res.json({ ok: false, provider, error: `No ${provider === 'gemini' ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY'} is set on this site.` });
  try {
    const r = await bot.ask({ system: 'Reply with ONLY this JSON: {"in_scope": true, "subject": "", "confident": true, "answer": "OK"}', history: [], question: 'test' });
    res.json({ ok: true, provider, model: bot.MODEL(), answer: r.answer });
  } catch (e) { res.json({ ok: false, provider, model: bot.MODEL(), error: String(e.message || e).slice(0, 400) }); }
};

// PUT /api/admin/study-bot
exports.adminSave = async (req, res) => {
  try { res.json({ settings: await bot.saveBotSettings(prisma, req.body || {}) }); } catch (err) { fail(res, err); }
};

// PUT /api/admin/study-bot/syllabus  { className, subject, text }
exports.adminSyllabus = async (req, res) => {
  try {
    const { className, subject, text } = req.body || {};
    const all = await prisma.class.findMany({ where: { subjects: { some: { name: String(subject || '') } } }, select: { name: true } });
    const ok = all.some((x) => baseClass(x.name) === String(className || ''));
    if (!ok) return res.status(400).json({ error: 'Choose a class and one of its subjects.' });
    res.json({ syllabus: await bot.saveSyllabusEntry(prisma, className, subject, text) });
  } catch (err) { res.status(400).json({ error: err.message || 'Could not save.' }); }
};

// GET /api/admin/study-bot/reports?status=open|resolved
exports.adminReports = async (req, res) => {
  try {
    const status = req.query.status === 'resolved' ? 'resolved' : 'open';
    const rows = await prisma.botReport.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: 100 });
    const ids = [...new Set(rows.map((r) => r.studentId).filter(Boolean))];
    const studs = ids.length ? await prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const nameOf = Object.fromEntries(studs.map((s) => [s.id, s.name]));
    res.json({ reports: rows.map((r) => ({ ...r, studentName: nameOf[r.studentId] || '' })) });
  } catch (err) { fail(res, err); }
};

// PUT /api/admin/study-bot/reports/:id  { teacherAnswer }  → marks it checked
exports.adminResolve = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const r = await prisma.botReport.findUnique({ where: { id } });
    if (!r) return res.status(404).json({ error: 'Report not found.' });
    const upd = await prisma.botReport.update({ where: { id }, data: { status: 'resolved', resolvedAt: new Date(), teacherAnswer: String(req.body?.teacherAnswer || '').trim().slice(0, 2000) || null } });
    res.json({ report: upd });
  } catch (err) { fail(res, err); }
};
