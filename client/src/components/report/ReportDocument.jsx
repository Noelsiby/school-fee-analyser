import { Document, Page, View, Text, Image, StyleSheet } from '@react-pdf/renderer';
import schoolLogo from '../../assets/school-logo-report.jpg'; // small JPEG copy so multi-page PDFs stay light
import watermarkLogo from '../../assets/school-logo-watermark.jpg'; // pale black-and-white logo for the page centre
import { SCHOOL, logoSrc, pdfBrand } from '../../utils/school';

/*
 * Progress report PDF: one page per student, on any paper size in PAPER_SIZES.
 * The layout is designed for A4 and scaled to fit the chosen paper, so each card stays on one page.
 * `report` is the response of GET /api/students/reports/exams/:examId/classes/:classId?photos=1
 */

// Paper sizes in PDF points (1/72 inch).
export const PAPER_SIZES = {
  A4:     { label: 'A4',     size: [595.28, 841.89] },
  A3:     { label: 'A3',     size: [841.89, 1190.55] },
  A5:     { label: 'A5',     size: [419.53, 595.28] },
  LETTER: { label: 'Letter', size: [612, 792] },
  LEGAL:  { label: 'Legal',  size: [612, 1008] },
};
const [A4_W, A4_H] = PAPER_SIZES.A4.size;

// Print-friendly: all text in one near-black ink (clear on black-and-white printers),
// one font (Helvetica), dark lines. Navy is only used for the table header background.
const NAVY = pdfBrand(); // the school's colour
const GOLD = '#b8860b';
const INK = '#111111';
const MUTED = INK;
const LINE = '#4b5563';
const SOFT = '#f3f4f6';
const GRID = '#4b5563'; // table lines

const PARTS = ['Reading', 'Writing', 'Dictation'];

const BASE = {
  page: { padding: 26, fontFamily: 'Helvetica', fontSize: 8.5, color: INK },

  // Header
  header: { flexDirection: 'row', alignItems: 'center', paddingBottom: 8 },
  logo: { width: 84, height: 94, marginRight: 4, objectFit: 'contain' },
  schoolBlock: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  schoolName: { fontFamily: 'Helvetica-Bold', fontSize: 20, color: INK, letterSpacing: 0.1, textAlign: 'center' },
  schoolPlace: { fontFamily: 'Helvetica-Bold', fontSize: 10.5, color: INK, marginTop: 3, textAlign: 'center' },
  logoSpace: { width: 88 }, // balances the logo so the school name sits in the middle
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 },
  titlePill: { backgroundColor: NAVY, color: 'white', fontFamily: 'Helvetica-Bold', fontSize: 9.5, paddingVertical: 3, paddingHorizontal: 9, borderRadius: 3, letterSpacing: 1 },
  examName: { fontFamily: 'Helvetica-Bold', fontSize: 11, color: INK },
  year: { fontFamily: 'Helvetica-Bold', fontSize: 9, color: INK },
  goldRule: { height: 2.5, backgroundColor: GOLD, marginBottom: 7 },

  sectionTitle: { fontFamily: 'Helvetica-Bold', fontSize: 9.5, color: INK, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.8 },

  // Student details
  bio: { flexDirection: 'row', borderWidth: 1, borderColor: LINE, borderRadius: 4, padding: 8, paddingBottom: 5, marginBottom: 8 },
  photoBox: { width: 74, height: 90, borderWidth: 1, borderColor: LINE, borderRadius: 3, marginLeft: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: SOFT },
  photo: { width: 72, height: 88, objectFit: 'cover', borderRadius: 2 },
  bioGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap' },
  field: { width: '33.33%', paddingRight: 6, marginBottom: 4 },
  fieldWide: { width: '100%', paddingRight: 6, marginBottom: 4 },
  label: { fontSize: 7.5, color: INK, textTransform: 'uppercase', letterSpacing: 0.4 },
  value: { fontFamily: 'Helvetica-Bold', fontSize: 10, color: INK, marginTop: 1, minHeight: 12 },
  studentName: { fontFamily: 'Helvetica-Bold', fontSize: 13.5, color: INK, marginTop: 1 },

  // Marks table
  table: { borderWidth: 1, borderColor: GRID, borderRadius: 3, marginBottom: 10 },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: GRID, minHeight: 22, alignItems: 'stretch' },
  th: { backgroundColor: NAVY, color: 'white', fontFamily: 'Helvetica-Bold', fontSize: 8.5, textAlign: 'center', paddingVertical: 5 },
  td: { textAlign: 'center', paddingVertical: 5, fontSize: 10 },
  vline: { borderRightWidth: 1, borderRightColor: GRID },
  thLine: { borderRightWidth: 1, borderRightColor: '#ffffff' },
  colSubject: { width: '19%', textAlign: 'left', paddingLeft: 6 },
  subjectName: { fontFamily: 'Helvetica-Bold', fontSize: 11 },
  colPart: { width: '9.5%' },
  colTotal: { width: '11%' },
  colGrade: { width: '7%' },
  colPoints: { width: '8%' },
  colRemark: { width: '17%', textAlign: 'left', paddingLeft: 5, fontSize: 8 },
  totalRow: { backgroundColor: '#e5e7eb', fontFamily: 'Helvetica-Bold', minHeight: 26 },
  totalText: { fontFamily: 'Helvetica-Bold', fontSize: 12.5, paddingVertical: 6 },
  dash: { color: INK },
  of: { color: INK, fontSize: 9 },

  // Summary
  summary: { flexDirection: 'row', marginBottom: 8 },
  card: { flex: 1, borderWidth: 1, borderColor: LINE, borderRadius: 4, paddingVertical: 6, alignItems: 'center', marginRight: 6 },
  cardLast: { marginRight: 0 },
  cardValue: { fontFamily: 'Helvetica-Bold', fontSize: 15, color: INK },
  cardLabel: { fontFamily: 'Helvetica-Bold', fontSize: 7.5, color: INK, textTransform: 'uppercase', letterSpacing: 0.3, marginTop: 3 },

  // Attendance + remarks
  twoCol: { flexDirection: 'row', marginBottom: 8 },
  attendance: { flex: 1.15, marginRight: 8 },
  remarks: { flex: 1 },
  blankRow: { minHeight: 20 },
  remarkLine: { borderBottomWidth: 1, borderBottomColor: GRID, height: 20 },

  // Signatures
  signatures: { flexDirection: 'row', marginTop: 34 },
  sign: { flex: 1, alignItems: 'center', marginHorizontal: 10 },
  signLine: { borderTopWidth: 1, borderTopColor: INK, width: '100%', marginBottom: 3 },
  signLabel: { fontFamily: 'Helvetica-Bold', fontSize: 9, color: INK },
  signName: { fontSize: 8.5, color: INK, marginTop: 1 },

  footer: { marginTop: 14, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7.5, color: INK },
  photoHint: { color: INK, fontSize: 8 },
  progress: { fontSize: 8, color: INK, marginTop: -3, marginBottom: 7 },
  progressLabel: { fontFamily: 'Helvetica-Bold', color: INK, fontSize: 7.5, letterSpacing: 0.6 },
};

