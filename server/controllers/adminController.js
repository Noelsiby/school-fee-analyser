/**
 * adminController.js
 * Full CRUD for: Classes, Subjects, Teachers, TeacherAssignments, Students
 * All routes are Admin-only (enforced by the router middleware).
 */

const { byClassName } = require('../lib/classOrder');
const { addMissingExamSubjects } = require('../lib/examSubjects');
const { Prisma } = require('@prisma/client');
const {
  MAIN, ComponentError, partKeys, normalizeComponents, parseComponentMaxMarks, reconcileMarkOps,
  parseComponentMarks, sameComponentMarks,
} = require('../lib/components');
const bcrypt           = require('bcryptjs');
const fs               = require('fs');
const path             = require('path');
const ExcelJS          = require('exceljs');
const { gradeFor }     = require('../lib/grades');
const { snapshotExam, refreshStaleSnapshots } = require('../lib/snapshots');
const { notifyFamilies } = require('../lib/push');
const { importStudentsCSV } = require('../lib/studentImport');
const { getSchool } = require('../lib/school');
const { renumberPlan } = require('../lib/rollOrder');
const prisma = require('../lib/prisma'); // shared, small pool

// ── Helpers ──────────────────────────────────────────────────

/** Strip passwordHash from a user object */
const safeUser = (u) => {
  if (!u) return null;
  const { passwordHash, ...safe } = u;
  return safe;
};

/** Build the public URL for an uploaded profile picture */
const profileUrl = (filename) =>
  filename ? `/uploads/profiles/${filename}` : null;

