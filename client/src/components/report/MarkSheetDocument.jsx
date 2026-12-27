/**
 * Class mark sheet as an A4 PDF (Exams → View results → Print).
 * A PDF has its own fixed margins, so nothing gets cut by the browser's print settings:
 * a student's row never splits, and the headings repeat on every page.
 *
 * Subjects with parts always get one labeled column per part (M, R, W, D, Total), in both directions.
 *
 * Normally every subject is on one sheet, sized to the chosen paper (A4, Legal, Letter, A3). Rows
 * shrink or stretch so the class fits the page. "Bigger text" instead spreads many subjects over
 * more sheets, with Name and Total repeated on each.
 */
import { Document, Page, View, Text, Image, StyleSheet } from '@react-pdf/renderer';
import schoolLogo from '../../assets/school-logo-report.jpg';
import { SCHOOL, logoSrc } from '../../utils/school';
import { partKeys } from '../../utils/subjectParts';

// Upright paper sizes in PDF points; the keys match the app's paper choices
const SHEETS = { A4: [595.28, 841.89], LEGAL: [612, 1008], LETTER: [612, 792], A3: [841.89, 1190.55] };
const SIDE = 30;   // about 1 cm on every side: inside what printers can print
const MARGIN = 26;
const LINE = '#333333';
const SHADE = '#e5e7eb';
const BOLD = 'Helvetica-Bold';
const whole = (word) => [word]; // never break a word with a hyphen