// Classes with many subjects (e.g. Class 8 and 9): the same card, a little tighter, so it still
// fits on one page. Only spacing shrinks (row height, gaps, signature space); the fonts stay.
// Classes with up to ROOMY subjects keep the normal layout.
const ROOMY = 6;
const TIGHT = {
  header: { paddingBottom: 4 },
  logo: { width: 76, height: 85 },
  goldRule: { marginBottom: 5 },
  titleRow: { marginBottom: 6 },
  bio: { padding: 6, paddingBottom: 3, marginBottom: 6 },
  photoBox: { width: 68, height: 82 },
  photo: { width: 66, height: 80 },
  field: { marginBottom: 2 },
  fieldWide: { marginBottom: 2 },
  table: { marginBottom: 7 },
  th: { paddingVertical: 3.5 },
  td: { paddingVertical: 3 },
  totalText: { paddingVertical: 4 },
  summary: { marginBottom: 6 },
  card: { paddingVertical: 4 },
  twoCol: { marginBottom: 4 },
  remarkLine: { height: 17 },
  signatures: { marginTop: 22 },
  footer: { marginTop: 8 },
};
// Even more subjects: the rows get a little shorter still.
const TIGHTER = { ...TIGHT, td: { paddingVertical: 2 }, th: { paddingVertical: 3 }, signatures: { marginTop: 16 } };

// Style values that are not sizes, so they must not be scaled.
const UNSCALED = new Set(['flex', 'opacity']);
const scaleStyle = (style, k) =>
  Object.fromEntries(Object.entries(style).map(([key, v]) => [key, typeof v === 'number' && !UNSCALED.has(key) ? v * k : v]));

/**
 * About how tall one student's card is, in A4 points. Longer than an A4 page (842) when there are
 * many subjects, long subject names or many earlier exams; the card is then scaled down to fit.
 * Measured from the layout, with a little to spare.
 */
