const { Prisma } = require('@prisma/client');
const prisma = require('../lib/prisma'); // shared, small pool
const { gradeFor } = require('../lib/grades');
const { snapshotClass } = require('../lib/snapshots');
const { classFinalized } = require('../lib/examLock');
const { notConductedIds } = require('../lib/examSubjects');
const { partKeys, parseComponentMarks, sameComponentMarks, maxMarksUpdate, reconcileMarkOps } = require('../lib/components');

// Fetch exams for classes the teacher manages
exports.getExams = async (req, res) => {
  const teacherId = req.user.userId;
  try {
    const classes = await prisma.class.findMany({
      where: { classTeacherId: teacherId },
      select: { id: true }
    });

    if (classes.length === 0) {
      console.log(`[ClassTeacher] User ${teacherId} has no assigned classes.`);
      return res.json({ exams: [] });
    }

    const classIds = classes.map(c => c.id);
    console.log(`[ClassTeacher] User ${teacherId} assigned to classIds:`, classIds);

    // Get Open and Closed exams for these classes
    const exams = await prisma.exam.findMany({
      where: {
        OR: [
          { classId: { in: classIds } },
          { enrollments: { some: { classId: { in: classIds } } } }
        ],
        status: { in: ['Open', 'Closed'] }
      },
      include: {
        class: true,
        enrollments: { include: { class: true } },
        subjectConfigs: {
          include: { subject: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    
    console.log(`[ClassTeacher] Found ${exams.length} exams. Flatting...`);

    const examIds = exams.map(e => e.id);
    const marks = await prisma.mark.findMany({
      where: { examId: { in: examIds } },
      include: { student: true }
    });

    const assignedRows = await prisma.teacherSubjectAssignment.findMany({
      where: { classId: { in: classIds } }, select: { subjectId: true },
    });
    const assignedIds = new Set(assignedRows.map((a) => a.subjectId));

    const flattenedExams = [];
    for (const exam of exams) {
      const isInternal = exam.examType === 'INTERNAL_EXAM';
      const relevantClasses = isInternal 
        ? exam.enrollments.filter(e => classIds.includes(e.classId)).map(e => e.class)
        : (classIds.includes(exam.classId) ? [exam.class] : []);

      for (const cls of relevantClasses) {
        const studentsInClass = await prisma.student.findMany({ where: { classId: cls.id } });
        const studentCount = studentsInClass.length;
        const studentIds = studentsInClass.map(s => s.id);
        
        const allConfigs = exam.subjectConfigs.filter(c => c.subject.classId === cls.id);
        const skipIds = notConductedIds(allConfigs, assignedIds, marks.filter(m => m.examId === exam.id));
        const classConfigs = allConfigs.filter(c => !skipIds.has(c.subjectId));
        const notConducted = allConfigs.filter(c => skipIds.has(c.subjectId)).map(c => c.subject.name);
        const subjectReviews = classConfigs.map(config => {
          const subjectMarks = marks.filter(m => m.examId === exam.id && m.subjectId === config.subjectId && studentIds.includes(m.studentId));
          
          let pendingCount = 0;
          let submittedCount = 0;
          let approvedCount = 0;
          let rejectedCount = 0;

          subjectMarks.forEach(m => {
            if (m.status === 'Pending') pendingCount++;
            else if (m.status === 'SubmittedToClassTeacher') submittedCount++;
            else if (m.status === 'Approved') approvedCount++;
            else if (m.status === 'Rejected') rejectedCount++;
          });

          let status = 'Pending';
          if (subjectMarks.length < studentCount || pendingCount > 0) status = 'Pending';
          else if (rejectedCount > 0) status = 'Rejected';
          else if (approvedCount === studentCount && studentCount > 0) status = 'Approved';
          else if (submittedCount + approvedCount === studentCount && studentCount > 0) status = 'SubmittedToClassTeacher';

          return { subject: config.subject, status };
        });

        flattenedExams.push({ 
          ...exam, 
          class: cls, 
          targetClassId: cls.id,
          subjectReviews,
          notConducted
        });
      }
    }
    
    console.log(`[ClassTeacher] Flattened to ${flattenedExams.length} relevant exams.`);

    res.json({ exams: flattenedExams });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Aggregated view of all subjects and submission statuses for a specific exam
exports.getExamReview = async (req, res) => {
  const { id } = req.params;
  const teacherId = req.user.userId;
  // Get classId from query string (sent by frontend when clicking Review)
  const classId = req.query.classId;

  try {
    if (!classId) return res.status(400).json({ error: 'classId is required for multi-class exams.' });

    const exam = await prisma.exam.findUnique({
      where: { id: Number(id) },
      include: {
        subjectConfigs: {
          include: { subject: true }
        },
        enrollments: {
          where: { classId: Number(classId) }
        }
      }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found' });

    const examClass = await prisma.class.findUnique({
      where: { id: Number(classId) },
      include: {
        students: true,
        teacherAssignments: { include: { teacher: true } }
      }
    });

    if (!examClass) return res.status(404).json({ error: 'Class not found' });
    if (examClass.classTeacherId !== teacherId) {
      return res.status(403).json({ error: 'Not authorized for this class' });
    }

    // Get all marks for this exam and class
    const marks = await prisma.mark.findMany({
      where: { 
        examId: Number(id),
        student: { classId: Number(classId) }
      }
    });

    const studentCount = examClass.students.length;

    // Check which subjects were resubmitted (have a RESUBMIT audit log entry)
    const resubmitLogs = await prisma.auditLog.findMany({
      where: {
        tableName: 'marks',
        action: 'RESUBMIT',
        recordId: { startsWith: `exam:${id}:subject:` }
      }
    });
    const resubmittedSubjectIds = new Set(
      resubmitLogs.map(log => {
        const match = log.recordId.match(/subject:(\d+)/);
        return match ? Number(match[1]) : null;
      }).filter(Boolean)
    );

    const allConfigs = exam.subjectConfigs.filter(c => c.subject.classId === Number(classId));
    const skipIds = notConductedIds(allConfigs, new Set(examClass.teacherAssignments.map(a => a.subjectId)), marks);
    const classConfigs = allConfigs.filter(c => !skipIds.has(c.subjectId));
    const notConducted = allConfigs.filter(c => skipIds.has(c.subjectId)).map(c => c.subject.name);
    const subjectReviews = classConfigs.map(config => {
      const subjectId = config.subjectId;
      const subjectMarks = marks.filter(m => m.subjectId === subjectId);

      const assignment = examClass.teacherAssignments.find(a => a.subjectId === subjectId);
      const subjectTeacher = assignment ? assignment.teacher : null;

      let status = 'Pending';
      let pendingCount = 0;
      let submittedCount = 0;
      let approvedCount = 0;
      let rejectedCount = 0;

      subjectMarks.forEach(m => {
        if (m.status === 'Pending') pendingCount++;
        else if (m.status === 'SubmittedToClassTeacher') submittedCount++;
        else if (m.status === 'Approved') approvedCount++;
        else if (m.status === 'Rejected') rejectedCount++;
      });

      const totalMarks = subjectMarks.length;

      if (totalMarks < studentCount || pendingCount > 0) {
        status = 'Pending';
      } else if (rejectedCount > 0) {
        status = 'Rejected';
      } else if (approvedCount === studentCount && studentCount > 0) {
        status = 'Approved';
      } else if (submittedCount + approvedCount === studentCount && studentCount > 0) {
        status = 'SubmittedToClassTeacher';
      }

      return {
        configId: config.id,
        subject: config.subject,
        maxMarks: config.maxMarks,
        componentMaxMarks: config.componentMaxMarks,
        subjectTeacher,
        status,
        wasResubmitted: resubmittedSubjectIds.has(subjectId),
        stats: {
          totalStudents: studentCount,
          enteredMarks: totalMarks,
          pending: pendingCount,
          submitted: submittedCount,
          approved: approvedCount,
          rejected: rejectedCount
        }
      };
    });

    const enrollment = exam.enrollments && exam.enrollments.length > 0 ? exam.enrollments[0] : null;
    const isLocked = exam.isLocked || (enrollment && enrollment.status === 'Finalized');

    res.json({
      exam: { id: exam.id, name: exam.name, status: exam.status, isLocked },
      class: { id: examClass.id, name: examClass.name },
      subjectReviews,
      notConducted
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};


// Fetch marks for a specific subject
exports.getSubjectMarks = async (req, res) => {
  const { id, subjectId } = req.params;
  const classId = req.query.classId;

  try {
    const examClass = await prisma.class.findUnique({
      where: { id: Number(classId) }
    });

    if (!examClass || examClass.classTeacherId !== req.user.userId) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const students = await prisma.student.findMany({
      where: { classId: Number(classId) },
      orderBy: { rollNumber: 'asc' }
    });

    const marks = await prisma.mark.findMany({
      where: {
        examId: Number(id),
        subjectId: Number(subjectId),
        student: { classId: Number(classId) }
      }
    });

    const config = await prisma.examSubjectConfig.findUnique({
      where: { examId_subjectId: { examId: Number(id), subjectId: Number(subjectId) } },
      include: { subject: true }
    });

    if (!config) return res.status(404).json({ error: 'Subject config not found' });

    let highest = -1;
    let lowest = 999999;
    let sum = 0;
    let enteredCount = 0;

    const results = students.map(student => {
      const mark = marks.find(m => m.studentId === student.id);
      if (mark && mark.marksObtained !== null) {
        if (mark.marksObtained > highest) highest = mark.marksObtained;
        if (mark.marksObtained < lowest) lowest = mark.marksObtained;
        sum += mark.marksObtained;
        enteredCount++;
      }
      return {
        student,
        markRecord: mark || null,
        marksObtained: mark ? mark.marksObtained : null
      };
    });

    res.json({
      subject: config.subject,
      maxMarks: config.maxMarks,
      componentMaxMarks: config.componentMaxMarks,
      components: partKeys(config.componentMaxMarks),
      results,
      stats: {
        highest: enteredCount > 0 ? highest : null,
        lowest: enteredCount > 0 ? lowest : null,
        average: enteredCount > 0 ? Number((sum / enteredCount).toFixed(2)) : null
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Fetch full marksheet for a class
exports.getFullMarksheet = async (req, res) => {
  const { id } = req.params;
  const classId = req.query.classId;

  try {
    const exam = await prisma.exam.findUnique({
      where: { id: Number(id) },
      include: {
        subjectConfigs: { include: { subject: true } }
      }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found' });

    const students = await prisma.student.findMany({
      where: { classId: Number(classId) },
      orderBy: { rollNumber: 'asc' }
    });

    const marks = await prisma.mark.findMany({
      where: { 
        examId: Number(id),
        student: { classId: Number(classId) }
      },
      include: { subject: true }
    });

    // Compile results
    const results = students.map(student => {
      const studentMarks = marks.filter(m => m.studentId === student.id);
      let totalMarks = 0;
      let totalMax = 0;
      let allEntered = true;

      const classConfigs = exam.subjectConfigs.filter(c => c.subject.classId === Number(classId));
      
      const marksBySubject = {};
      classConfigs.forEach(config => {
        const markRecord = studentMarks.find(m => m.subjectId === config.subjectId);
        marksBySubject[config.subjectId] = markRecord || null;
        
        if (markRecord && markRecord.marksObtained !== null) {
          totalMarks += markRecord.marksObtained;
          totalMax += config.maxMarks;
        } else {
          allEntered = false;
        }
      });

      let percentage = 0;
      let grade = '—';
      if (allEntered && totalMax > 0) {
        percentage = Number(((totalMarks / totalMax) * 100).toFixed(2));
        grade = gradeFor(percentage);
      }

      return {
        student,
        marksBySubject,
        totalMarks: allEntered ? totalMarks : '—',
        percentage: allEntered ? percentage : '—',
        grade
      };
    });

    const classConfigs = exam.subjectConfigs.filter(c => c.subject.classId === Number(classId));

    res.json({
      exam,
      subjects: classConfigs.map(c => ({
        ...c.subject,
        maxMarks: c.maxMarks,
        componentMaxMarks: c.componentMaxMarks,
      })),
      results
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Edit a specific mark
exports.editMark = async (req, res) => {
  const { markId, componentMarks } = req.body;
  let { newMarks } = req.body;
  const teacherId = req.user.userId;

  try {
    const existingMark = await prisma.mark.findUnique({
      where: { id: Number(markId) },
      include: { 
        subject: { include: { class: true } },
        exam: true
      }
    });

    if (!existingMark) return res.status(404).json({ error: 'Mark not found' });
    
    // Security check: Only class teacher can edit marks during review
    if (existingMark.subject.class.classTeacherId !== teacherId) {
      return res.status(403).json({ error: 'Unauthorized to edit this mark.' });
    }

    if (await classFinalized(prisma, existingMark.examId, existingMark.subject.classId)) {
      return res.status(400).json({ error: 'Exam is locked.' });
    }

    // Must be in submitted or approved state for class teacher to be looking at it
    if (['Pending', 'Rejected'].includes(existingMark.status)) {
      return res.status(400).json({ error: 'Cannot edit marks that are not yet submitted to you.' });
    }

    // Mark as absent ("AB"): no marks
    if (req.body.absent === true || String(newMarks ?? '').trim().toUpperCase() === 'AB') {
      if (!existingMark.isAbsent) {
        await prisma.$transaction([
          prisma.mark.update({ where: { id: Number(markId) }, data: { marksObtained: null, isAbsent: true, componentMarks: Prisma.DbNull } }),
          prisma.auditLog.create({ data: {
            tableName: 'marks', recordId: String(markId), action: 'UPDATE',
            oldValue: { marksObtained: existingMark.marksObtained, componentMarks: existingMark.componentMarks },
            newValue: { isAbsent: true }, changedById: teacherId,
          } }),
        ]);
      }
      return res.json({ message: 'Marked absent' });
    }

    const config = await prisma.examSubjectConfig.findUnique({
      where: { examId_subjectId: { examId: existingMark.examId, subjectId: existingMark.subjectId } }
    });

    // Split subjects: edit the parts, the total follows. A submitted mark always
    // has every part filled, so the edited set must be complete too.
    let parts = null;
    if (config.componentMaxMarks) {
      try {
        const parsed = parseComponentMarks(componentMarks, config.componentMaxMarks);
        if (parsed.marksObtained === null) {
          return res.status(400).json({ error: 'Enter marks for every part.' });
        }
        parts = parsed.componentMarks;
        newMarks = parsed.marksObtained;
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    } else if (newMarks < 0 || newMarks > config.maxMarks) {
      return res.status(400).json({ error: `Marks must be between 0 and ${config.maxMarks}` });
    }

    const oldVal = existingMark.marksObtained;
    const partsChanged = parts && !sameComponentMarks(parts, existingMark.componentMarks);

    if (oldVal !== newMarks || partsChanged || existingMark.isAbsent) {
      await prisma.$transaction([
        prisma.mark.update({
          where: { id: Number(markId) },
          data: { marksObtained: newMarks, isAbsent: false, ...(parts ? { componentMarks: parts } : {}) }
        }),
        prisma.auditLog.create({
          data: {
            tableName: 'marks',
            recordId: String(markId),
            action: 'UPDATE',
            oldValue: { marksObtained: oldVal, componentMarks: existingMark.componentMarks },
            newValue: { marksObtained: newMarks, componentMarks: parts },
            changedById: teacherId
          }
        })
      ]);
    }

    res.json({ message: 'Mark updated successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Approve a subject's marks
exports.approveMarks = async (req, res) => {
  const { examId, subjectId } = req.body;
  const teacherId = req.user.userId;

  try {
    const subject = await prisma.subject.findUnique({
      where: { id: Number(subjectId) },
      include: { class: true }
    });

    if (!subject || subject.class.classTeacherId !== teacherId) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    if (await classFinalized(prisma, examId, subject.classId)) {
      return res.status(400).json({ error: 'This class is finalized. Ask the admin to send it back for review first.' });
    }

    await prisma.mark.updateMany({
      where: {
        examId: Number(examId),
        subjectId: Number(subjectId),
        status: 'SubmittedToClassTeacher'
      },
      data: {
        status: 'Approved',
        rejectionReason: null
      }
    });

    res.json({ message: 'Subject marks approved' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Reject a subject's marks
exports.rejectMarks = async (req, res) => {
  const { examId, subjectId, reason } = req.body;
  const teacherId = req.user.userId;

  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: 'Rejection reason is required' });
  }

  try {
    const subject = await prisma.subject.findUnique({
      where: { id: Number(subjectId) },
      include: { class: { include: { teacherAssignments: true } } }
    });

    if (!subject || subject.class.classTeacherId !== teacherId) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    if (await classFinalized(prisma, examId, subject.classId)) {
      return res.status(400).json({ error: 'This class is finalized. Ask the admin to send it back for review first.' });
    }

    await prisma.mark.updateMany({
      where: {
        examId: Number(examId),
        subjectId: Number(subjectId),
        status: { in: ['SubmittedToClassTeacher', 'Approved'] }
      },
      data: {
        status: 'Rejected',
        rejectionReason: reason
      }
    });

    const exam = await prisma.exam.findUnique({ where: { id: Number(examId) } });

    // Notify Subject Teacher
    const assignment = subject.class.teacherAssignments.find(a => a.subjectId === Number(subjectId));
    if (assignment) {
      await prisma.notification.create({
        data: {
          userId: assignment.teacherId,
          message: `Marks for ${subject.name} in "${exam.name}" were returned by the Class Teacher. Reason: ${reason}`,
          type: 'Warning'
        }
      });
    }

    res.json({ message: 'Subject marks rejected' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Finalize the exam for the class once all subjects are approved
exports.finalizeExam = async (req, res) => {
  const { id } = req.params;
  const teacherId = req.user.userId;
  const classId = req.query.classId;

  try {
    if (!classId) return res.status(400).json({ error: 'classId is required.' });

    const examClass = await prisma.class.findUnique({
      where: { id: Number(classId) },
      include: { students: true }
    });

    if (!examClass || examClass.classTeacherId !== teacherId) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const exam = await prisma.exam.findUnique({
      where: { id: Number(id) },
      include: { subjectConfigs: { include: { subject: true } } }
    });

    // Verify all subjects are fully approved
    const marks = await prisma.mark.findMany({
      where: { 
        examId: Number(id),
        student: { classId: Number(classId) }
      }
    });

    const allConfigs = exam.subjectConfigs.filter(c => c.subject.classId === Number(classId));
    const assigned = await prisma.teacherSubjectAssignment.findMany({ where: { classId: Number(classId) }, select: { subjectId: true } });
    const skipIds = notConductedIds(allConfigs, new Set(assigned.map(a => a.subjectId)), marks);
    const classConfigs = allConfigs.filter(c => !skipIds.has(c.subjectId));
    const studentCount = examClass.students.length;
    const requiredMarksCount = studentCount * classConfigs.length;

    const approvedCount = marks.filter(m => m.status === 'Approved').length;

    if (classConfigs.length === 0) {
      return res.status(400).json({ error: 'No subject has marks yet, so there is nothing to finalize.' });
    }
    if (approvedCount < requiredMarksCount) {
      return res.status(400).json({ error: 'Cannot finalize until all students have approved marks for all subjects.' });
    }

    // Subjects that were never examined drop out of this exam, so totals and percentages ignore them
    if (skipIds.size) {
      const ids = [...skipIds];
      await prisma.$transaction([
        prisma.examSubjectConfig.deleteMany({ where: { examId: Number(id), subjectId: { in: ids } } }),
        prisma.exam.update({ where: { id: Number(id) }, data: { skippedSubjectIds: [...new Set([...(exam.skippedSubjectIds || []), ...ids])] } }),
      ]);
    }

    if (exam.examType === 'INTERNAL_EXAM') {
      await prisma.examClassEnrollment.update({
        where: { examId_classId: { examId: Number(id), classId: Number(classId) } },
        data: { status: 'Finalized', isLocked: true }
      });

      const allEnrollments = await prisma.examClassEnrollment.findMany({
        where: { examId: Number(id) }
      });
      
      const allFinalized = allEnrollments.every(e => e.status === 'Finalized');
      if (allFinalized) {
        await prisma.exam.update({
          where: { id: Number(id) },
          data: { status: 'Closed', isLocked: true }
        });
      }
    } else {
      await prisma.exam.update({
        where: { id: Number(id) },
        data: { status: 'Closed', isLocked: true }
      });
    }

    // Keep a permanent copy of every student's result for the Performance Analyser
    await snapshotClass(prisma, Number(id), Number(classId))
      .catch((e) => console.error('[snapshots] finalize', e));

    const admins = await prisma.user.findMany({
      where: { roles: { has: 'Admin' } }
    });

    if (admins.length > 0) {
      await prisma.notification.createMany({
        data: admins.map(a => ({
          userId: a.id,
          message: `Class Teacher has finalized exam "${exam.name}" for ${examClass.name}. Ready for report card generation.`,
          type: 'Info'
        }))
      });
    }

    res.json({ message: 'Exam finalized successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Fetch the students belonging to the class teacher's assigned class
exports.getMyStudents = async (req, res) => {
  const teacherId = req.user.userId;
  try {
    // ?classId= picks one of the teacher's classes (e.g. the class of the exam being reviewed)
    const classes = await prisma.class.findMany({ where: { classTeacherId: teacherId }, select: { id: true, name: true } });
    if (!classes.length) return res.status(404).json({ error: 'No class assigned to this teacher.' });
    const wanted = Number(req.query.classId);
    const pick = classes.find((c) => c.id === wanted) || classes[0];
    const classData = await prisma.class.findUnique({ where: { id: pick.id }, include: { students: true } });
    const { byRoll } = require('../lib/rollOrder');

    res.json({
      classId: classData.id,
      className: classData.name,
      totalStudents: classData.students.length,
      students: classData.students.sort(byRoll),
      classes: classes.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Update max marks for a subject config — Class Teacher can edit before submission
exports.updateMaxMarks = async (req, res) => {
  const { configId } = req.params;
  const teacherId = req.user.userId;

  try {
    const config = await prisma.examSubjectConfig.findUnique({
      where: { id: Number(configId) },
      include: {
        exam: true,
        subject: { include: { class: true } }
      }
    });

    if (!config) return res.status(404).json({ error: 'Config not found' });
    if (config.exam.isLocked) return res.status(403).json({ error: 'Exam is locked.' });
    if (config.exam.status !== 'Open') return res.status(403).json({ error: 'Exam is not open.' });

    // Verify this teacher manages the class this subject belongs to
    if (config.subject.class.classTeacherId !== teacherId) {
      return res.status(403).json({ error: 'You are not the Class Teacher for this subject.' });
    }

    // Check no marks have been submitted for this subject yet
    const submittedMarks = await prisma.mark.findMany({
      where: {
        examId: config.examId,
        subjectId: config.subjectId,
        status: { in: ['SubmittedToClassTeacher', 'Approved'] }
      }
    });

    if (submittedMarks.length > 0) {
      return res.status(400).json({ error: 'Cannot change max marks after marks have been submitted.' });
    }

    let data;
    try {
      data = maxMarksUpdate(config, req.body);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    const marks = await prisma.mark.findMany({ where: { examId: config.examId, subjectId: config.subjectId } });
    await prisma.$transaction([
      prisma.examSubjectConfig.update({
        where: { id: Number(configId) },
        data: { maxMarks: data.maxMarks, componentMaxMarks: data.componentMaxMarks ?? Prisma.DbNull },
      }),
      ...reconcileMarkOps(prisma, marks, data.componentMaxMarks),
    ]);

    res.json({ message: 'Max marks updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

