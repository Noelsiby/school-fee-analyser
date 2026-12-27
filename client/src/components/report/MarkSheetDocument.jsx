/**
 * Class mark sheet as an A4 PDF (Exams → View results → Print).
 * A PDF has its own fixed margins, so nothing gets cut by the browser's print settings:
 * a student's row never splits, and the headings repeat on every page.
 *
 * Horizontal: subjects with parts get one small column per part (M, R, W, D, Total) — one line per student.
 * Vertical:   one column per subject, with the parts in small print under the mark.
 */
import { Document, Page, View, Text, Image, StyleSheet } from '@react-pdf/renderer';
import schoolLogo from '../../assets/school-logo-report.jpg';
import { SCHOOL, logoSrc } from '../../utils/school';
import { partKeys } from '../../utils/subjectParts';

const A4 = [595.28, 841.89];
const SIDE = 42;   // 1.5 cm left and right: some school printers cut off the edges
const MARGIN = 30; // about 1 cm top and bottom
const LINE = '#333333';
const SHADE = '#e5e7eb';
const BOLD = 'Helvetica-Bold';
const whole = (word) => [word]; // never break a word with a hyphen

const s = StyleSheet.create({
  page: { paddingTop: MARGIN, paddingHorizontal: SIDE, paddingBottom: MARGIN + 14, fontFamily: 'Helvetica', color: '#000' },
  head: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: LINE, paddingBottom: 6, marginBottom: 6 },
  logo: { width: 44, height: 49 },
  headText: { flex: 1, alignItems: 'center' },
  school: { fontFamily: BOLD, fontSize: 16 },
  exam: { fontFamily: BOLD, fontSize: 11, marginTop: 3 },
  year: { fontSize: 8.5, marginTop: 2 },
  classLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 },
  className: { fontFamily: BOLD, fontSize: 11 },
  small: { fontSize: 8 },
  row: { flexDirection: 'row', borderLeftWidth: 0.7, borderColor: LINE },
  cell: { borderRightWidth: 0.7, borderBottomWidth: 0.7, borderColor: LINE, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 0.5 },
  headCell: { backgroundColor: SHADE },
  footer: { position: 'absolute', left: SIDE, right: SIDE, bottom: MARGIN - 6, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7 },
});

const show = (v) => (v === null || v === undefined || v === '' ? '–' : String(v));
const short = (key) => (key === 'Main' ? 'M' : key.charAt(0));

function Cell({ w, children, size = 8, bold, head, left, style }) {
  return (
    <View style={[s.cell, head ? s.headCell : null, { width: w }, left ? { alignItems: 'flex-start', paddingLeft: 3 } : null, style]}>
      {children !== undefined && <Text hyphenationCallback={whole} style={{ fontSize: size, fontFamily: bold ? BOLD : 'Helvetica', textAlign: left ? 'left' : 'center' }}>{children}</Text>}
    </View>
  );
}

/** Font size that lets the longest word of a heading fit its column. */
const headSize = (name, width, max = 7.5) => Math.max(4, Math.min(max, (width - 2) / (Math.max(...name.split(/\s+/).map((w) => w.length)) * 0.68)));