/** Delete an old profile picture file from disk */
const deleteFile = (filePath) => {
  if (!filePath) return;
  const abs = path.join(__dirname, '..', filePath.replace(/^\//, ''));
  if (fs.existsSync(abs)) fs.unlinkSync(abs);
};

/** Export column label for one key of a subject with parts: "English" for Main, "English Reading" otherwise. */
const partColumnName = (s, key) => key === MAIN ? s.name : `${s.name} ${key}`;

/** Export column headers for one subject: subjects with parts get main + one column per part + total. */
const subjectHeaders = (s) => s.componentMaxMarks
  ? [...partKeys(s.componentMaxMarks).map(k => `${partColumnName(s, k)} (/${s.componentMaxMarks[k]})`), `${s.name} Total (/${s.maxMarks})`]
  : [`${s.name} (/${s.maxMarks})`];

/** Export cells matching subjectHeaders(). */
const subjectCells = (s, markRecord, obtained) => (markRecord?.isAbsent
  ? (s.componentMaxMarks ? [...partKeys(s.componentMaxMarks).map(() => 'AB'), 'AB'] : ['AB'])
  : s.componentMaxMarks
    ? [...partKeys(s.componentMaxMarks).map(k => markRecord?.componentMarks?.[k] ?? 0), obtained]
    : [obtained]);

/** Short Word-export labels for each key. */
const PART_SHORT = { Main: 'Main', Reading: 'R', Writing: 'W', Dictation: 'D' };

/** Subject names that differ only in case, spaces or dots ("P S", "P. S", "p.s") are the same subject. */
const subjectKey = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Handle Prisma unique-constraint error */
const isDupError = (err) => err?.code === 'P2002';

// ════════════════════════════════════════════════════════════════
// STATS
// ════════════════════════════════════════════════════════════════
exports.getStats = async (req, res) => {
  try {
    const [teachers, classes, students, subjects] = await Promise.all([
      prisma.user.count({ where: { roles: { hasSome: ['ClassTeacher', 'SubjectTeacher', 'TuitionHead'] } } }),
      prisma.class.count(),
      prisma.student.count(),
      prisma.subject.count(),
    ]);
    res.json({ teachers, classes, students, subjects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ════════════════════════════════════════════════════════════════
// CLASSES
// ════════════════════════════════════════════════════════════════
exports.getClasses = async (req, res) => {
  try {
    const classes = await prisma.class.findMany({
      include: {
        classTeacher: { select: { id: true, name: true, email: true } },
        _count: { select: { students: true, subjects: true } },
      },
    });
    classes.sort(byClassName); // school order: LKG, UKG, Class 1, 2 … 10
    res.json({ classes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getClassDetail = async (req, res) => {
  const id = Number(req.params.id);
  try {
    const cls = await prisma.class.findUnique({
      where: { id },
      include: {
        classTeacher: { select: { id: true, name: true, email: true, profilePicUrl: true, roles: true } },
        students: { orderBy: { rollNumber: 'asc' } },
        subjects: {
          orderBy: { name: 'asc' },
          include: {
            teacherAssignments: {
              select: {
                id: true,
                teacher: { select: { id: true, name: true, email: true, roles: true } },
              },
            },
          },
        },
        teacherAssignments: {
          include: {
            teacher: { select: { id: true, name: true, email: true, roles: true } },
            subject: { select: { id: true, name: true } },
          },
          orderBy: { subject: { name: 'asc' } },
        },
      },
    });
    if (!cls) return res.status(404).json({ error: 'Class not found.' });
    res.json({ class: cls });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.createClass = async (req, res) => {
  const { name, classTeacherId } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Class name is required.' });
  try {
    const cls = await prisma.class.create({
      data: {
        name: name.trim(),
        ...(classTeacherId ? { classTeacherId: Number(classTeacherId) } : {}),
      },
      include: {
        classTeacher: { select: { id: true, name: true } },
        _count: { select: { students: true, subjects: true } },
      },
    });
    res.status(201).json({ class: cls });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'A class with this name already exists.' });
    res.status(500).json({ error: err.message });
  }
};

exports.updateClass = async (req, res) => {
  const id = Number(req.params.id);
  const { name } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Class name is required.' });
  try {
    const cls = await prisma.class.update({
      where: { id },
      data: { name: name.trim() },
      include: {
        classTeacher: { select: { id: true, name: true } },
        _count: { select: { students: true, subjects: true } },
      },
    });
    res.json({ class: cls });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'A class with this name already exists.' });
    res.status(500).json({ error: err.message });
  }
};

exports.deleteClass = async (req, res) => {
  const id = Number(req.params.id);
  try {
    await prisma.class.delete({ where: { id } });
    res.json({ message: 'Class deleted.' });
  } catch (err) {
    if (err?.code === 'P2025') return res.status(404).json({ error: 'Class not found.' });
    res.status(500).json({ error: err.message });
  }
};

/**
 * POST /api/admin/classes/:id/renumber-rolls — give the class roll numbers 001, 002, …
 * in alphabetical order of name. ?preview=1 only returns the plan.
 * Marks are linked to the student, not the roll number, so nothing else changes.
 */
exports.renumberRolls = async (req, res) => {
  const classId = Number(req.params.id);
  try {
    const students = await prisma.student.findMany({ where: { classId }, select: { id: true, name: true, rollNumber: true } });
    const plan = renumberPlan(students);
    const changes = plan.filter((p) => p.from !== p.to);
    if (req.query.preview === '1' || changes.length === 0) {
      return res.json({ changed: req.query.preview === '1' ? changes.length : 0, plan });
    }
    // Two steps so swapping numbers never hits the "roll number unique per class" rule.
    await prisma.$transaction([
      ...changes.map((p) => prisma.student.update({ where: { id: p.id }, data: { rollNumber: `__tmp_${p.id}` } })),
      ...changes.map((p) => prisma.student.update({ where: { id: p.id }, data: { rollNumber: p.to } })),
    ]);
    res.json({ changed: changes.length, plan });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.assignClassTeacher = async (req, res) => {
  const id             = Number(req.params.id);
  const { classTeacherId } = req.body;
  try {
    const cls = await prisma.class.update({
      where: { id },
      data:  { classTeacherId: classTeacherId ? Number(classTeacherId) : null },
      include: {
        classTeacher: { select: { id: true, name: true, email: true } },
        _count: { select: { students: true, subjects: true } },
      },
    });
    res.json({ class: cls });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ════════════════════════════════════════════════════════════════
// SUBJECTS
// ════════════════════════════════════════════════════════════════
exports.getSubjects = async (req, res) => {
  const { classId } = req.query;
  try {
    const subjects = await prisma.subject.findMany({
      where: classId ? { classId: Number(classId) } : undefined,
      include: {
        class: { select: { id: true, name: true } },
        // How much each subject is used: the Subjects page warns before removing a used one.
        _count: { select: { examConfigs: true, marks: true, teacherAssignments: true } },
        // Who teaches it (the Subjects page assigns teachers right there)
        teacherAssignments: { select: { id: true, teacher: { select: { id: true, name: true } } } },
      },
      orderBy: [{ class: { name: 'asc' } }, { name: 'asc' }],
    });
    res.json({ subjects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Create a subject in one or many classes at once.
 * Body: { name, components?: string[], classIds: number[] }  (classId: number still accepted)
 * Classes that already have a subject with this name are skipped, not failed.
 */
exports.createSubject = async (req, res) => {
  const { name, classId, classIds } = req.body;
  const components = normalizeComponents(req.body.components);
  const targetIds = [...new Set((Array.isArray(classIds) ? classIds : [classId]).filter(Boolean).map(Number))];
  if (!name?.trim())      return res.status(400).json({ error: 'Subject name is required.' });
  if (!targetIds.length)  return res.status(400).json({ error: 'Select at least one class.' });

  const subjectName = name.trim();
  try {
    // "P S", "P. S" and "p.s" are the same subject: compare ignoring case, spaces and dots.
    const existing = (await prisma.subject.findMany({
      where: { classId: { in: targetIds } },
      include: { class: { select: { id: true, name: true } } },
    })).filter((s) => subjectKey(s.name) === subjectKey(subjectName));
    const existingClassIds = new Set(existing.map((s) => s.classId));
    const toCreate = targetIds.filter((id) => !existingClassIds.has(id));

    const created = await prisma.$transaction(
      toCreate.map((id) => prisma.subject.create({
        data: { name: subjectName, classId: id, components },
        include: { class: { select: { id: true, name: true } } },
      }))
    );

    if (!created.length) {
      return res.status(409).json({ error: `"${subjectName}" already exists in the selected class(es).` });
    }
    // Running exams of these classes get the new subject too, so its teacher can enter marks
    const addedToExams = await addMissingExamSubjects(prisma, { classIds: created.map((c) => c.classId) }).catch((e) => { console.error(e); return []; });
    res.status(201).json({
      addedToExams: addedToExams.length,
      subject: created[0],
      created,
      skipped: existing.map((s) => s.class.name),
    });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'This subject already exists in the selected class.' });
    res.status(500).json({ error: err.message });
  }
};

/**
 * Copy every subject (name + parts setting) from one class into other classes.
 * Body: { fromClassId, toClassIds: number[] }. Subjects a class already has are skipped.
 */
exports.copySubjects = async (req, res) => {
  const fromClassId = Number(req.body.fromClassId);
  const toClassIds = [...new Set((req.body.toClassIds || []).map(Number))].filter((id) => id && id !== fromClassId);
  if (!fromClassId)       return res.status(400).json({ error: 'Choose a class to copy from.' });
  if (!toClassIds.length) return res.status(400).json({ error: 'Select at least one class to copy into.' });

  try {
    const source = await prisma.subject.findMany({ where: { classId: fromClassId }, orderBy: { name: 'asc' } });
    if (!source.length) return res.status(400).json({ error: 'That class has no subjects to copy.' });

    const existing = await prisma.subject.findMany({
      where: { classId: { in: toClassIds } },
      select: { classId: true, name: true },
    });
    const taken = new Set(existing.map((s) => `${s.classId}:${subjectKey(s.name)}`));

    const data = [];
    for (const classId of toClassIds) {
      for (const s of source) {
        if (!taken.has(`${classId}:${subjectKey(s.name)}`)) {
          data.push({ name: s.name, classId, components: s.components });
        }
      }
    }
    const { count } = data.length
      ? await prisma.subject.createMany({ data, skipDuplicates: true })
      : { count: 0 };

    if (count) await addMissingExamSubjects(prisma, { classIds: toClassIds }).catch((e) => console.error(e));
    res.status(201).json({
      created: count,
      skipped: source.length * toClassIds.length - count,
      message: `Copied ${count} subject(s).`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Save one school-wide subject (the same subject across many classes) in a single step.
 * Body: { subjectIds: number[], name, components: string[], classIds: number[] }
 *  - subjectIds: the subject's current rows (one per class) — all renamed / re-parted
 *  - classIds:   the classes it should be in after saving; new ones are created,
 *                classes no longer ticked lose the subject (refused if it already has marks or exams)
 */
exports.updateSubjectGroup = async (req, res) => {
  const subjectIds = [...new Set((req.body.subjectIds || []).map(Number))];
  const classIds = [...new Set((req.body.classIds || []).map(Number))].filter(Boolean);
  const name = req.body.name?.trim();
  const components = normalizeComponents(req.body.components);
  if (!name)             return res.status(400).json({ error: 'Subject name is required.' });
  if (!classIds.length)  return res.status(400).json({ error: 'Select at least one class.' });

  try {
    const current = await prisma.subject.findMany({
      where: { id: { in: subjectIds } },
      include: {
        class: { select: { name: true } },
        _count: { select: { examConfigs: true, marks: true } },
      },
    });
    const keep   = current.filter((s) => classIds.includes(s.classId));
    const remove = current.filter((s) => !classIds.includes(s.classId));
    const addTo  = classIds.filter((id) => !current.some((s) => s.classId === id));

    // Marks are never thrown away; a subject only set up in exams (no marks yet) can be removed
    const used = remove.filter((s) => s._count.marks);
    if (used.length) {
      return res.status(409).json({
        error: `Can't remove ${name} from ${used.map((s) => s.class.name).join(', ')}: marks are already entered there.`,
      });
    }

    await prisma.$transaction([
      ...keep.map((s) => prisma.subject.update({ where: { id: s.id }, data: { name, components } })),
      ...addTo.map((classId) => prisma.subject.create({ data: { name, classId, components } })),
      prisma.teacherSubjectAssignment.deleteMany({ where: { subjectId: { in: remove.map((s) => s.id) } } }),
      prisma.examSubjectConfig.deleteMany({ where: { subjectId: { in: remove.map((s) => s.id) } } }),
      prisma.subject.deleteMany({ where: { id: { in: remove.map((s) => s.id) } } }),
    ]);
    if (addTo.length) await addMissingExamSubjects(prisma, { classIds: addTo }).catch((e) => console.error(e));
    if (remove.length) await refreshStaleSnapshots(prisma, { classIds: remove.map((s) => s.classId) }).catch((e) => console.error(e));

    res.json({ message: `${name} saved — in ${classIds.length} class${classIds.length === 1 ? '' : 'es'}.` });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: `Some of those classes already have another subject called "${name}".` });
    res.status(500).json({ error: err.message });
  }
};

exports.updateSubject = async (req, res) => {
  const id = Number(req.params.id);
  const { name, classId, components } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Subject name is required.' });
  try {
    const subject = await prisma.subject.update({
      where: { id },
      data: {
        name: name.trim(),
        ...(classId ? { classId: Number(classId) } : {}),
        ...(Array.isArray(components) ? { components: normalizeComponents(components) } : {}),
      },
      include: { class: { select: { id: true, name: true } } },
    });
    res.json({ subject });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'This subject already exists in the selected class.' });
    res.status(500).json({ error: err.message });
  }
};

/**
 * Delete a subject from one class. A subject already in exams / with marks needs
 * ?force=1 (the admin confirmed it in the UI by typing the name): its marks and its place in
 * every exam go too, so it disappears from results and report cards. The removed marks are
 * kept in the audit log, and saved results (analyser) of those exams are refreshed.
 */
exports.deleteSubject = async (req, res) => {
  const id = Number(req.params.id);
  const force = req.query.force === '1';
  try {
    const subject = await prisma.subject.findUnique({ where: { id }, include: { class: { select: { name: true } } } });
    if (!subject) return res.status(404).json({ error: 'Subject not found.' });
    const [configs, marks] = await Promise.all([
      prisma.examSubjectConfig.findMany({ where: { subjectId: id }, select: { examId: true } }),
      prisma.mark.findMany({ where: { subjectId: id }, select: { id: true, examId: true, studentId: true, marksObtained: true, isAbsent: true, componentMarks: true } }),
    ]);
    if ((configs.length || marks.length) && !force) {
      return res.status(409).json({ error: 'This subject is already used in exams or marks, so it can’t be deleted.', exams: configs.length, marks: marks.length });
    }
    // Teacher assignments, its exam set-up and marks go with the subject.
    await prisma.$transaction([
      prisma.mark.deleteMany({ where: { subjectId: id } }),
      prisma.examSubjectConfig.deleteMany({ where: { subjectId: id } }),
      prisma.teacherSubjectAssignment.deleteMany({ where: { subjectId: id } }),
      prisma.subject.delete({ where: { id } }),
    ]);
    if (configs.length || marks.length) {
      await prisma.auditLog.create({
        data: {
          tableName: 'subjects', recordId: String(id), action: 'DELETE', changedById: req.user.userId,
          oldValue: { name: subject.name, class: subject.class.name, classId: subject.classId, exams: [...new Set(configs.map((c) => c.examId))], marks },
          newValue: Prisma.DbNull,
        },
      }).catch((e) => console.error('[subjects] audit', e.message));
    }
    // Saved results (Student App, analyser, reports) of this class no longer list the subject
    await refreshStaleSnapshots(prisma, { classIds: [subject.classId] }).catch((e) => console.error('[subjects] snapshot', e.message));
    res.json({ message: 'Subject deleted.', removedMarks: marks.length, removedFromExams: new Set(configs.map((c) => c.examId)).size });
  } catch (err) {
    if (err?.code === 'P2025') return res.status(404).json({ error: 'Subject not found.' });
    res.status(500).json({ error: err.message });
  }
};

// ════════════════════════════════════════════════════════════════
// TEACHERS (Users with teacher roles)
// ════════════════════════════════════════════════════════════════
exports.getTeachers = async (req, res) => {
  try {
    const teachers = await prisma.user.findMany({
      where: { roles: { hasSome: ['ClassTeacher', 'SubjectTeacher', 'TuitionHead'] } },
      select: {
        id: true, name: true, email: true, profilePicUrl: true, createdAt: true,
        roles: true,
        subjectAssignments: {
          select: {
            id: true,
            subject: { select: { id: true, name: true } },
            class:   { select: { id: true, name: true } },
          },
        },
        classesManaged: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
    });
    res.json({ teachers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.createTeacher = async (req, res) => {
  const { name, email, password, roles } = req.body;
  // roles comes as JSON string or array from multipart form
  let parsedRoles = roles;
  if (typeof roles === 'string') {
    try { parsedRoles = JSON.parse(roles); } catch { parsedRoles = [roles]; }
  }

  // Validation
  if (!name?.trim())     return res.status(400).json({ error: 'Name is required.' });
  if (!email?.trim())    return res.status(400).json({ error: 'Email is required.' });
  if (!password)         return res.status(400).json({ error: 'Password is required.' });
  if (!parsedRoles?.length) return res.status(400).json({ error: 'At least one role is required.' });

  const validRoles = ['ClassTeacher', 'SubjectTeacher', 'TuitionHead'];
  const invalid = parsedRoles.filter((r) => !validRoles.includes(r));
  if (invalid.length) return res.status(400).json({ error: `Invalid role(s): ${invalid.join(', ')}` });

  try {
    const passwordHash   = await bcrypt.hash(password, 12);
    const profilePicUrl  = req.file ? profileUrl(req.file.filename) : null;

    const teacher = await prisma.user.create({
      data: {
        name:        name.trim(),
        email:       email.trim().toLowerCase(),
        passwordHash,
        profilePicUrl,
        roles:       parsedRoles,
      },
      select: {
        id: true, name: true, email: true, profilePicUrl: true, createdAt: true,
        roles: true,
        subjectAssignments: true,
        classesManaged: { select: { id: true, name: true } },
      },
    });
    res.status(201).json({ teacher });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'A user with this email already exists.' });
    res.status(500).json({ error: err.message });
  }
};

exports.updateTeacher = async (req, res) => {
  const id = Number(req.params.id);
  const { name, email, password, roles } = req.body;
  let parsedRoles = roles;
  if (typeof roles === 'string') {
    try { parsedRoles = JSON.parse(roles); } catch { parsedRoles = roles ? [roles] : []; }
  }

  if (!name?.trim())  return res.status(400).json({ error: 'Name is required.' });
  if (!email?.trim()) return res.status(400).json({ error: 'Email is required.' });

  try {
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Teacher not found.' });

    // Handle new profile picture
    let profilePicUrl = existing.profilePicUrl;
    if (req.file) {
      if (existing.profilePicUrl) deleteFile(existing.profilePicUrl);
      profilePicUrl = profileUrl(req.file.filename);
    }

    const data = {
      name:  name.trim(),
      email: email.trim().toLowerCase(),
      profilePicUrl,
    };
    if (password) data.passwordHash = await bcrypt.hash(password, 12);

    const teacher = await prisma.user.update({
      where: { id },
      data: {
        ...data,
        ...(parsedRoles?.length ? { roles: parsedRoles } : {}),
      },
      select: {
        id: true, name: true, email: true, profilePicUrl: true, createdAt: true,
        roles: true,
        subjectAssignments: {
          select: {
            id: true,
            subject: { select: { id: true, name: true } },
            class:   { select: { id: true, name: true } },
          },
        },
        classesManaged: { select: { id: true, name: true } },
      },
    });
    res.json({ teacher });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'This email is already in use.' });
    res.status(500).json({ error: err.message });
  }
};

exports.deleteTeacher = async (req, res) => {
  const id = Number(req.params.id);
  try {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) return res.status(404).json({ error: 'Teacher not found.' });
    if (user.profilePicUrl) deleteFile(user.profilePicUrl);
    await prisma.user.delete({ where: { id } });
    res.json({ message: 'Teacher deleted.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ════════════════════════════════════════════════════════════════
// TEACHER-SUBJECT ASSIGNMENTS
// ════════════════════════════════════════════════════════════════
exports.getAssignments = async (req, res) => {
  const { teacherId } = req.query;
  try {
    const assignments = await prisma.teacherSubjectAssignment.findMany({
      where: teacherId ? { teacherId: Number(teacherId) } : undefined,
      include: {
        teacher: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true } },
        class:   { select: { id: true, name: true } },
      },
      orderBy: [{ class: { name: 'asc' } }, { subject: { name: 'asc' } }],
    });
    res.json({ assignments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.createAssignment = async (req, res) => {
  const { teacherId, subjectId, classId } = req.body;
  if (!teacherId || !subjectId || !classId)
    return res.status(400).json({ error: 'teacherId, subjectId, and classId are all required.' });

  try {
    // Verify the subject belongs to the class
    const subject = await prisma.subject.findUnique({ where: { id: Number(subjectId) } });
    if (!subject || subject.classId !== Number(classId))
      return res.status(400).json({ error: 'Subject does not belong to the specified class.' });

    const assignment = await prisma.teacherSubjectAssignment.create({
      data: {
        teacherId: Number(teacherId),
        subjectId: Number(subjectId),
        classId:   Number(classId),
      },
      include: {
        teacher: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true } },
        class:   { select: { id: true, name: true } },
      },
    });
    res.status(201).json({ assignment });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'This assignment already exists.' });
    res.status(500).json({ error: err.message });
  }
};

exports.deleteAssignment = async (req, res) => {
  const id = Number(req.params.id);
  try {
    await prisma.teacherSubjectAssignment.delete({ where: { id } });
    res.json({ message: 'Assignment removed.' });
  } catch (err) {
    if (err?.code === 'P2025') return res.status(404).json({ error: 'Assignment not found.' });
    res.status(500).json({ error: err.message });
  }
};

// ════════════════════════════════════════════════════════════════
// STUDENTS
// ════════════════════════════════════════════════════════════════
exports.getStudents = async (req, res) => {
  const { classId } = req.query;
  try {
    const students = await prisma.student.findMany({
      where: classId ? { classId: Number(classId) } : undefined,
      include: { class: { select: { id: true, name: true } } },
      orderBy: [{ class: { name: 'asc' } }, { rollNumber: 'asc' }],
    });
    res.json({ students });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.createStudent = async (req, res) => {
  const { name, rollNumber, classId } = req.body;
  if (!name?.trim())       return res.status(400).json({ error: 'Student name is required.' });
  if (!rollNumber?.trim()) return res.status(400).json({ error: 'Roll number is required.' });
  if (!classId)            return res.status(400).json({ error: 'Class is required.' });
  try {
    const student = await prisma.student.create({
      data: { name: name.trim(), rollNumber: rollNumber.trim(), classId: Number(classId) },
      include: { class: { select: { id: true, name: true } } },
    });
    res.status(201).json({ student });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'A student with this roll number already exists in this class.' });
    res.status(500).json({ error: err.message });
  }
};

exports.updateStudent = async (req, res) => {
  const id = Number(req.params.id);
  const { name, rollNumber, classId } = req.body;
  if (!name?.trim())       return res.status(400).json({ error: 'Student name is required.' });
  if (!rollNumber?.trim()) return res.status(400).json({ error: 'Roll number is required.' });
  try {
    const student = await prisma.student.update({
      where: { id },
      data: {
        name:       name.trim(),
        rollNumber: rollNumber.trim(),
        ...(classId ? { classId: Number(classId) } : {}),
      },
      include: { class: { select: { id: true, name: true } } },
    });
    res.json({ student });
  } catch (err) {
    if (isDupError(err)) return res.status(409).json({ error: 'Roll number already exists in this class.' });
    res.status(500).json({ error: err.message });
  }
};

exports.deleteStudent = async (req, res) => {
  try {
    const id = Number(req.params.id);
    // Marks don't cascade in the schema, so a student with any marks (even 0) couldn't be
    // deleted. Remove their marks first; everything else (attendance, notes, results,
    // photo, tuition) is removed with the student.
    await prisma.$transaction([
      prisma.mark.deleteMany({ where: { studentId: id } }),
      prisma.student.delete({ where: { id } }),
    ]);
    res.json({ message: 'Student deleted.' });
  } catch (err) {
    if (err?.code === 'P2025') return res.status(404).json({ error: 'Student not found.' });
    res.status(500).json({ error: err.message });
  }
};

exports.bulkImportStudents = async (req, res) => {
  const { classId } = req.body;
  if (!classId)    return res.status(400).json({ error: 'classId is required for bulk import.' });
  if (!req.file)   return res.status(400).json({ error: 'CSV file is required.' });

  try {
    const text = fs.readFileSync(req.file.path, 'utf8');
    const results = await importStudentsCSV(prisma, Number(classId), text);
    res.json({
      message: `Import complete: ${results.created} added, ${results.updated} updated, ${results.skipped} skipped.`,
      ...results,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  } finally {
    fs.unlink(req.file.path, () => {}); // remove the uploaded CSV
  }
};

// ════════════════════════════════════════════════════════════════
// EXAMS (Phase 1)
// ════════════════════════════════════════════════════════════════

exports.getExams = async (req, res) => {
  try {
    const exams = await prisma.exam.findMany({
      include: {
        class: { select: { id: true, name: true, _count: { select: { students: true } }, classTeacher: { select: { id: true, name: true } } } },
        enrollments: { include: { class: { select: { id: true, name: true, _count: { select: { students: true } }, classTeacher: { select: { id: true, name: true } } } } } },
        subjectConfigs: { include: { subject: true } },
        _count: { select: { marks: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    // Subjects in an exam that no teacher is assigned to: their marks can't be entered by anyone
    const assigned = new Set((await prisma.teacherSubjectAssignment.findMany({ select: { subjectId: true } })).map((a) => a.subjectId));
    for (const e of exams) {
      const bySubject = new Map();
      for (const c of e.subjectConfigs) {
        if (assigned.has(c.subjectId)) continue;
        const list = bySubject.get(c.subject.name) || [];
        list.push(c.subject.classId);
        bySubject.set(c.subject.name, list);
      }
      e.noTeacher = [...bySubject.entries()].map(([subject, classIds]) => ({ subject, classes: classIds.length }));
    }
    res.json({ exams });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.createExam = async (req, res) => {
  const { name, examType, classId, classIds, deadline } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name is required.' });

  try {
    if (examType === 'INTERNAL_EXAM') {
      if (!Array.isArray(classIds) || classIds.length === 0) {
        return res.status(400).json({ error: 'At least one class is required for Internal Exams.' });
      }
      const exam = await prisma.exam.create({
        data: {
          name: name.trim(),
          examType: 'INTERNAL_EXAM',
          deadline: deadline ? new Date(deadline) : null,
          status: 'Draft',
          enrollments: {
            create: classIds.map(id => ({ classId: Number(id) }))
          }
        },
        include: { enrollments: { include: { class: true } } }
      });
      return res.status(201).json({ exam });
    } else {
      if (!classId) return res.status(400).json({ error: 'classId is required for Class Exams.' });
      const exam = await prisma.exam.create({
        data: {
          name: name.trim(),
          examType: 'CLASS_EXAM',
          classId: Number(classId),
          deadline: deadline ? new Date(deadline) : null,
          status: 'Draft',
        },
        include: { class: true }
      });
      return res.status(201).json({ exam });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.deleteExam = async (req, res) => {
  try {
    const examId = Number(req.params.id);
    const exam = await prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });

    // Keep each student's result in their profile even though the exam goes away
    await snapshotExam(prisma, examId);

    const marks = await prisma.mark.findMany({ where: { examId }, select: { id: true } });
    const markIds = marks.map(m => String(m.id));

    if (markIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: {
          tableName: 'marks',
          recordId: { in: markIds }
        }
      });
    }

    await prisma.mark.deleteMany({ where: { examId } });
    await prisma.notification.deleteMany({ where: { message: { contains: `"${exam.name}"` } } });
    await prisma.examSubjectConfig.deleteMany({ where: { examId } });
    await prisma.examClassEnrollment.deleteMany({ where: { examId } });
    
    await prisma.exam.delete({ where: { id: examId } });
    res.json({ message: 'Exam deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.updateExam = async (req, res) => {
  try {
    const examId = Number(req.params.id);
    const { name, deadline } = req.body;
    
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        enrollments: { include: { class: { include: { classTeacher: true, teacherAssignments: { include: { teacher: true } } } } } },
        class: { include: { classTeacher: true, teacherAssignments: { include: { teacher: true } } } },
        subjectConfigs: true
      }
    });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });

    const updated = await prisma.exam.update({
      where: { id: examId },
      data: { 
        name: name?.trim() || exam.name,
        deadline: deadline !== undefined ? (deadline ? new Date(deadline) : null) : exam.deadline
      }
    });

    // Notify all affected teachers about the update
    const teachersToNotify = new Set();
    const classes = exam.examType === 'INTERNAL_EXAM'
      ? exam.enrollments.map(e => e.class)
      : [exam.class];
    const configuredSubjectIds = new Set(exam.subjectConfigs.map(c => c.subjectId));

    classes.forEach(cls => {
      if (!cls) return;
      if (cls.classTeacherId) teachersToNotify.add(cls.classTeacherId);
      for (const assignment of (cls.teacherAssignments || [])) {
        if (configuredSubjectIds.has(assignment.subjectId)) {
          teachersToNotify.add(assignment.teacherId);
        }
      }
    });

    if (teachersToNotify.size > 0 && exam.status !== 'Draft') {
      await prisma.notification.createMany({
        data: Array.from(teachersToNotify).map(userId => ({
          userId,
          message: `⚠️ "${updated.name}" exam has been updated by Admin. Please check the latest exam details.`,
          type: 'Warning'
        }))
      });
    }

    res.json({ exam: updated, notifiedCount: teachersToNotify.size });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Add a class to an existing exam
exports.addExamClass = async (req, res) => {
  const examId = Number(req.params.id);
  const { classId } = req.body;
  if (!classId) return res.status(400).json({ error: 'classId is required.' });

  try {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        enrollments: { include: { class: true } },
        subjectConfigs: { include: { subject: true } }
      }
    });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    if (exam.examType !== 'INTERNAL_EXAM') {
      return res.status(400).json({ error: 'Can only add classes to Internal Exams.' });
    }

    const alreadyEnrolled = exam.enrollments.some(e => e.classId === Number(classId));
    if (alreadyEnrolled) return res.status(409).json({ error: 'Class is already enrolled in this exam.' });

    // Add the enrollment
    const enrollment = await prisma.examClassEnrollment.create({
      data: { examId, classId: Number(classId) },
      include: { class: { include: { classTeacher: true, teacherAssignments: { include: { teacher: true } } } } }
    });

    // The new class's subjects join the exam (same max marks as the others)
    const added = await addMissingExamSubjects(prisma, { examIds: [examId], classIds: [Number(classId)] }).catch((e) => { console.error(e); return []; });

    // Notify Class Teacher and subject teachers of the newly added class
    const cls = enrollment.class;
    const teachersToNotify = new Set();
    const configuredSubjectIds = new Set([...exam.subjectConfigs.map(c => c.subjectId), ...added.map(a => a.subjectId)]);

    if (cls.classTeacherId) teachersToNotify.add(cls.classTeacherId);
    for (const assignment of (cls.teacherAssignments || [])) {
      if (configuredSubjectIds.has(assignment.subjectId)) {
        teachersToNotify.add(assignment.teacherId);
      }
    }

    if (teachersToNotify.size > 0) {
      const deadlineStr = exam.deadline ? ` before ${new Date(exam.deadline).toLocaleDateString('en-IN')}` : '';
      await prisma.notification.createMany({
        data: Array.from(teachersToNotify).map(userId => ({
          userId,
          message: `📋 ${cls.name} has been added to the exam "${exam.name}". Please enter marks${deadlineStr}.`,
          type: 'Info'
        }))
      });
    }

    res.json({ enrollment, notifiedCount: teachersToNotify.size });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Remove a class from an existing exam
exports.removeExamClass = async (req, res) => {
  const examId = Number(req.params.id);
  const classId = Number(req.params.classId);

  try {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        enrollments: { include: { class: { include: { classTeacher: true } } } }
      }
    });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });

    const enrollment = exam.enrollments.find(e => e.classId === classId);
    if (!enrollment) return res.status(404).json({ error: 'Class is not enrolled in this exam.' });

    // Check if any marks have been submitted for this class
    const marksExist = await prisma.mark.count({
      where: {
        examId,
        student: { classId }
      }
    });

    if (marksExist > 0) {
      return res.status(400).json({
        error: `Cannot remove ${enrollment.class.name} — ${marksExist} mark(s) already submitted by teachers. Delete the marks first.`
      });
    }

    // Safe to remove — delete the enrollment and any subject configs for subjects belonging to this class
    await prisma.examClassEnrollment.delete({
      where: { examId_classId: { examId, classId } }
    });

    // Notify Class Teacher
    const cls = enrollment.class;
    if (cls.classTeacherId) {
      await prisma.notification.create({
        data: {
          userId: cls.classTeacherId,
          message: `⚠️ ${cls.name} has been removed from the exam "${exam.name}" by Admin.`,
          type: 'Warning'
        }
      });
    }

    res.json({ message: `${cls.name} removed from exam successfully.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Build the ExamSubjectConfig upserts for an array of { subjectId, maxMarks, componentMaxMarks? }.
 * Split subjects (Reading/Writing/Dictation) must send componentMaxMarks; their maxMarks is the sum.
 * Throws ComponentError (400) on invalid input.
 */
async function buildConfigUpserts(examId, configs) {
  const subjectIds = configs.map((c) => Number(c.subjectId));
  const subjects = await prisma.subject.findMany({ where: { id: { in: subjectIds } } });
  const byId = new Map(subjects.map((s) => [s.id, s]));

  return configs.map((c) => {
    const subjectId = Number(c.subjectId);
    const subject = byId.get(subjectId);
    if (!subject) throw new ComponentError(`Subject ${subjectId} not found.`);

    let data;
    if (subject.components.length) {
      const { componentMaxMarks, maxMarks } = parseComponentMaxMarks(c.componentMaxMarks, subject.name, subject.components);
      data = { maxMarks, componentMaxMarks: componentMaxMarks ?? Prisma.DbNull };
    } else {
      const maxMarks = Number(c.maxMarks);
      if (isNaN(maxMarks) || maxMarks <= 0) throw new ComponentError(`Max marks for ${subject.name} must be greater than 0.`);
      data = { maxMarks, componentMaxMarks: Prisma.DbNull };
    }

    return prisma.examSubjectConfig.upsert({
      where: { examId_subjectId: { examId, subjectId } },
      update: data,
      create: { examId, subjectId, ...data },
    });
  });
}

// Admin update max marks (works on any exam status, not just Draft)
exports.adminUpdateMaxMarks = async (req, res) => {
  const examId = Number(req.params.id);
  const { configs } = req.body; // Array of { subjectId, maxMarks }

  if (!Array.isArray(configs)) {
    return res.status(400).json({ error: 'configs array is required.' });
  }

  try {
    const exam = await prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });

    // Upsert configs (no status check — Admin can update at any time)
    const upserts = await buildConfigUpserts(examId, configs);
    await prisma.$transaction(upserts);
    // Subjects saved here are in the exam again (they may have been taken out earlier)
    const savedIds = configs.map((c) => Number(c.subjectId));
    if ((exam.skippedSubjectIds || []).some((id) => savedIds.includes(id))) {
      await prisma.exam.update({ where: { id: examId }, data: { skippedSubjectIds: exam.skippedSubjectIds.filter((id) => !savedIds.includes(id)) } });
    }

    // Marks already entered follow the new parts (old single marks become Main, totals recomputed).
    const saved = await prisma.examSubjectConfig.findMany({ where: { examId } });
    const marks = await prisma.mark.findMany({ where: { examId } });
    const markOps = saved.flatMap((cfg) => reconcileMarkOps(
      prisma, marks.filter((m) => m.subjectId === cfg.subjectId), cfg.componentMaxMarks));
    if (markOps.length) await prisma.$transaction(markOps);

    const updated = await prisma.exam.findUnique({
      where: { id: examId },
      include: { subjectConfigs: { include: { subject: true } } },
    });

    res.json({ exam: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
};

exports.configExamSubjects = async (req, res) => {
  const examId = Number(req.params.id);
  const { configs } = req.body; // Array of { subjectId, maxMarks }
  
  if (!Array.isArray(configs)) {
    return res.status(400).json({ error: 'configs array is required.' });
  }

  try {
    const exam = await prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    if (exam.status !== 'Draft') {
      return res.status(400).json({ error: 'Can only configure subjects while exam is in Draft status.' });
    }

    // Upsert configs in a transaction
    const upserts = await buildConfigUpserts(examId, configs);
    
    await prisma.$transaction(upserts);
    
    const updated = await prisma.exam.findUnique({
      where: { id: examId },
      include: { subjectConfigs: { include: { subject: true } } },
    });
    
    res.json({ exam: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
};

/**
 * GET /api/admin/exams/:id/subjects — every subject of the exam's classes: is it in this exam,
 * its max marks, who teaches it, and how many marks are already entered.
 */
exports.examSubjectsOverview = async (req, res) => {
  const examId = Number(req.params.id);
  try {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        class: { select: { id: true, name: true } },
        enrollments: { include: { class: { select: { id: true, name: true } } } },
        subjectConfigs: true,
      },
    });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    const classes = exam.examType === 'INTERNAL_EXAM'
      ? exam.enrollments.map((e) => ({ id: e.class.id, name: e.class.name, locked: !!e.isLocked }))
      : (exam.class ? [{ id: exam.class.id, name: exam.class.name, locked: exam.status === 'Closed' || exam.isLocked }] : []);
    const classIds = classes.map((c) => c.id);
    const [subjects, assignments, markCounts] = await Promise.all([
      prisma.subject.findMany({ where: { classId: { in: classIds } }, orderBy: { name: 'asc' } }),
      prisma.teacherSubjectAssignment.findMany({ where: { classId: { in: classIds } }, include: { teacher: { select: { name: true } } } }),
      prisma.mark.groupBy({ by: ['subjectId'], where: { examId }, _count: { _all: true } }),
    ]);
    const cfg = new Map(exam.subjectConfigs.map((c) => [c.subjectId, c]));
    const marksBy = new Map(markCounts.map((m) => [m.subjectId, m._count._all]));
    res.json({
      status: exam.status,
      classes: classes.sort(byClassName).map((c) => ({
        classId: c.id, className: c.name, locked: c.locked,
        subjects: subjects.filter((s) => s.classId === c.id).map((s) => ({
          id: s.id, name: s.name, components: s.components,
          inExam: cfg.has(s.id),
          config: cfg.has(s.id) ? { maxMarks: cfg.get(s.id).maxMarks, componentMaxMarks: cfg.get(s.id).componentMaxMarks } : null,
          teachers: assignments.filter((a) => a.subjectId === s.id).map((a) => a.teacher.name),
          marks: marksBy.get(s.id) || 0,
        })),
      })),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

/**
 * DELETE /api/admin/exams/:id/subjects/:subjectId — take one subject out of this exam only (the
 * subject stays in the class). If marks are already entered it needs ?force=1; those marks go too,
 * and are kept in the audit log. A finalized class must be sent back first.
 */
// Takes ONE subject out of ONE exam. Returns { ok, status, body }.
async function removeSubjectFromExam(exam, subject, { force, userId }) {
  const subjectId = subject.id, examId = exam.id;
  if (!exam.subjectConfigs.some((c) => c.subjectId === subjectId)) return { ok: false, status: 404, body: { error: `${subject.name} is not in the exam.` } };
  const locked = exam.examType === 'INTERNAL_EXAM'
    ? exam.enrollments.some((e) => e.classId === subject.classId && e.isLocked)
    : (exam.status === 'Closed' || exam.isLocked);
  if (locked) return { ok: false, status: 409, body: { error: `${subject.class.name} is already finalized for this exam. Send it back to the teacher first.`, finalized: true } };

  const marks = await prisma.mark.findMany({ where: { examId, subjectId } });
  if (marks.length && !force) {
    return { ok: false, status: 409, body: { error: `${marks.length} mark(s) are already entered for ${subject.name} (${subject.class.name}).`, marks: marks.length, needsForce: true } };
  }
  const fresh = await prisma.exam.findUnique({ where: { id: examId }, select: { skippedSubjectIds: true } });
  await prisma.$transaction([
    prisma.mark.deleteMany({ where: { examId, subjectId } }),
    prisma.examSubjectConfig.deleteMany({ where: { examId, subjectId } }),
    prisma.exam.update({ where: { id: examId }, data: { skippedSubjectIds: [...new Set([...(fresh?.skippedSubjectIds || []), subjectId])] } }),
  ]);
  if (marks.length) {
    await prisma.auditLog.create({
      data: {
        tableName: 'marks', recordId: `exam:${examId}:subject:${subjectId}`, action: 'DELETE', changedById: userId,
        oldValue: { exam: exam.name, subject: subject.name, class: subject.class.name, marks: marks.map((m) => ({ studentId: m.studentId, marksObtained: m.marksObtained, isAbsent: m.isAbsent, componentMarks: m.componentMarks })) },
        newValue: Prisma.DbNull,
      },
    }).catch((e) => console.error('[exam-subject] audit', e.message));
  }
  await refreshStaleSnapshots(prisma, { classIds: [subject.classId] }).catch((e) => console.error('[exam-subject] snapshot', e.message));
  return { ok: true, status: 200, body: { removedMarks: marks.length } };
}

exports.removeExamSubject = async (req, res) => {
  const examId = Number(req.params.id), subjectId = Number(req.params.subjectId);
  try {
    const [exam, subject] = await Promise.all([
      prisma.exam.findUnique({ where: { id: examId }, include: { enrollments: true, subjectConfigs: true } }),
      prisma.subject.findUnique({ where: { id: subjectId }, include: { class: { select: { name: true } } } }),
    ]);
    if (!exam || !subject) return res.status(404).json({ error: 'Exam or subject not found.' });
    if (exam.subjectConfigs.length <= 1) return res.status(400).json({ error: 'An exam needs at least one subject.' });
    const r = await removeSubjectFromExam(exam, subject, { force: req.query.force === '1', userId: req.user.userId });
    if (!r.ok) return res.status(r.status).json(r.body);
    res.json({ message: `${subject.name} removed from ${exam.name}.`, ...r.body });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

// Take the same subject (by name) out of every class of the exam in one go.
// Body: { name, force }. Without force, nothing is touched if any class has marks entered.
exports.removeExamSubjectEverywhere = async (req, res) => {
  const examId = Number(req.params.id);
  const name = String(req.body?.name || '').trim();
  const force = req.body?.force === true;
  try {
    if (!name) return res.status(400).json({ error: 'Subject name is required.' });
    const exam = await prisma.exam.findUnique({ where: { id: examId }, include: { enrollments: true, subjectConfigs: { include: { subject: { include: { class: { select: { name: true } } } } } } } });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    const targets = exam.subjectConfigs.map((c) => c.subject).filter((sb) => sb.name.trim().toLowerCase() === name.toLowerCase());
    if (!targets.length) return res.status(404).json({ error: `${name} is not in this exam.` });
    if (exam.subjectConfigs.length - targets.length < 1) return res.status(400).json({ error: 'An exam needs at least one subject.' });

    const counts = await prisma.mark.groupBy({ by: ['subjectId'], where: { examId, subjectId: { in: targets.map((t) => t.id) } }, _count: { _all: true } });
    const totalMarks = counts.reduce((n, c) => n + c._count._all, 0);
    if (totalMarks && !force) {
      return res.status(409).json({ error: `${totalMarks} mark(s) are already entered for ${name}.`, marks: totalMarks, needsForce: true });
    }

    const removed = [], skipped = [];
    let removedMarks = 0;
    for (const sb of targets) {
      const r = await removeSubjectFromExam(exam, sb, { force, userId: req.user.userId });
      if (r.ok) { removed.push(sb.class.name); removedMarks += r.body.removedMarks; }
      else skipped.push({ class: sb.class.name, reason: r.body.error });
    }
    res.json({ message: `${name} removed from ${removed.length} class(es).`, removed, skipped, removedMarks });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

exports.publishExam = async (req, res) => {
  const examId = Number(req.params.id);
  
  try {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        class: {
          include: {
            classTeacher: true,
            teacherAssignments: { include: { teacher: true } }
          }
        },
        enrollments: {
          include: {
            class: {
              include: {
                classTeacher: true,
                teacherAssignments: { include: { teacher: true } }
              }
            }
          }
        },
        subjectConfigs: {
          include: { subject: true }
        }
      }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    if (exam.status !== 'Draft') {
      return res.status(400).json({ error: 'Exam is already published.' });
    }
    if (exam.subjectConfigs.length === 0) {
      return res.status(400).json({ error: 'Cannot publish exam without configuring subject max marks.' });
    }

    // Change status to Open
    const updatedExam = await prisma.exam.update({
      where: { id: examId },
      data: { status: 'Open' }
    });

    // Notify Class Teacher and Subject Teachers
    const teachersToNotify = new Set();
    const configuredSubjectIds = new Set(exam.subjectConfigs.map(c => c.subjectId));
    
    // Collect all classes involved
    const classes = exam.examType === 'INTERNAL_EXAM' 
      ? exam.enrollments.map(e => e.class)
      : [exam.class];

    classes.forEach(cls => {
      if (!cls) return;
      if (cls.classTeacherId) {
        teachersToNotify.add(cls.classTeacherId);
      }
      for (const assignment of cls.teacherAssignments) {
        if (configuredSubjectIds.has(assignment.subjectId)) {
          teachersToNotify.add(assignment.teacherId);
        }
      }
    });

    if (teachersToNotify.size > 0) {
      const classNames = classes.map(c => c?.name).join(', ');
      const notifications = Array.from(teachersToNotify).map(userId => ({
        userId,
        message: `A new exam "${exam.name}" for ${classNames} has been published and is open for marks entry.`,
        type: 'Info'
      }));

      await prisma.notification.createMany({
        data: notifications
      });
    }

    res.json({ exam: updatedExam, notifiedCount: teachersToNotify.size });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ════════════════════════════════════════════════════════════════
// PHASE 4: FINALIZATION & EXPORT
// ════════════════════════════════════════════════════════════════

exports.getExamResults = async (req, res) => {
  const id = Number(req.params.id);
  try {
    const exam = await prisma.exam.findUnique({
      where: { id },
      include: {
        class: {
          include: { students: { orderBy: { rollNumber: 'asc' } } }
        },
        enrollments: {
          include: {
            class: {
              include: { students: { orderBy: { rollNumber: 'asc' } } }
            }
          }
        },
        subjectConfigs: {
          include: { subject: { include: { class: true } } }
        }
      }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found.' });

    const marks = await prisma.mark.findMany({
      where: { examId: id }
    });

    const classes = exam.examType === 'INTERNAL_EXAM' 
      ? exam.enrollments.map(e => e.class)
      : [exam.class];

    // Compile result matrix grouped by class
    let classResults = [];
    
    classes.forEach(cls => {
      if (!cls) return;
      
      const classSubjects = exam.subjectConfigs
        .filter(c => c.subject.classId === cls.id)
        .map(c => ({
          id: c.subjectId,
          name: c.subject.name,
          maxMarks: c.maxMarks,
          componentMaxMarks: c.componentMaxMarks
        }));

      const results = cls.students.map(student => {
        const studentMarks = marks.filter(m => m.studentId === student.id);
        let totalMarks = 0;
        let totalMaxMarks = 0;
        const subjectsMap = {};
        const componentsMap = {}; // subjectId -> { Reading, Writing, Dictation } for split subjects

        classSubjects.forEach(sub => {
          const markRecord = studentMarks.find(m => m.subjectId === sub.id);
          const obtained = markRecord && markRecord.marksObtained !== null ? markRecord.marksObtained : 0;
          subjectsMap[sub.id] = markRecord?.isAbsent ? 'AB' : obtained;
          if (sub.componentMaxMarks) componentsMap[sub.id] = markRecord?.componentMarks || null;
          
          totalMarks += obtained;
          totalMaxMarks += sub.maxMarks;
        });

        const percentage = totalMaxMarks > 0 ? ((totalMarks / totalMaxMarks) * 100).toFixed(2) : 0;
        
        const grade = gradeFor(percentage);

        return {
          student,
          subjects: subjectsMap,
          components: componentsMap,
          totalMarks,
          totalMaxMarks,
          percentage: Number(percentage),
          grade
        };
      });

      results.sort((a, b) => b.percentage - a.percentage);

      const enrollment = exam.examType === 'INTERNAL_EXAM' 
        ? exam.enrollments.find(e => e.classId === cls.id)
        : null;
      const status = exam.examType === 'CLASS_EXAM' 
        ? (exam.status === 'Closed' ? 'Finalized' : 'Pending')
        : (enrollment ? enrollment.status : 'Pending');

      classResults.push({
        classId: cls.id,
        className: cls.name,
        studentCount: cls.students.length,
        status,
        subjects: classSubjects,
        results
      });
    });

    res.json({
      exam,
      classResults
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ── Admin corrects a student's marks ─────────────────────────
// Works whatever the status (submitted, approved, finalized): the admin's change is final,
// is kept in the audit log, refreshes the saved results, and the class teacher is told.

/** The exam, the student, and the exam's subjects for the student's class. */
async function studentInExam(examId, studentId) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: { enrollments: true, subjectConfigs: { include: { subject: true } } },
  });
  if (!exam) return { error: [404, 'Exam not found.'] };
  const student = await prisma.student.findUnique({ where: { id: studentId }, include: { class: true } });
  if (!student) return { error: [404, 'Student not found.'] };
  const enrollment = exam.enrollments.find((e) => e.classId === student.classId);
  const inExam = exam.examType === 'INTERNAL_EXAM' ? !!enrollment : exam.classId === student.classId;
  if (!inExam) return { error: [400, `${student.name}'s class is not in this exam.`] };
  const configs = exam.subjectConfigs.filter((c) => c.subject.classId === student.classId);
  const finalized = exam.examType === 'INTERNAL_EXAM' ? enrollment.status === 'Finalized' : exam.status === 'Closed';
  return { exam, student, configs, finalized };
}

exports.getStudentMarks = async (req, res) => {
  try {
    const r = await studentInExam(Number(req.params.id), Number(req.params.studentId));
    if (r.error) return res.status(r.error[0]).json({ error: r.error[1] });
    const marks = await prisma.mark.findMany({ where: { examId: r.exam.id, studentId: r.student.id } });
    res.json({
      exam: { id: r.exam.id, name: r.exam.name },
      student: { id: r.student.id, name: r.student.name, rollNumber: r.student.rollNumber, className: r.student.class.name },
      finalized: r.finalized,
      subjects: r.configs.map((c) => {
        const m = marks.find((x) => x.subjectId === c.subjectId);
        return {
          id: c.subjectId, name: c.subject.name, maxMarks: c.maxMarks, componentMaxMarks: c.componentMaxMarks || null,
          mark: m ? { marksObtained: m.marksObtained, isAbsent: m.isAbsent, componentMarks: m.componentMarks, status: m.status } : null,
        };
      }),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

/** Body: { marks: [{ subjectId, marksObtained | 'AB', absent?, componentMarks? }] } */
exports.updateStudentMarks = async (req, res) => {
  const adminId = req.user.userId;
  try {
    const r = await studentInExam(Number(req.params.id), Number(req.params.studentId));
    if (r.error) return res.status(r.error[0]).json({ error: r.error[1] });
    const { exam, student, configs, finalized } = r;
    const items = Array.isArray(req.body?.marks) ? req.body.marks : [];
    if (!items.length) return res.status(400).json({ error: 'Nothing to save.' });

    // Validate everything first, exactly like the teachers' mark entry
    const rows = [];
    for (const item of items) {
      const cfg = configs.find((c) => c.subjectId === Number(item.subjectId));
      if (!cfg) return res.status(400).json({ error: 'That subject is not in this exam for this class.' });
      const label = cfg.subject.name;
      if (item.absent === true || String(item.marksObtained ?? '').trim().toUpperCase() === 'AB') {
        rows.push({ cfg, val: null, parts: null, absent: true });
      } else if (cfg.componentMaxMarks) {
        try {
          const { componentMarks, marksObtained } = parseComponentMarks(item.componentMarks, cfg.componentMaxMarks);
          rows.push({ cfg, val: marksObtained, parts: componentMarks, absent: false });
        } catch (e) { return res.status(400).json({ error: `${label}: ${e.message}` }); }
      } else {
        let val = null;
        if (item.marksObtained !== null && item.marksObtained !== undefined && String(item.marksObtained).trim() !== '') {
          val = Number(item.marksObtained);
          if (isNaN(val) || val < 0 || val > cfg.maxMarks) return res.status(400).json({ error: `${label}: marks must be between 0 and ${cfg.maxMarks}.` });
        }
        rows.push({ cfg, val, parts: null, absent: false });
      }
    }

    const existing = await prisma.mark.findMany({ where: { examId: exam.id, studentId: student.id } });
    const ops = [];
    const audits = [];
    const changed = [];
    for (const { cfg, val, parts, absent } of rows) {
      const old = existing.find((m) => m.subjectId === cfg.subjectId);
      const same = old && old.marksObtained === val && old.isAbsent === absent && (!parts || sameComponentMarks(old.componentMarks, parts));
      if (same || (!old && val === null && !absent && !parts)) continue;
      const partsData = absent ? Prisma.DbNull : (parts ?? undefined);
      if (old) {
        ops.push(prisma.mark.update({ where: { id: old.id }, data: { marksObtained: val, isAbsent: absent, componentMarks: partsData, lastEditedById: adminId } }));
        audits.push({
          tableName: 'marks', recordId: String(old.id), action: 'UPDATE', changedById: adminId,
          oldValue: { marksObtained: old.marksObtained, isAbsent: old.isAbsent, componentMarks: old.componentMarks, status: old.status },
          newValue: { marksObtained: val, isAbsent: absent, componentMarks: parts, status: old.status, by: 'Admin' },
        });
      } else {
        ops.push(prisma.mark.create({
          data: {
            examId: exam.id, subjectId: cfg.subjectId, studentId: student.id, marksObtained: val, isAbsent: absent,
            componentMarks: absent ? undefined : (parts ?? undefined), enteredById: adminId, lastEditedById: adminId,
            status: finalized ? 'Approved' : 'SubmittedToClassTeacher',
          },
        }));
      }
      changed.push(`${cfg.subject.name} ${absent ? 'AB' : val ?? '–'}${old ? ` (was ${old.isAbsent ? 'AB' : old.marksObtained ?? '–'})` : ''}`);
    }
    if (!ops.length) return res.json({ message: 'No changes.', changed: [] });
    await prisma.$transaction(ops);
    if (audits.length) await prisma.auditLog.createMany({ data: audits });

    // Saved results (Performance Analyser) were taken at finalizing: refresh this class
    const saved = await prisma.resultSnapshot.count({ where: { examId: exam.id, classId: student.classId } });
    if (saved) await require('../lib/snapshots').snapshotClass(prisma, exam.id, student.classId);

    // Tell the class teacher
    if (student.class.classTeacherId && student.class.classTeacherId !== adminId) {
      await prisma.notification.create({
        data: { userId: student.class.classTeacherId, type: 'Info', message: `Admin changed ${student.name}'s marks in "${exam.name}": ${changed.join(', ')}.` },
      }).catch(() => {});
    }
    res.json({ message: 'Marks saved.', changed });
  } catch (err) { res.status(500).json({ error: err.message }); }
};

exports.unlockExam = async (req, res) => {
  const id = Number(req.params.id);
  try {
    const exam = await prisma.exam.findUnique({ where: { id }, include: { class: true } });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    if (exam.status === 'Draft') return res.status(400).json({ error: 'Cannot unlock a Draft exam.' });

    // Revert exam to Open and unlock
    await prisma.exam.update({
      where: { id },
      data: {
        status: 'Open',
        isLocked: false,
        // Marks may change, so parents stop seeing the old results until the admin publishes again
        isPublished: false,
        publishedAt: null,
      }
    });
    // School-wide exam: every class opens again too
    await prisma.examClassEnrollment.updateMany({
      where: { examId: id, status: 'Finalized' },
      data: { status: 'InProgress', isLocked: false }
    });

    // Also change all Approved marks to SubmittedToClassTeacher so they can be reviewed again
    await prisma.mark.updateMany({
      where: { examId: id, status: 'Approved' },
      data: { status: 'SubmittedToClassTeacher' }
    });

    // Notify the class teacher(s): one class, or every class of a school-wide exam
    const classes = exam.class
      ? [exam.class]
      : (await prisma.examClassEnrollment.findMany({ where: { examId: id }, include: { class: true } })).map((e) => e.class);
    const teacherIds = [...new Set(classes.map((c) => c.classTeacherId).filter(Boolean))];
    if (teacherIds.length) {
      await prisma.notification.createMany({
        data: teacherIds.map((userId) => ({
          userId,
          message: `Admin has UNLOCKED the exam "${exam.name}". You can now revoke approvals and request changes again.`,
          type: 'Warning'
        }))
      });
    }

    res.json({ message: 'Exam unlocked successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Send one class's marks back for review (the marks are wrong). Only that class opens again:
 * its approved marks go back to the class teacher, who can correct them or return a subject
 * to its teacher, then finalize again. Other classes of the exam stay finalized.
 * Body: { reason }
 */
exports.sendBackClass = async (req, res) => {
  const examId = Number(req.params.id);
  const classId = Number(req.params.classId);
  const reason = String(req.body?.reason || '').trim();
  if (!reason) return res.status(400).json({ error: 'Please write what is wrong, so the class teacher knows what to check.' });
  try {
    const exam = await prisma.exam.findUnique({ where: { id: examId }, include: { enrollments: true } });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    const cls = await prisma.class.findUnique({ where: { id: classId } });
    if (!cls) return res.status(404).json({ error: 'Class not found.' });
    const enrollment = exam.enrollments.find((e) => e.classId === classId);
    const internal = exam.examType === 'INTERNAL_EXAM';
    if (internal ? !enrollment : exam.classId !== classId) return res.status(400).json({ error: `${cls.name} is not in this exam.` });
    const finalized = internal ? enrollment.status === 'Finalized' || exam.status === 'Closed' : exam.status === 'Closed';
    if (!finalized) return res.status(400).json({ error: `${cls.name} is not finalized yet; the class teacher can still change its marks.` });

    // Optional: straight to one subject's teacher. Only that subject reopens; the rest stays approved.
    let subject = null;
    if (req.body?.subjectId) {
      subject = await prisma.subject.findUnique({
        where: { id: Number(req.body.subjectId) },
        include: { teacherAssignments: { include: { teacher: { select: { id: true, name: true } } } } },
      });
      const inExam = subject && await prisma.examSubjectConfig.count({ where: { examId, subjectId: subject.id } });
      if (!subject || subject.classId !== classId || !inExam) return res.status(400).json({ error: `That subject is not part of ${cls.name} in this exam.` });
    }

    const ops = [
      subject
        ? prisma.mark.updateMany({
          where: { examId, subjectId: subject.id, status: { in: ['Approved', 'SubmittedToClassTeacher'] } },
          data: { status: 'Rejected', rejectionReason: `Admin: ${reason}` },
        })
        : prisma.mark.updateMany({
          where: { examId, status: 'Approved', subject: { classId } },
          data: { status: 'SubmittedToClassTeacher' },
        }),
      // The exam takes changes again; for a school-wide exam the other classes stay finalized
      prisma.exam.update({ where: { id: examId }, data: { status: 'Open', isLocked: false, isPublished: false, publishedAt: null } }),
    ];
    if (internal) {
      // Classes finalized before (all of them, when the exam was closed) stay finalized
      if (exam.status === 'Closed') {
        ops.push(prisma.examClassEnrollment.updateMany({ where: { examId, classId: { not: classId } }, data: { status: 'Finalized', isLocked: true } }));
      }
      ops.push(prisma.examClassEnrollment.update({ where: { examId_classId: { examId, classId } }, data: { status: 'InProgress', isLocked: false } }));
    }
    const [reopened] = await prisma.$transaction(ops);

    await prisma.auditLog.create({
      data: {
        tableName: 'exams', recordId: String(examId), action: 'UPDATE', changedById: req.user.userId,
        oldValue: { class: cls.name, classId, finalized: true },
        newValue: { class: cls.name, classId, sentBackForReview: true, subject: subject?.name || null, reason, marksReopened: reopened.count },
      },
    }).catch((e) => console.error('[send back] audit', e.message));

    const teachers = subject ? subject.teacherAssignments.filter((t) => t.classId === classId).map((t) => t.teacher) : [];
    const notes = [];
    if (subject) {
      for (const t of teachers) {
        notes.push({ userId: t.id, type: 'Warning', message: `Admin sent back your ${subject.name} marks for ${cls.name} in "${exam.name}". Reason: ${reason}. Correct them and send them again.` });
      }
      if (cls.classTeacherId) {
        notes.push({ userId: cls.classTeacherId, type: 'Warning', message: `Admin sent ${subject.name} of ${cls.name} in "${exam.name}" back to ${teachers.map((t) => t.name).join(', ') || 'its teacher'}. Reason: ${reason}. Approve it and finalize again once it comes back.` });
      }
    } else if (cls.classTeacherId) {
      notes.push({ userId: cls.classTeacherId, type: 'Warning', message: `Admin sent ${cls.name}'s marks in "${exam.name}" back for review. Reason: ${reason}. Check the marks (or return a subject to its teacher) and finalize again.` });
    }
    // One notice per person (a class teacher who also teaches the subject gets the teacher's notice)
    const seen = new Set();
    const unique = notes.filter((n) => !seen.has(n.userId) && seen.add(n.userId));
    if (unique.length) await prisma.notification.createMany({ data: unique });

    res.json({
      message: (subject
        ? `${subject.name} of ${cls.name} sent back to ${teachers.map((t) => t.name).join(', ') || 'its teacher'}.`
        : `${cls.name} sent back to the class teacher for review.`)
        + (exam.isPublished ? ' The results are hidden from parents until you publish them again.' : ''),
      marksReopened: reopened.count,
      hasClassTeacher: !!cls.classTeacherId,
      subjectTeachers: teachers.map((t) => t.name),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.exportExamResults = async (req, res) => {
  const id = Number(req.params.id);
  try {
    const exam = await prisma.exam.findUnique({
      where: { id },
      include: {
        class: {
          include: { students: { orderBy: { rollNumber: 'asc' } } }
        },
        enrollments: {
          include: { class: { include: { students: { orderBy: { rollNumber: 'asc' } } } } }
        },
        subjectConfigs: {
          include: { subject: true }
        }
      }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found.' });

    const marks = await prisma.mark.findMany({
      where: { examId: id }
    });

    const classes = exam.examType === 'INTERNAL_EXAM' 
      ? exam.enrollments.map(e => e.class)
      : [exam.class];

    const rows = [];
    const isMultiClass = exam.examType === 'INTERNAL_EXAM';

    if (isMultiClass) {
      // First, create a Combined view for multi-class
      // We need to list all unique subjects across all classes
      const allSubjects = exam.subjectConfigs.map(c => ({
        id: c.subjectId,
        name: c.subject.name,
        maxMarks: c.maxMarks,
        componentMaxMarks: c.componentMaxMarks
      }));

      const header = ['Class', 'Roll No', 'Student Name'];
      allSubjects.forEach(s => header.push(...subjectHeaders(s)));
      header.push('Total Marks', 'Max Marks', 'Percentage');
      rows.push(header.join(','));

      classes.forEach(cls => {
        if (!cls) return;
        cls.students.forEach(student => {
          const studentMarks = marks.filter(m => m.studentId === student.id);
          const row = [`"${cls.name}"`, student.rollNumber, `"${student.name}"`];
          
          let totalMarks = 0;
          let totalMaxMarks = 0;

          allSubjects.forEach(subject => {
            // Check if this subject belongs to this class
            const config = exam.subjectConfigs.find(c => c.subjectId === subject.id);
            if (config && config.subject.classId === cls.id) {
              const markRecord = studentMarks.find(m => m.subjectId === subject.id);
              const obtained = markRecord && markRecord.marksObtained !== null ? markRecord.marksObtained : 0;
              row.push(...subjectCells(subject, markRecord, obtained));
              totalMarks += obtained;
              totalMaxMarks += subject.maxMarks;
            } else {
              row.push(...subjectHeaders(subject).map(() => 'N/A'));
            }
          });

          const percentage = totalMaxMarks > 0 ? ((totalMarks / totalMaxMarks) * 100).toFixed(2) : 0;
          row.push(totalMarks, totalMaxMarks, `${percentage}%`);
          rows.push(row.join(','));
        });
      });
    } else {
      // Single class CSV
      const cls = classes[0];
      const subjects = exam.subjectConfigs.map(c => ({
        id: c.subjectId,
        name: c.subject.name,
        maxMarks: c.maxMarks,
          componentMaxMarks: c.componentMaxMarks
      }));

      const header = ['Roll No', 'Student Name'];
      subjects.forEach(s => header.push(...subjectHeaders(s)));
      header.push('Total Marks', 'Max Marks', 'Percentage');
      rows.push(header.join(','));

      cls.students.forEach(student => {
        const studentMarks = marks.filter(m => m.studentId === student.id);
        const row = [student.rollNumber, `"${student.name}"`];
        
        let totalMarks = 0;
        let totalMaxMarks = 0;

        subjects.forEach(subject => {
          const markRecord = studentMarks.find(m => m.subjectId === subject.id);
          const obtained = markRecord && markRecord.marksObtained !== null ? markRecord.marksObtained : 0;
          row.push(...subjectCells(subject, markRecord, obtained));
          totalMarks += obtained;
          totalMaxMarks += subject.maxMarks;
        });

        const percentage = totalMaxMarks > 0 ? ((totalMarks / totalMaxMarks) * 100).toFixed(2) : 0;
        row.push(totalMarks, totalMaxMarks, `${percentage}%`);
        rows.push(row.join(','));
      });
    }

    const csvData = rows.join('\n');
    
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${exam.name}_Results.csv"`);
    res.send(csvData);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.exportExamResultsExcel = async (req, res) => {
  const id = Number(req.params.id);
  const filterClassId = req.query.classId ? Number(req.query.classId) : null;
  try {
    const exam = await prisma.exam.findUnique({
      where: { id },
      include: {
        class: { include: { students: { orderBy: { rollNumber: 'asc' } } } },
        enrollments: {
          include: { class: { include: { students: { orderBy: { rollNumber: 'asc' } } } } }
        },
        subjectConfigs: { include: { subject: true } }
      }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    const marks = await prisma.mark.findMany({ where: { examId: id } });

    let allClasses = exam.examType === 'INTERNAL_EXAM'
      ? (exam.enrollments || []).map(e => e.class).filter(Boolean)
      : [exam.class].filter(Boolean);

    // Apply class filter if specified
    const classes = filterClassId
      ? allClasses.filter(c => c.id === filterClassId)
      : allClasses;

    const workbook = new ExcelJS.Workbook();
    const examNameSafe = exam.name.replace(/[^a-zA-Z0-9_\- ]/g, '').trim();
    const isMultiClass = exam.examType === 'INTERNAL_EXAM' && !filterClassId;

    const computeGrade = gradeFor;

    if (isMultiClass) {
      const combinedSheet = workbook.addWorksheet('All Classes');
      const allSubjects = exam.subjectConfigs.map(c => ({
        id: c.subjectId,
        name: c.subject.name,
        maxMarks: c.maxMarks,
        componentMaxMarks: c.componentMaxMarks,
        classId: c.subject.classId
      }));

      const header = ['Class', 'Roll No', 'Student Name'];
      allSubjects.forEach(s => header.push(...subjectHeaders(s)));
      header.push('Total Marks', 'Max Marks', 'Percentage', 'Grade');
      const headerRow = combinedSheet.addRow(header);
      headerRow.font = { bold: true };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD6E4F7' } };

      classes.forEach(cls => {
        if (!cls) return;
        (cls.students || []).forEach(student => {
          const studentMarks = marks.filter(m => m.studentId === student.id);
          const row = [cls.name, student.rollNumber, student.name];
          
          let totalMarks = 0;
          let totalMaxMarks = 0;

          allSubjects.forEach(subject => {
            const config = exam.subjectConfigs.find(c => c.subjectId === subject.id);
            if (config && config.subject.classId === cls.id) {
              const markRecord = studentMarks.find(m => m.subjectId === subject.id);
              const obtained = markRecord && markRecord.marksObtained !== null ? markRecord.marksObtained : 0;
              row.push(...subjectCells(subject, markRecord, obtained));
              totalMarks += obtained;
              totalMaxMarks += subject.maxMarks;
            } else {
              row.push(...subjectHeaders(subject).map(() => 'N/A'));
            }
          });

          const percentage = totalMaxMarks > 0 ? parseFloat(((totalMarks / totalMaxMarks) * 100).toFixed(2)) : 0;
          row.push(totalMarks, totalMaxMarks, percentage, computeGrade(percentage));
          combinedSheet.addRow(row);
        });
      });
    }

    // Add individual class sheets
    classes.forEach(cls => {
      if (!cls) return;
      const worksheet = workbook.addWorksheet(cls.name);
      
      const classSubjects = exam.subjectConfigs
        .filter(c => c.subject.classId === cls.id)
        .map(c => ({ id: c.subjectId, name: c.subject.name, maxMarks: c.maxMarks, componentMaxMarks: c.componentMaxMarks }));

      const header = ['Roll No', 'Student Name'];
      classSubjects.forEach(s => header.push(...subjectHeaders(s)));
      header.push('Total Marks', 'Max Marks', 'Percentage', 'Grade');
      const headerRow = worksheet.addRow(header);
      headerRow.font = { bold: true };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD6E4F7' } };

      (cls.students || []).forEach(student => {
        const studentMarks = marks.filter(m => m.studentId === student.id);
        const row = [student.rollNumber, student.name];
        
        let totalMarks = 0;
        let totalMaxMarks = 0;

        classSubjects.forEach(subject => {
          const markRecord = studentMarks.find(m => m.subjectId === subject.id);
          const obtained = markRecord && markRecord.marksObtained !== null ? markRecord.marksObtained : 0;
          row.push(...subjectCells(subject, markRecord, obtained));
          totalMarks += obtained;
          totalMaxMarks += subject.maxMarks;
        });

        const percentage = totalMaxMarks > 0 ? parseFloat(((totalMarks / totalMaxMarks) * 100).toFixed(2)) : 0;
        row.push(totalMarks, totalMaxMarks, percentage, computeGrade(percentage));
        worksheet.addRow(row);
      });

      // Auto-fit columns
      worksheet.columns.forEach((col, i) => {
        col.width = Math.max(10, String(header[i] || '').length + 2);
      });
    });

    const filenameCls = filterClassId ? `Class_${filterClassId}_` : 'ALL_CLASSES_';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filenameCls}${examNameSafe}_Results.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.exportExamResultsWord = async (req, res) => {
  const id = Number(req.params.id);
  const filterClassId = req.query.classId ? Number(req.query.classId) : null;
  try {
    const exam = await prisma.exam.findUnique({
      where: { id },
      include: {
        class: { include: { students: { orderBy: { rollNumber: 'asc' } } } },
        enrollments: {
          include: { class: { include: { students: { orderBy: { rollNumber: 'asc' } } } } }
        },
        subjectConfigs: { include: { subject: true } }
      }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    const marks = await prisma.mark.findMany({ where: { examId: id } });

    let allClasses = exam.examType === 'INTERNAL_EXAM'
      ? (exam.enrollments || []).map(e => e.class).filter(Boolean)
      : [exam.class].filter(Boolean);

    const classes = filterClassId
      ? allClasses.filter(c => c && c.id === filterClassId)
      : allClasses;

    const computeGrade = gradeFor;

    const school = await getSchool(prisma);
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const schoolHeader = `
      <div class="school-header">
        <h1>${esc(school.name)}</h1>
        <h2>${exam.name} Results</h2>
        <p>Academic Year ${esc(school.academicYear)}</p>
      </div>`;

    // Generate HTML for Word
    let html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>`;
    html += `<head><meta charset='utf-8'><title>${exam.name} Results</title>`;
    html += `<style>
      body { font-family: Arial, sans-serif; font-size: 9pt; }
      h1 { font-size: 14pt; text-align: center; margin-bottom: 2px; }
      h2 { font-size: 12pt; text-align: center; margin-bottom: 2px; color: #333; }
      h3 { font-size: 11pt; margin-top: 16px; margin-bottom: 6px; }
      p { text-align: center; font-size: 9pt; color: #555; margin: 2px 0; }
      table { border-collapse: collapse; width: 100%; font-size: 7.5pt; }
      th { background-color: #1E3A8A; color: white; padding: 3px 3px; text-align: center; border: 1px solid #999; }
      td { padding: 2px 3px; border: 1px solid #ccc; text-align: center; }
      .name-col { text-align: left !important; }
      .school-header { text-align: center; margin-bottom: 12px; }
      /* Landscape A4 with small margins so wide classes (many subjects) fit across the page */
      @page Section1 { size: 841.9pt 595.3pt; mso-page-orientation: landscape; margin: 0.4in 0.4in 0.4in 0.4in; }
      div.Section1 { page: Section1; }
    </style>`;
    html += `</head><body><div class="Section1">`;
    html += schoolHeader;

    classes.forEach((cls, index) => {
      if (!cls) return;

      if (index > 0) {
        html += `<div style="page-break-before: always;"></div>`;
        html += schoolHeader;
      }

      const classSubjects = exam.subjectConfigs
        .filter(c => c.subject.classId === cls.id)
        .map(c => ({ id: c.subjectId, name: c.subject.name, maxMarks: c.maxMarks, componentMaxMarks: c.componentMaxMarks }));

      const students = cls.students || [];
      const hasSplit = classSubjects.some(s => s.componentMaxMarks);

      html += `<h3>${cls.name} &mdash; ${students.length} Students</h3>`;
      html += `<table>`;

      // Header row(s): split subjects get a second row with R / W / D / Tot
      const rowSpan = hasSplit ? ` rowspan="2"` : '';
      html += `<tr><th${rowSpan}>Roll No</th><th${rowSpan}>Student Name</th>`;
      classSubjects.forEach(s => {
        html += s.componentMaxMarks
          ? `<th colspan="${partKeys(s.componentMaxMarks).length + 1}">${s.name}</th>`
          : `<th${rowSpan}>${s.name}<br>/${s.maxMarks}</th>`;
      });
      html += `<th${rowSpan}>Total</th><th${rowSpan}>%</th><th${rowSpan}>Grade</th></tr>`;
      if (hasSplit) {
        html += `<tr>`;
        classSubjects.filter(s => s.componentMaxMarks).forEach(s => {
          partKeys(s.componentMaxMarks).forEach(k => { html += `<th>${PART_SHORT[k]}<br>/${s.componentMaxMarks[k]}</th>`; });
          html += `<th>Tot<br>/${s.maxMarks}</th>`;
        });
        html += `</tr>`;
      }

      // Data rows
      students.forEach(student => {
        const studentMarks = marks.filter(m => m.studentId === student.id);
        html += `<tr><td>${student.rollNumber}</td><td class="name-col">${student.name}</td>`;

        let totalMarks = 0;
        let totalMaxMarks = 0;

        classSubjects.forEach(subject => {
          const markRecord = studentMarks.find(m => m.subjectId === subject.id);
          const obtained = markRecord && markRecord.marksObtained !== null ? markRecord.marksObtained : 0;
          subjectCells(subject, markRecord, obtained).forEach(v => { html += `<td>${v}</td>`; });
          totalMarks += obtained;
          totalMaxMarks += subject.maxMarks;
        });

        const percentage = totalMaxMarks > 0 ? ((totalMarks / totalMaxMarks) * 100).toFixed(1) : '0.0';
        const grade = computeGrade(Number(percentage));
        html += `<td><strong>${totalMarks}/${totalMaxMarks}</strong></td><td>${percentage}%</td><td>${grade}</td></tr>`;
      });
      html += `</table>`;
    });

    html += `</div></body></html>`;

    const filenameCls = filterClassId ? `Class_${filterClassId}_` : 'ALL_CLASSES_';
    const examNameSafe = exam.name.replace(/[^a-zA-Z0-9_\- ]/g, '').trim();
    res.setHeader('Content-Type', 'application/msword');
    res.setHeader('Content-Disposition', `attachment; filename="${filenameCls}${examNameSafe}_Results.doc"`);
    res.send(html);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.publishPublicResults = async (req, res) => {
  const examId = Number(req.params.id);
  
  try {
    const exam = await prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });

    // Parents must never see marks the class teacher has not finalized yet
    if (exam.examType === 'INTERNAL_EXAM') {
      const waiting = await prisma.examClassEnrollment.findMany({ where: { examId, status: { not: 'Finalized' } }, include: { class: { select: { name: true } } } });
      if (waiting.length) return res.status(400).json({ error: `These classes have not finalized their marks yet: ${waiting.map((w) => w.class.name).join(', ')}. Ask the class teachers to finalize first.` });
    } else if (exam.status !== 'Closed' && !exam.isLocked) {
      return res.status(400).json({ error: 'The class teacher has not finalized this exam yet. Parents can see the results only after the marks are finalized.' });
    }

    // Unpublish any other exam
    await prisma.exam.updateMany({
      where: { isPublished: true },
      data: { isPublished: false, publishedAt: null }
    });

    // Publish this one
    await prisma.exam.update({
      where: { id: examId },
      data: { isPublished: true, publishedAt: new Date() }
    });

    // Notify all teachers
    const teachers = await prisma.user.findMany({
      where: { roles: { hasSome: ['ClassTeacher', 'SubjectTeacher', 'TuitionHead'] } }
    });

    if (teachers.length > 0) {
      await prisma.notification.createMany({
        data: teachers.map(t => ({
          userId: t.id,
          message: `Results for ${exam.name} have been published and are now visible to parents`,
          type: 'Info'
        }))
      });
    }

    // Release the results to the Student App (they stay there when a later exam is published)
    await snapshotExam(prisma, examId);
    const fresh = await prisma.resultSnapshot.findMany({
      where: { examId, releasedAt: null },
      include: { student: { select: { name: true, parentPhone: true } } },
    });
    await prisma.resultSnapshot.updateMany({ where: { examId, releasedAt: null }, data: { releasedAt: new Date() } });

    res.json({ message: 'Results published successfully.' });

    // Tell families using the app (free notification), in the background
    notifyFamilies(prisma, fresh.filter((sn) => sn.complete).map((sn) => ({
      phone: sn.student.parentPhone, studentId: sn.studentId, type: 'result',
      title: `📊 ${exam.name} results are out`,
      body: `${sn.student.name}: ${sn.percentage}% (${sn.grade}). Tap to see the subjects.`,
      data: { screen: 'results', examId },
    }))).catch((e) => console.error('[push] results', e));
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: err.message });
  }
};

exports.unpublishPublicResults = async (req, res) => {
  const examId = Number(req.params.id);
  try {
    await prisma.exam.update({
      where: { id: examId },
      data: { isPublished: false, publishedAt: null }
    });
    // Also take the results back out of the Student App
    await prisma.resultSnapshot.updateMany({ where: { examId }, data: { releasedAt: null } });
    res.json({ message: 'Results unpublished successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
