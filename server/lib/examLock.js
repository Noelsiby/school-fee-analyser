/**
 * examLock.js — is one class's part of an exam finalized (closed for changes)?
 * A school-wide exam (INTERNAL_EXAM) is finalized class by class, so when the admin sends one
 * class back for review the exam opens again, but the other finalized classes must stay closed.
 */
async function classFinalized(prisma, examId, classId) {
  const exam = await prisma.exam.findUnique({ where: { id: Number(examId) }, select: { examType: true, isLocked: true } });
  if (!exam) return false;
  if (exam.isLocked) return true;
  if (exam.examType !== 'INTERNAL_EXAM') return false;
  const e = await prisma.examClassEnrollment.findUnique({
    where: { examId_classId: { examId: Number(examId), classId: Number(classId) } }, select: { status: true },
  });
  return e?.status === 'Finalized';
}

module.exports = { classFinalized };