const s = StyleSheet.create({
  page: { paddingTop: MARGIN, paddingHorizontal: SIDE, paddingBottom: MARGIN + 14, fontFamily: 'Helvetica', color: '#000' },
  head: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: LINE, paddingBottom: 4, marginBottom: 4 },
  logo: { width: 40, height: 45 },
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
const headSize = (name, width, max = 7.5) => Math.max(4, Math.min(max, (width - 3) / (Math.max(...name.split(/\s+/).map((w) => w.length)) * 0.74)));

// Relative column widths: a part counts 1, a "total" column 1.5, a subject without parts 2
const columns = (x, split) => (split
  ? (x.componentMaxMarks ? [...partKeys(x.componentMaxMarks).map((k) => ({ key: k, weight: 1 })), { key: null, weight: 1.5 }] : [{ key: null, weight: 2 }])
  : [{ key: null, weight: 1 }]);
const weightOf = (x, split) => columns(x, split).reduce((n, c) => n + c.weight, 0);

/** Share a class's subjects between as many sheets as large text needs (evenly, in order). */
function sheetsFor(subjects, split, landscape, large) {
  if (!large) return [subjects];
  const room = split ? (landscape ? 26 : 17) : landscape ? 12 : 9; // column units one bigger-text sheet holds
  const total = subjects.reduce((n, x) => n + weightOf(x, split), 0);
  const count = Math.max(1, Math.ceil(total / room));
  const sheets = Array.from({ length: count }, () => []);
  let done = 0;
  subjects.forEach((x) => {
    const w = weightOf(x, split);
    sheets[Math.min(count - 1, Math.floor((done + w / 2) / (total / count)))].push(x);
    done += w;
  });
  return sheets.filter((g) => g.length);
}

function ClassPage({ cls, subjects, sheet, sheetCount, exam, paperSize, landscape, large, passMark, generatedOn }) {
  const [shortSide, longSide] = SHEETS[paperSize] || SHEETS.A4;
  const size = landscape ? [longSide, shortSide] : [shortSide, longSide];
  const width = size[0] - SIDE * 2 - 1;
  const split = cls.subjects.some((x) => x.componentMaxMarks);

  const fixed = large
    ? (landscape ? { rank: 24, roll: 26, total: 32, pct: 40, grade: 24 } : { rank: 22, roll: 24, total: 30, pct: 36, grade: 22 })
    : { rank: 20, roll: 22, total: 28, pct: 36, grade: 22 };
  const nameW = large ? (landscape ? 158 : split ? 134 : 146) : landscape ? 130 : split ? 112 : subjects.length > 10 ? 120 : 140;
  const marksW = width - nameW - Object.values(fixed).reduce((a, b) => a + b, 0);
  const colsOf = (x) => columns(x, split);
  const unit = marksW / subjects.reduce((n, x) => n + weightOf(x, split), 0);
  const widthOf = (x) => weightOf(x, split) * unit;

  // Text as large as the columns allow (a mark like 99.5 has to fit)
  const room = split ? unit / (large ? 1.5 : 1.55) : Math.min(...subjects.map(widthOf)) / 2.4;
  // Rows share the free height of the page
  const free = size[1] - MARGIN * 2 - 14 - 126; // page less footer, school header, class line and headings
  const least = large ? 14.5 : 9.2; // one sheet: rows may get tighter so the whole class fits
  const perPage = Math.min(cls.results.length || 1, Math.floor(free / least));
  const rowH = Math.min(large ? 26 : 22, Math.floor((free / perPage) * 10) / 10);
  const tallest = rowH * 0.72; // text must also fit the row height
  const fs = Math.min(large ? 11 : 10, room, tallest);
  const sumFs = Math.min(large ? 11 : 9.5, fixed.total / 3, tallest);
  const nameFs = Math.min(9, tallest);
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
          <Text style={s.small}>{cls.results.length} students{sheetCount > 1 ? ` · Sheet ${sheet} of ${sheetCount} for this class` : ` · ${subjects.length} subjects`}{split ? '   |   M = Main, R = Reading, W = Writing, D = Dictation' : ''}</Text>
        </View>
        <View style={[s.row, { borderTopWidth: 0.7, minHeight: 30 }]}>
          <Cell w={fixed.rank} head bold size={large ? 7.5 : 6.5}>Rank</Cell>
          <Cell w={fixed.roll} head bold size={large ? 7.5 : 6.5}>Roll</Cell>
          <Cell w={nameW} head bold left size={large ? 10 : 8}>Student Name</Cell>
          {subjects.map((x) => {
            const w = widthOf(x);
            const title = (
              <Text hyphenationCallback={whole} style={{ fontFamily: BOLD, fontSize: headSize(x.name, w, large ? 10 : 7.5), textAlign: 'center' }}>{x.name}</Text>
            );
            if (split && x.componentMaxMarks) {
              return (
                <View key={x.id} style={[s.headCell, { width: w }]}>
                  <View style={[s.cell, { flexGrow: 1, paddingVertical: 2 }]}>{title}</View>
                  <View style={{ flexDirection: 'row' }}>
                    {colsOf(x).map((c) => (
                      <View key={c.key || 'total'} style={[s.cell, { width: c.weight * unit, paddingVertical: 1.5 }]}>
                        <Text style={{ fontSize: large ? 8.5 : 5.5, fontFamily: BOLD }}>{c.key ? short(c.key) : 'Tot'}</Text>
                        <Text style={{ fontSize: large ? 7.5 : 5.5 }}>{c.key ? x.componentMaxMarks[c.key] : x.maxMarks}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              );
            }
            return (
              <View key={x.id} style={[s.cell, s.headCell, { width: w }]}>
                {title}
                <Text style={{ fontSize: large ? 8 : 6 }}>/{x.maxMarks}</Text>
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
          <Cell w={fixed.rank} size={nameFs}>{show(row.rank)}</Cell>
          <Cell w={fixed.roll} size={nameFs}>{show(row.student.rollNumber)}</Cell>
          <Cell w={nameW} left size={Math.min(nameFs, (nameW - 6) / (row.student.name.length * 0.63))}>{row.student.name}</Cell>
          {subjects.map((x) => {
            const mark = row.subjects[x.id];
            const parts = x.componentMaxMarks ? row.components?.[x.id] : null;
            return colsOf(x).map((c) => {
              const w = c.weight * unit;
              if (c.key) return <Cell key={`${x.id}-${c.key}`} w={w} size={fs}>{mark === 'AB' ? '–' : show(parts?.[c.key])}</Cell>;
              const bad = failed(mark, x.maxMarks);
              return (
                <View key={x.id} style={[s.cell, { width: w }, split ? { backgroundColor: '#f3f4f6' } : null]}>
                  <Text style={{ fontSize: fs, fontFamily: bad || split ? BOLD : 'Helvetica', textDecoration: bad ? 'underline' : 'none' }}>{show(mark)}</Text>
                </View>
              );
            });
          })}
          <Cell w={fixed.total} bold size={sumFs}>{show(row.totalMarks)}</Cell>
          <Cell w={fixed.pct} bold size={Math.min(9, tallest)}>{row.percentage === null || row.percentage === undefined ? '–' : `${row.percentage}%`}</Cell>
          <Cell w={fixed.grade} bold size={Math.min(10, tallest)}>{show(row.grade)}</Cell>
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
export default function MarkSheetDocument({ exam, classes, paper, paperSize = 'A4', passMark, sheets: layout = 'one' }) {
  const landscape = paper === 'landscape';
  const large = layout === 'large';
  const generatedOn = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return (
    <Document title={`${exam.name} — Results`} author={SCHOOL.name}>
      {classes.flatMap((cls) => {
        const split = cls.subjects.some((x) => x.componentMaxMarks);
        const sheets = sheetsFor(cls.subjects, split, landscape, large);
        return sheets.map((subjects, i) => (
          <ClassPage key={`${cls.classId}-${i}`} cls={cls} subjects={subjects} sheet={i + 1} sheetCount={sheets.length}
            exam={exam} paperSize={paperSize} landscape={landscape} large={large} passMark={passMark} generatedOn={generatedOn} />
        ));
      })}
    </Document>
  );
}