function ClassPage({ cls, exam, landscape, passMark, generatedOn }) {
  const size = landscape ? [A4[1], A4[0]] : A4;
  const width = size[0] - SIDE * 2 - 1;
  const subjects = cls.subjects;
  const anyParts = subjects.some((x) => x.componentMaxMarks);
  const split = landscape && anyParts; // parts side by side

  const fixed = { rank: 22, roll: 22, total: 32, pct: 36, grade: 24 };
  const nameW = landscape ? 142 : subjects.length > 10 ? 112 : 140;
  const marksW = width - nameW - Object.values(fixed).reduce((a, b) => a + b, 0);
  // Relative widths: a part column counts 1, a "total" column 1.25, a subject without parts 2
  const colsOf = (x) => (split
    ? (x.componentMaxMarks ? [...partKeys(x.componentMaxMarks).map((k) => ({ key: k, weight: 1 })), { key: null, weight: 1.25 }] : [{ key: null, weight: 2 }])
    : [{ key: null, weight: 1 }]);
  const unit = marksW / subjects.reduce((n, x) => n + colsOf(x).reduce((m, c) => m + c.weight, 0), 0);
  const widthOf = (x) => colsOf(x).reduce((m, c) => m + c.weight, 0) * unit;
  const fs = split || subjects.length > 11 ? 6.5 : 8; // mark font size
  const rowH = split ? 13.5 : anyParts ? 19 : 14;

  const failed = (mark, max) => typeof mark === 'number' && max > 0 && Math.round((mark / max) * 100) < passMark;
  const maxTotal = cls.results[0]?.totalMaxMarks ?? '';

  return (
    <Page size={size} style={s.page}>
      {/* School header, class line and table headings repeat on every page */}
      <View fixed>
        <View style={s.head}>
          <Image src={logoSrc(schoolLogo, true)} style={s.logo} />
          <View style={s.headText}>
            <Text style={s.school}>{SCHOOL.name}</Text>
            <Text style={s.exam}>{exam.name} — Results</Text>
            <Text style={s.year}>Academic Year {SCHOOL.academicYear}</Text>
          </View>
          <View style={s.logo} />
        </View>
        <View style={s.classLine}>
          <Text style={s.className}>{cls.className}</Text>
          <Text style={s.small}>{cls.results.length} students · {subjects.length} subjects{split ? '   |   M = Main, R = Reading, W = Writing, D = Dictation' : anyParts ? '   |   Small print: Main · parts' : ''}</Text>
        </View>
        <View style={[s.row, { borderTopWidth: 0.7, minHeight: 30 }]}>
          <Cell w={fixed.rank} head bold size={6.5}>Rank</Cell>
          <Cell w={fixed.roll} head bold size={6.5}>Roll</Cell>
          <Cell w={nameW} head bold left>Student Name</Cell>
          {subjects.map((x) => {
            const w = widthOf(x);
            const title = (
              <Text hyphenationCallback={whole} style={{ fontFamily: BOLD, fontSize: headSize(x.name, w), textAlign: 'center' }}>{x.name}</Text>
            );
            if (split && x.componentMaxMarks) {
              return (
                <View key={x.id} style={[s.headCell, { width: w }]}>
                  <View style={[s.cell, { flexGrow: 1, paddingVertical: 2 }]}>{title}</View>
                  <View style={{ flexDirection: 'row' }}>
                    {colsOf(x).map((c) => (
                      <View key={c.key || 'total'} style={[s.cell, { width: c.weight * unit, paddingVertical: 1.5 }]}>
                        <Text style={{ fontSize: 5.5, fontFamily: BOLD }}>{c.key ? short(c.key) : 'Tot'}</Text>
                        <Text style={{ fontSize: 5.5 }}>{c.key ? x.componentMaxMarks[c.key] : x.maxMarks}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              );
            }
            return (
              <View key={x.id} style={[s.cell, s.headCell, { width: w }]}>
                {title}
                <Text style={{ fontSize: 6 }}>/{x.maxMarks}</Text>
              </View>
            );
          })}
          <View style={[s.cell, s.headCell, { width: fixed.total }]}>
            <Text style={{ fontFamily: BOLD, fontSize: 7 }}>Total</Text>
            <Text style={{ fontSize: 6 }}>/{maxTotal}</Text>
          </View>
          <Cell w={fixed.pct} head bold size={7}>%</Cell>
          <Cell w={fixed.grade} head bold size={6}>Grade</Cell>
        </View>
      </View>

      {cls.results.map((row) => (
        <View key={row.student.id} style={[s.row, { minHeight: rowH }]} wrap={false}>
          <Cell w={fixed.rank} size={7.5}>{show(row.rank)}</Cell>
          <Cell w={fixed.roll} size={7.5}>{show(row.student.rollNumber)}</Cell>
          <Cell w={nameW} left size={landscape ? 7.5 : 7}>{row.student.name}</Cell>
          {subjects.map((x) => {
            const mark = row.subjects[x.id];
            const parts = x.componentMaxMarks ? row.components?.[x.id] : null;
            return colsOf(x).map((c) => {
              const w = c.weight * unit;
              if (c.key) return <Cell key={`${x.id}-${c.key}`} w={w} size={fs}>{mark === 'AB' ? '–' : show(parts?.[c.key])}</Cell>;
              const bad = failed(mark, x.maxMarks);
              return (
                <View key={x.id} style={[s.cell, { width: w }, split ? { backgroundColor: '#f3f4f6' } : null]}>
                  <Text style={{ fontSize: fs, fontFamily: bad || split || parts ? BOLD : 'Helvetica', textDecoration: bad ? 'underline' : 'none' }}>{show(mark)}</Text>
                  {!split && parts && mark !== 'AB' && (
                    <Text style={{ fontSize: Math.max(3.8, Math.min(6, w / 5.2)), marginTop: 1 }}>{partKeys(parts).map((k) => parts[k] ?? '–').join('·')}</Text>
                  )}
                </View>
              );
            });
          })}
          <Cell w={fixed.total} bold size={7.5}>{show(row.totalMarks)}</Cell>
          <Cell w={fixed.pct} bold size={7.5}>{row.percentage === null || row.percentage === undefined ? '–' : `${row.percentage}%`}</Cell>
          <Cell w={fixed.grade} bold size={7.5}>{show(row.grade)}</Cell>
        </View>
      ))}

      <View style={s.footer} fixed>
        <Text>Underlined = below the pass mark ({passMark}%) · AB = absent</Text>
        <Text render={({ pageNumber, totalPages }) => `Printed ${generatedOn}   ·   Page ${pageNumber} of ${totalPages}`} />
      </View>
    </Page>
  );
}

/** `classes`: finalized classes from the results page, rows already in order and carrying `rank`. */
export default function MarkSheetDocument({ exam, classes, paper, passMark }) {
  const generatedOn = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return (
    <Document title={`${exam.name} — Results`} author={SCHOOL.name}>
      {classes.map((cls) => (
        <ClassPage key={cls.classId} cls={cls} exam={exam} landscape={paper === 'landscape'} passMark={passMark} generatedOn={generatedOn} />
      ))}
    </Document>
  );
}