function cardHeight(subjects, result) {
  const exams = result?.history?.length || 0;
  const historyLines = Math.max(0, Math.ceil(exams / 5) - 1); // the PROGRESS line wrapping
  const longNames = subjects.filter((x) => x.name.length > 13).length; // these take a second line
  const rows = subjects.length <= ROOMY ? 866 : 660 + 22.5 * subjects.length;
  return Math.max(A4_H, rows + 14 * longNames + 10 * historyLines);
}

const stylesCache = {};
/** Styles for a paper size: the A4 design scaled so the whole card fits one page of it. */
function stylesFor(paper, subjectCount = 0, need = A4_H) {
  const fit = subjectCount > ROOMY + 3 ? 'tighter' : subjectCount > ROOMY ? 'tight' : 'normal';
  const key = `${paper}:${fit}:${Math.round(need)}`;
  if (!stylesCache[key]) {
    const extra = fit === 'tighter' ? TIGHTER : fit === 'tight' ? TIGHT : {};
    const base = Object.fromEntries(Object.entries(BASE).map(([name, st]) => [name, { ...st, ...extra[name] }]));
    const [w, h] = (PAPER_SIZES[paper] || PAPER_SIZES.A4).size;
    const k = Math.min(w / A4_W, h / need);
    const wmW = 330 * k, wmH = SCHOOL.logo ? wmW : wmW * (466 / 420); // the built-in watermark image is 420×466; an uploaded logo is fitted into a square
    stylesCache[key] = {
      size: [w, h],
      s: StyleSheet.create({
        ...Object.fromEntries(Object.entries(base).map(([name, st]) => [name, scaleStyle(st, k)])),
        watermark: { position: 'absolute', width: wmW, height: wmH, left: (w - wmW) / 2, top: (h - wmH) / 2, objectFit: 'contain', opacity: SCHOOL.logo ? 0.07 : 1 },
      }),
    };
  }
  return stylesCache[key];
}

const show = (v) => (v === null || v === undefined || v === '' ? null : String(v));

function Field({ s, label, value, wide }) {
  return (
    <View style={wide ? s.fieldWide : s.field}>
      <Text style={s.label}>{label}</Text>
      <Text style={s.value}>{show(value) ?? ' '}</Text>
    </View>
  );
}

function Cell({ s, value, of, style }) {
  if (value === null || value === undefined) return <Text style={[s.td, style, s.dash]}>—</Text>;
  return (
    <Text style={[s.td, style]}>
      {value}{of !== undefined && <Text style={s.of}> /{of}</Text>}
    </Text>
  );
}

const cellW = (w, last) => ({ width: w, ...(last ? {} : { borderRightWidth: 1, borderRightColor: GRID }) });

/**
 * Attendance on the report card:
 *  1. typed in by the admin for this exam -> Working days / Days present / %
 *  2. else daily attendance taken in the app -> the last 3 months + this year
 *  3. else one blank row to fill in by hand
 */
function Attendance({ s, result }) {
  const ex = result.examAttendance;
  const months = !ex && result.attendance?.months;
  if (months) {
    const a = result.attendance;
    return (
      <View style={s.table}>
        <View style={[s.tr, { borderBottomWidth: 0 }]}>
          <Text style={[s.th, s.thLine, { width: '34%' }]}>Month</Text>
          <Text style={[s.th, s.thLine, { width: '33%' }]}>Working Days</Text>
          <Text style={[s.th, { width: '33%' }]}>Days Present</Text>
        </View>
        {months.slice(0, 3).map((m) => (
          <View key={m.label} style={[s.tr, s.blankRow]}>
            <Text style={[s.td, cellW('34%')]}>{m.label}</Text>
            <Text style={[s.td, cellW('33%')]}>{m.days}</Text>
            <Text style={[s.td, cellW('33%', true)]}>{m.present}</Text>
          </View>
        ))}
        <View style={[s.tr, s.blankRow, s.totalRow, { borderBottomWidth: 0 }]}>
          <Text style={[s.td, cellW('34%'), { fontFamily: 'Helvetica-Bold' }]}>THIS YEAR</Text>
          <Text style={[s.td, cellW('33%'), { fontFamily: 'Helvetica-Bold' }]}>{a.total.days}</Text>
          <Text style={[s.td, cellW('33%', true), { fontFamily: 'Helvetica-Bold' }]}>
            {a.total.present}{a.total.percent !== null ? ` (${a.total.percent}%)` : ''}
          </Text>
        </View>
      </View>
    );
  }
  return (
    <View style={s.table}>
      <View style={[s.tr, { borderBottomWidth: 0 }]}>
        <Text style={[s.th, s.thLine, { width: '34%' }]}>Working Days</Text>
        <Text style={[s.th, s.thLine, { width: '33%' }]}>Days Present</Text>
        <Text style={[s.th, { width: '33%' }]}>Attendance %</Text>
      </View>
      <View style={[s.tr, s.totalRow, { borderBottomWidth: 0 }]}>
        <Text style={[s.td, s.totalText, cellW('34%')]}>{ex ? ex.workingDays : ''}</Text>
        <Text style={[s.td, s.totalText, cellW('33%')]}>{ex && ex.present !== null ? ex.present : ''}</Text>
        <Text style={[s.td, s.totalText, cellW('33%', true)]}>{ex && ex.percent !== null ? `${ex.percent}%` : ''}</Text>
      </View>
    </View>
  );
}

function StudentPage({ report, result, generatedOn, paper }) {
  const { s, size } = stylesFor(paper, report.subjects.length, cardHeight(report.subjects, result));
  const st = result.student;
  return (
    <Page size={size} style={s.page}>
      {/* Pale school logo in the middle of the page, behind everything */}
      <Image src={logoSrc(watermarkLogo, true)} style={s.watermark} fixed />

      {/* Header */}
      <View style={s.header}>
        <Image src={logoSrc(schoolLogo, true)} style={s.logo} />
        <View style={s.schoolBlock}>
          <Text style={s.schoolName}>{SCHOOL.name.toUpperCase()}</Text>
          <Text style={s.schoolPlace}>{SCHOOL.address}</Text>
          <Text style={s.schoolPlace}>Ph: {SCHOOL.phones.join('  ·  ')}</Text>
        </View>
        <View style={s.logoSpace} />
      </View>
      <View style={s.goldRule} />
      <View style={s.titleRow}>
        <Text style={s.titlePill}>PROGRESS REPORT</Text>
        <Text style={s.examName}>{report.exam.name}</Text>
        <Text style={s.year}>Academic Year {SCHOOL.academicYear}</Text>
      </View>

      {/* Student details */}
      <Text style={s.sectionTitle}>Student Details</Text>
      <View style={s.bio}>
        <View style={s.bioGrid}>
          <View style={s.fieldWide}>
            <Text style={s.label}>Name</Text>
            <Text style={s.studentName}>{st.name}</Text>
          </View>
          <Field s={s} label="Father's / Guardian's Name" value={st.fatherName} />
          <Field s={s} label="Class" value={report.class.name} />
          <Field s={s} label="Section" value={st.section} />
          <Field s={s} label="Roll No." value={st.rollNumber} />
          <Field s={s} label="Cell" value={st.parentPhone} />
          <Field s={s} label="Address" value={st.address} wide />
        </View>
        <View style={s.photoBox}>
          {st.photo ? <Image src={st.photo} style={s.photo} /> : <Text style={s.photoHint}>Photo</Text>}
        </View>
      </View>

      {/* Marks */}
      <Text style={s.sectionTitle}>Academic Performance — {report.exam.name}</Text>
      <View style={s.table}>
        <View style={[s.tr, { borderBottomWidth: 0 }]}>
          <Text style={[s.th, s.colSubject, s.thLine, { textAlign: 'left' }]}>Subject</Text>
          <Text style={[s.th, s.colPart, s.thLine]}>Marks</Text>
          {PARTS.map((p) => <Text key={p} style={[s.th, s.colPart, s.thLine]}>{p}</Text>)}
          <Text style={[s.th, s.colTotal, s.thLine]}>Total</Text>
          <Text style={[s.th, s.colGrade, s.thLine]}>Grade</Text>
          <Text style={[s.th, s.colPoints, s.thLine]}>Points</Text>
          {/* Remarks: left blank for the teacher to write */}
          <Text style={[s.th, s.colRemark, { fontSize: s.th.fontSize, textAlign: 'left' }]}>Remarks</Text>
        </View>
        {report.subjects.map((sub, i) => {
          const r = result.subjects[i];
          const cmm = sub.componentMaxMarks;
          return (
            <View key={sub.id} style={s.tr}>
              <Text style={[s.td, s.colSubject, s.subjectName, s.vline]}>{sub.name}</Text>
              <Cell s={s} value={r.absent ? 'AB' : r.main} of={r.absent ? undefined : (cmm ? cmm.Main : sub.maxMarks)} style={[s.colPart, s.vline]} />
              {PARTS.map((p) => (
                <Cell s={s} key={p} value={cmm && p in cmm ? r.parts[p] : null} of={cmm && p in cmm ? cmm[p] : undefined} style={[s.colPart, s.vline]} />
              ))}
              <Cell s={s} value={r.absent ? 'AB' : r.total} of={r.absent ? undefined : sub.maxMarks} style={[s.colTotal, s.vline, { fontFamily: 'Helvetica-Bold' }]} />
              <Cell s={s} value={r.grade} style={[s.colGrade, s.vline, { fontFamily: 'Helvetica-Bold' }]} />
              <Cell s={s} value={r.points} style={[s.colPoints, s.vline]} />
              <Text style={[s.td, s.colRemark]} />
            </View>
          );
        })}
        <View style={[s.tr, s.totalRow, { borderBottomWidth: 0 }]}>
          <Text style={[s.td, s.colSubject, s.totalText, s.vline]}>TOTAL</Text>
          <Text style={[s.td, s.vline, { width: '38%' }]} />
          <Cell s={s} value={result.total} of={result.maxTotal} style={[s.colTotal, s.totalText, s.vline]} />
          <Cell s={s} value={result.grade} style={[s.colGrade, s.totalText, s.vline]} />
          <Cell s={s} value={result.gpa} style={[s.colPoints, s.totalText, s.vline]} />
          <Text style={[s.td, s.colRemark]} />
        </View>
      </View>

      {/* Summary */}
      <View style={s.summary}>
        <View style={s.card}><Text style={s.cardValue}>{result.total !== null ? `${result.total}/${result.maxTotal}` : '—'}</Text><Text style={s.cardLabel}>Total Marks</Text></View>
        <View style={s.card}><Text style={s.cardValue}>{result.percentage !== null ? `${result.percentage}%` : '—'}</Text><Text style={s.cardLabel}>Percentage</Text></View>
        <View style={s.card}><Text style={s.cardValue}>{show(result.gpa) ?? '—'}</Text><Text style={s.cardLabel}>Average Points (GPA)</Text></View>
        <View style={s.card}><Text style={s.cardValue}>{show(result.grade) ?? '—'}</Text><Text style={s.cardLabel}>Average Grade</Text></View>
        <View style={[s.card, s.cardLast]}><Text style={s.cardValue}>{show(report.highestGpa) ?? '—'}</Text><Text style={s.cardLabel}>Highest GPA in Class</Text></View>
      </View>

      {/* Progress across exams (when earlier results exist) */}
      {result.history?.length > 1 && (
        <Text style={s.progress}>
          <Text style={s.progressLabel}>PROGRESS  </Text>
          {result.history.map((h) => `${h.examName} ${h.percentage}%`).join('   ·   ')}
        </Text>
      )}

      {/* Attendance (from the app, or filled in by hand) + remarks */}
      <View style={s.twoCol}>
        <View style={s.attendance}>
          <Text style={s.sectionTitle}>Attendance</Text>
          <Attendance s={s} result={result} />
        </View>
        <View style={s.remarks}>
          <Text style={s.sectionTitle}>Remarks</Text>
          {[0, 1, 2, 3].map((k) => <View key={k} style={s.remarkLine} />)}
        </View>
      </View>

      {/* Signatures */}
      <View style={s.signatures}>
        <View style={s.sign}>
          <View style={s.signLine} />
          <Text style={s.signLabel}>Class Teacher</Text>
          {report.class.classTeacher && <Text style={s.signName}>{report.class.classTeacher}</Text>}
        </View>
        <View style={s.sign}>
          <View style={s.signLine} />
          <Text style={s.signLabel}>Principal / Headmaster</Text>
        </View>
        <View style={s.sign}>
          <View style={s.signLine} />
          <Text style={s.signLabel}>Parent / Guardian</Text>
        </View>
      </View>

      <View style={s.footer}>
        <Text>{SCHOOL.name} · {report.class.name} · Roll {st.rollNumber}</Text>
        <Text>Generated on {generatedOn}</Text>
      </View>
    </Page>
  );
}

export default function ReportDocument({ report, paper = 'A4' }) {
  const generatedOn = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return (
    <Document title={`${report.exam.name} — ${report.class.name} — Progress Report`} author={SCHOOL.name}>
      {report.results.map((result) => (
        <StudentPage key={result.student.id} report={report} result={result} generatedOn={generatedOn} paper={paper} />
      ))}
    </Document>
  );
}
