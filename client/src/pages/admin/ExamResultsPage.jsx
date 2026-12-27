import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useApi } from '../../hooks/useApi';
import { partsSummary } from '../../utils/subjectParts';
import { gradeTone, passMarkOf, useGradeScale } from '../../utils/grades';
import './admin.css';
import './ExamResults.css';
import schoolLogo from '../../assets/school-logo.png';
import EditStudentMarks from './EditStudentMarks';
import { printMarkSheet, downloadMarkSheet } from '../../components/report/printMarkSheet';
import { usePaper } from '../../components/report/PaperPicker';
import { SCHOOL, logoSrc } from '../../utils/school';

// LKG, UKG, Class 1, Class 1A, Class 2 … in school order
const classOrder = (name) => {
  const n = name.trim().toUpperCase();
  if (/^(PRE|NURSERY)/.test(n)) return [0, 0, n];
  if (/^LKG/.test(n)) return [1, 0, n];
  if (/^UKG/.test(n)) return [2, 0, n];
  const m = n.match(/(\d+)/);
  return [3, m ? Number(m[1]) : 99, n];
};
function sortClasses(list) {
  return [...list].sort((a, b) => {
    const x = classOrder(a.className), y = classOrder(b.className);
    return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]);
  });
}

/** Numbers for one finalized class: average, top student, rank, who is below the pass mark, grades. */
function classStats(cls, passMark) {
  const scored = cls.results.filter(r => typeof r.percentage === 'number' || (r.percentage !== null && r.percentage !== '' && !isNaN(Number(r.percentage))));
  const pcts = scored.map(r => Number(r.percentage));
  const avg = pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null;
  const ordered = [...scored].sort((a, b) => Number(b.percentage) - Number(a.percentage));
  const rankOf = new Map();
  ordered.forEach((r, i) => {
    const prev = ordered[i - 1];
    rankOf.set(r.student.id, prev && Number(prev.percentage) === Number(r.percentage) ? rankOf.get(prev.student.id) : i + 1);
  });
  const failsIn = (r, sub) => typeof r.subjects[sub.id] === 'number' && Math.round((r.subjects[sub.id] / sub.maxMarks) * 100) < passMark;
  const below = cls.results.filter(r => cls.subjects.some(sub => failsIn(r, sub))).length;
  const belowSubjects = cls.subjects
    .map(sub => ({ name: sub.name, n: cls.results.filter(r => failsIn(r, sub)).length }))
    .filter(x => x.n > 0);
  const gradeCount = {};
  cls.results.forEach(r => { if (r.grade) gradeCount[r.grade] = (gradeCount[r.grade] || 0) + 1; });
  const grades = Object.entries(gradeCount).sort((a, b) => a[0].localeCompare(b[0]));
  return { pcts, avg, top: ordered[0] || null, rankOf, below, belowSubjects, grades };
}

export default function ExamResultsPage() {
  const passMark = passMarkOf(useGradeScale());
  const { id } = useParams();
  const { apiCall } = useApi();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState(searchParams.get('class') || '');   // class id on screen, or 'all'
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('roll');
  const [sheets, setSheets] = useState(() => localStorage.getItem('resultsSheets') || 'one'); // mark sheet: all on one, or bigger text
  const [paperSize, setPaperSize] = usePaper();
  const [making, setMaking] = useState(false);   // mark sheet PDF being prepared
  // Paper direction for printing: '' = pick automatically, else what the admin chose last
  const [paperChoice, setPaperChoice] = useState(() => localStorage.getItem('resultsPaper') || '');

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  const [unlockModal, setUnlockModal] = useState(false);
  const [actioning, setActioning] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [editing, setEditing] = useState(null);   // student id whose marks the admin corrects
  const [savedNote, setSavedNote] = useState('');
  const [sendBack, setSendBack] = useState(null);  // { classId, className, subjects } being sent back for review
  const [sendTo, setSendTo] = useState('');        // '' = class teacher (whole class), else a subject id
  const [sendReason, setSendReason] = useState('');
  const [sendErr, setSendErr] = useState('');

  // Export modal state
  const [showExportModal, setShowExportModal] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState('all');
  const [exporting, setExporting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiCall(`/api/admin/exams/${id}/results`);
      setData(res);
    } catch (e) {
      setError(e.message || 'Failed to load results.');
    } finally {
      setLoading(false);
    }
  }, [apiCall, id]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleUnlock = async () => {
    setActioning(true);
    try {
      await apiCall(`/api/admin/exams/${id}/unlock`, { method: 'PUT' });
      setUnlockModal(false);
      navigate('/admin/exams');
    } catch (e) {
      alert(e.message);
      setActioning(false);
    }
  };

  const handleSendBack = async () => {
    if (!sendReason.trim()) { setSendErr('Write what is wrong, so the class teacher knows what to check.'); return; }
    setActioning(true); setSendErr('');
    try {
      const r = await apiCall(`/api/admin/exams/${id}/classes/${sendBack.classId}/send-back`, { method: 'PUT', body: { reason: sendReason.trim(), subjectId: sendTo ? Number(sendTo) : undefined } });
      setSavedNote(sendTo
        ? (r.subjectTeachers?.length ? r.message : `${r.message} No teacher is assigned to this subject, so the class teacher must correct it.`)
        : r.hasClassTeacher
          ? r.message
          : `${sendBack.className} opened for review. This class has no class teacher, so nobody was notified.`);
      setTimeout(() => setSavedNote(''), 8000);
      setSendBack(null); setSendReason('');
      await loadData();
    } catch (e) {
      setSendErr(e.message);
    } finally {
      setActioning(false);
    }
  };

  const sendBackButton = (cls) => (
    <button className="btn btn-ghost btn-sm no-print" style={{ color: '#b45309', borderColor: '#fcd34d' }}
      title="Marks are wrong: open this class again for the class teacher to review"
      onClick={() => { setSendBack({ classId: cls.classId, className: cls.className, subjects: cls.subjects || [] }); setSendTo(''); setSendReason(''); setSendErr(''); }}>
      ↩️ Send back for review
    </button>
  );

  const handleExport = async (format) => {
    try {
      setExporting(true);
      const classParam = selectedClassId !== 'all' 
        ? `?classId=${selectedClassId}` 
        : '';
      const url = `/api/admin/exams/${id}/export/${format}${classParam}`;
      
      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });
      
      if (!response.ok) {
        const error = await response.json();
        alert('Export failed: ' + error.error);
        return;
      }
      
      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      const examSafeName = data?.exam?.name?.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'results';
      a.download = format === 'excel' 
        ? `${examSafeName}_results.xlsx` 
        : `${examSafeName}_results.doc`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(downloadUrl);
      setShowExportModal(false);
    } catch (err) {
      alert('Export error: ' + err.message);
    } finally {
      setExporting(false);
    }
  };

  if (loading && !data) return <div className="admin-page"><div className="empty-state"><div className="spinner spinner-dark" /></div></div>;
  if (error) return <div className="admin-page"><div className="empty-state"><p style={{ color: '#dc2626' }}>⚠ {error}</p><button className="btn btn-primary" onClick={() => navigate('/admin/exams')}>Back to Exams</button></div></div>;

  const exam = data?.exam;
  const classResults = sortClasses(data?.classResults || []);
  const multi = classResults.length > 1;
  const totalStudents = classResults.reduce((acc, c) => acc + c.studentCount, 0);
  const doneCount = classResults.filter(c => c.status === 'Finalized').length;
  const allStats = classResults.filter(c => c.status === 'Finalized').map(c => classStats(c, passMark));
  const schoolAvg = (() => {
    const pcts = allStats.flatMap(s => s.pcts);
    return pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null;
  })();
  const belowTotal = allStats.reduce((a, s) => a + s.below, 0);

  // The class on screen: one at a time ('all' shows every class, e.g. for printing)
  const current = view === 'all' ? null : (classResults.find(c => String(c.classId) === String(view)) || classResults[0]);
  const shown = current ? [current] : classResults;
  // Many subjects, or Reading/Writing/Dictation parts, need the wider (horizontal) page
  const mostSubjects = Math.max(0, ...shown.map(c => c.subjects?.length || 0));
  const hasParts = shown.some(c => c.subjects?.some(sub => sub.componentMaxMarks));
  // R/W/D columns for every subject only fit across one sheet when it is horizontal
  const mustBeWide = sheets === 'one' && hasParts;
  const paper = mustBeWide ? 'landscape' : paperChoice || (mostSubjects > 9 || hasParts ? 'landscape' : 'portrait');
  const wide = paper === 'landscape';
  const fontPx = mostSubjects > 13 ? 7.5 : mostSubjects > 10 ? 8.5 : wide ? 9.5 : 10;
  // Column widths are fixed shares of the page, so the table can never run off either edge
  const studentPct = hasParts && wide ? 19 : mostSubjects > 10 ? (wide ? 22 : 24) : (wide ? 27 : 34);
  const marksPct = 100 - 4 - studentPct - 6 - 7.5 - 5; // what rank, name, total, % and grade leave
  const weight = (sub) => (sub.componentMaxMarks ? 2.4 : 1); // subjects with parts get a wider column
  const printWidth = (cls, sub) => `${(marksPct * weight(sub)) / cls.subjects.reduce((n, x) => n + weight(x), 0)}%`;
  // Headings shrink to fit their column; if even small print won't fit, they are turned sideways
  const headFits = shown.flatMap(c => (c.subjects || []).map(sub => {
    const colPx = (wide ? 1030 : 660) * parseFloat(printWidth(c, sub)) / 100 - 3;
    return colPx / (Math.max(...sub.name.split(/\s+/).map(w => w.length)) * 0.68);
  }));
  const headPx = Math.min(9, fontPx, ...headFits);
  const sideways = headPx < 7;
  const choosePaper = (v) => { setPaperChoice(v); localStorage.setItem('resultsPaper', v); };
  const pick = (v) => {
    setView(String(v)); setQuery('');
    const p = new URLSearchParams(searchParams); p.set('class', String(v)); setSearchParams(p, { replace: true });
  };

  // Rows in the order chosen on screen
  const ordered = (rows) => [...rows].sort((a, b) => {
    if (sortBy === 'rank') return (b.percentage ?? -1) - (a.percentage ?? -1);
    if (sortBy === 'name') return a.student.name.localeCompare(b.student.name);
    return (Number(a.student.rollNumber) || 0) - (Number(b.student.rollNumber) || 0);
  });
  const finalized = shown.filter(c => c.status === 'Finalized');
  const makeSheet = async (action) => {
    setMaking(true);
    try {
      const classes = finalized.map(c => {
        const { rankOf } = classStats(c, passMark);
        return { ...c, results: ordered(c.results).map(r => ({ ...r, rank: rankOf.get(r.student.id) })) };
      });
      await action({ exam, classes, paper, paperSize: paperSize === 'A5' ? 'A4' : paperSize, passMark, sheets });
    } catch (e) { window.alert(`Could not make the mark sheet: ${e.message}`); }
    finally { setMaking(false); }
  };

  return (
    <div className="admin-page er-page">
      {/* Print-only header */}
      <div className="print-only-header" style={{ display: 'none', textAlign: 'center', marginBottom: 16 }}>
        <img src={logoSrc(schoolLogo)} alt="School Logo" style={{ height: 60, marginBottom: 8 }} />
        <h1 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0 }}>{SCHOOL.name}</h1>
        <h2 style={{ fontSize: '1rem', fontWeight: 600, margin: '4px 0', color: '#374151' }}>{exam.name} Results</h2>
        <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: 0 }}>Academic Year {SCHOOL.academicYear}</p>
      </div>

      <style>{`
        @media print {
          /* Only the school header and the marks table go on paper */
          .sidebar, .navbar, nav, .detail-breadcrumb, .er-head, .er-tabs, .er-overview,
          .alert-warning, .modal-overlay, .no-print,
          .admin-sidebar, .sh-sidebar, .sh-backdrop, .top-navbar { display: none !important; }
          /* Plain block layout: nothing shifted or clipped, results start on sheet 1 */
          html, body, #root, .admin-shell, .admin-main { display: block !important; height: auto !important; min-height: 0 !important; overflow: visible !important; background: white !important; }
          .admin-page, .er-page { box-sizing: border-box !important; margin: 0 !important; max-width: none !important; width: 100% !important; background: white !important;
            /* extra safety gap: many printers cannot print right up to the edge */
            padding: 0 4mm !important; }

          /* A4, vertical or horizontal as chosen next to the Print button */
          @page { size: ${paper}; margin: ${wide ? '8mm 12mm' : '10mm 12mm'}; }

          .print-only-header { display: block !important; margin-bottom: 6px !important; }
          .print-only-header img { height: ${wide ? 28 : 38}px !important; margin-bottom: 2px !important; }
          .print-only-header h1 { font-size: 15px !important; }
          .print-only-header h2 { font-size: 12px !important; margin: 2px 0 !important; }
          .print-only-header p { font-size: 10px !important; }

          .er-class { break-before: auto !important; page-break-before: auto !important; page-break-inside: auto !important; border: none !important; box-shadow: none !important; border-radius: 0 !important; padding: 0 !important; margin: 0 !important; }
          .er-class + .er-class { break-before: page !important; page-break-before: always !important; }
          .er-class-head { margin: 0 0 4px !important; }
          .er-class-title { gap: 8px !important; }
          .er-class-title h2 { font-size: 13px !important; margin: 0 !important; }
          .er-class-title .er-sub { font-size: 10px !important; }
          .er-class-title .er-pill { display: none !important; }

          .er-table-wrap { overflow: visible !important; max-height: none !important; border: none !important; border-radius: 0 !important; box-shadow: none !important; }
          .er-table { width: 100% !important; table-layout: fixed !important; border-collapse: collapse !important; border-spacing: 0 !important; font-size: ${fontPx}px !important; white-space: nowrap !important; }
          .er-table th, .er-table td { position: static !important; left: auto !important; box-shadow: none !important; padding: ${wide ? '1px 3px' : '2px 4px'} !important; border: 1px solid #555 !important; line-height: ${wide ? 1.2 : 1.3} !important; color: #000 !important; }
          .er-table th { background: #e5e7eb !important; font-size: ${sideways ? Math.min(8, fontPx) : headPx}px !important; letter-spacing: 0 !important; white-space: normal !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .er-table td.er-sum { background: #f3f4f6 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .er-table thead th.er-subject { width: var(--print-w) !important; padding-left: 1px !important; padding-right: 1px !important; }
          .er-table th.er-c-rank { width: 4% !important; }
          .er-table th.er-c-student { width: ${studentPct}% !important; }
          .er-table thead th:nth-last-child(4) { width: 6% !important; }
          .er-table thead th:nth-last-child(3) { width: 7.5% !important; }
          .er-table thead th:nth-last-child(2) { width: 5% !important; }
          .er-c-rank, .er-c-student { min-width: 0 !important; }
          .er-table thead th:not(.er-subject) { font-size: 7.5px !important; padding-left: 1px !important; padding-right: 1px !important; white-space: nowrap !important; }
          .er-c-student { text-align: left !important; }
          .er-table td, .er-table th { overflow-wrap: anywhere; }
          ${sideways ? `.er-table thead th.er-subject { vertical-align: bottom !important; }
          .er-table thead th.er-subject > div:first-child { writing-mode: vertical-rl; transform: rotate(180deg); white-space: nowrap; margin: 0 auto 2px; }` : ''}
          .er-max, .er-parts { font-size: ${Math.min(8, fontPx - 1)}px !important; color: #333 !important; white-space: normal !important; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; break-inside: avoid; }
          /* Name and roll no. on one line: short rows */
          .er-name, .er-roll { display: inline !important; font-size: ${fontPx - 0.5}px !important; color: #000 !important; }
          /* A very long name takes a second line instead of pushing marks off the page */
          .er-table td.er-c-student { white-space: normal !important; padding-left: 3px !important; padding-right: 2px !important; }
          .er-table tbody .er-roll { font-size: ${fontPx - 2}px !important; }
          .er-roll { color: #444 !important; }
          .er-roll::before { content: ' · '; }
          .er-table .badge { display: inline !important; background: none !important; color: #000 !important; padding: 0 !important; margin: 0 !important; border: 0 !important; font-size: ${fontPx}px !important; line-height: inherit !important; font-weight: 700 !important; }
        }
      `}</style>

      <div className="detail-breadcrumb">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/admin/exams')}>← Exams</button>
      </div>

      {/* Title + what you can do with the whole exam */}
      <div className="er-head">
        <div>
          <h1 className="page-title" style={{ marginBottom: 6 }}>{exam.name}</h1>
          <div className="er-badges">
            <span className={`er-pill ${doneCount === classResults.length ? 'er-pill-green' : 'er-pill-amber'}`}>
              {doneCount === classResults.length ? '✓ All marks finalized' : `⏳ ${doneCount} of ${classResults.length} classes finalized`}
            </span>
            {exam.isPublished
              ? <span className="er-pill er-pill-blue">🌐 Published to parents</span>
              : <span className="er-pill er-pill-grey">Not published to parents yet</span>}
            <span className="er-sub">{multi ? `${classResults.length} classes · ` : `${exam.class?.name || classResults[0]?.className || ''} · `}{totalStudents} students</span>
          </div>
        </div>
        <div className="er-head-actions">
          {exam.status === 'Closed' && !exam.isPublished && (
            <button className="btn btn-primary er-btn-green" disabled={publishing}
              title="Parents see the results on the results website and in the Student App"
              onClick={async () => {
                if (!window.confirm(`Publish "${exam.name}" results to parents? They will see them on the results website and in the Student App.`)) return;
                setPublishing(true);
                try { await apiCall(`/api/admin/exams/${exam.id}/publish-results`, { method: 'PUT' }); await loadData(); }
                catch (e) { window.alert(e.message); }
                finally { setPublishing(false); }
              }}>
              {publishing ? <span className="spinner" /> : '🌐 Publish to parents'}
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => { setSelectedClassId(current ? String(current.classId) : 'all'); setShowExportModal(true); }}>
            📥 Download (Excel / Word)
          </button>
          <label className="er-sort">Paper
            <select className="form-input" value={paperSize === 'A5' ? 'A4' : paperSize} onChange={e => setPaperSize(e.target.value)} aria-label="Print paper size">
              <option value="A4">A4</option>
              <option value="LEGAL">Legal</option>
              <option value="LETTER">Letter</option>
              <option value="A3">A3</option>
            </select>
          </label>
          <label className="er-sort">Print page
            <select className="form-input" value={paper} onChange={e => choosePaper(e.target.value)} aria-label="Print page direction">
              <option value="portrait" disabled={mustBeWide}>Vertical (portrait)</option>
              <option value="landscape">Horizontal (landscape)</option>
            </select>
          </label>
          <label className="er-sort">Layout
            <select className="form-input" value={sheets} aria-label="Print layout"
              onChange={e => { setSheets(e.target.value); localStorage.setItem('resultsSheets', e.target.value); }}>
              <option value="one">All subjects on one sheet</option>
              <option value="large">Bigger text (more sheets)</option>
            </select>
          </label>
          <button className="btn btn-ghost" disabled={making || !finalized.length} onClick={() => makeSheet(printMarkSheet)}
            title={current ? `Prints ${current.className}. Pick “All classes” to print every class.` : 'Prints every finalized class'}>
            {making ? <span className="spinner spinner-dark" /> : '🖨️ Print'}
          </button>
          <button className="btn btn-ghost" disabled={making || !finalized.length} onClick={() => makeSheet(downloadMarkSheet)} title="Save the mark sheet as a PDF">
            ⬇️ PDF
          </button>
          {exam.isLocked && (
            <button className="btn btn-ghost er-btn-quiet" onClick={() => setUnlockModal(true)} title="Open the whole exam again for every class">
              🔓 Unlock exam
            </button>
          )}
        </div>
      </div>

      {!exam.isLocked && exam.status === 'Open' && doneCount < classResults.length && (
        <div className="alert alert-warning" style={{ marginBottom: 16 }}>
          ⚠️ Some classes are still entering or checking marks. Their results appear here once the class teacher finalizes them.
        </div>
      )}

      {/* Whole exam at a glance */}
      {multi && (
        <div className="er-overview">
          <div className="er-stat"><div className="er-stat-num">{doneCount}<span>/{classResults.length}</span></div><div className="er-stat-label">Classes finalized</div></div>
          <div className="er-stat"><div className="er-stat-num">{totalStudents}</div><div className="er-stat-label">Students</div></div>
          <div className="er-stat"><div className="er-stat-num">{schoolAvg !== null ? `${schoolAvg}%` : '—'}</div><div className="er-stat-label">School average</div></div>
          <div className={`er-stat ${belowTotal ? 'er-stat-warn' : ''}`}><div className="er-stat-num">{belowTotal}</div><div className="er-stat-label">Students below pass mark</div></div>
        </div>
      )}

      {/* Pick a class */}
      {multi && (
        <div className="er-tabs" role="tablist" aria-label="Classes">
          {classResults.map(cls => (
            <button key={cls.classId} role="tab" aria-selected={current?.classId === cls.classId}
              className={`er-tab ${current?.classId === cls.classId ? 'er-tab-on' : ''} ${cls.status === 'Finalized' ? '' : 'er-tab-wait'}`}
              onClick={() => pick(cls.classId)}>
              <span className="er-tab-dot" aria-hidden="true">{cls.status === 'Finalized' ? '✓' : '⏳'}</span>
              {cls.className}
              <span className="er-tab-count">{cls.studentCount}</span>
            </button>
          ))}
          <button role="tab" aria-selected={view === 'all'} className={`er-tab er-tab-all ${view === 'all' ? 'er-tab-on' : ''}`} onClick={() => pick('all')}>
            All classes
          </button>
        </div>
      )}

      {/* The class(es) */}
      {shown.map((cls) => {
        const st = cls.status === 'Finalized' ? classStats(cls, passMark) : null;
        const q = (view === 'all' ? '' : query).trim().toLowerCase();
        const rows = ordered(cls.results.filter(r => !q || r.student.name.toLowerCase().includes(q) || String(r.student.rollNumber) === q));
        return (
          <section key={cls.classId} className="er-class print-section">
            <div className="er-class-head">
              <div className="er-class-title">
                <h2>{cls.className}</h2>
                <span className="er-sub">{cls.studentCount} students · {cls.subjects.length} subjects</span>
                {cls.status === 'Finalized'
                  ? <span className="er-pill er-pill-green">✓ Finalized</span>
                  : <span className="er-pill er-pill-amber">⏳ {cls.status === 'InProgress' ? 'Being checked' : 'Marks entry'}</span>}
              </div>
              <div className="er-class-actions no-print">
                <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/admin/classes/${cls.classId}?tab=reports&exam=${exam.id}`)}
                  title="Download / print report cards and send results on WhatsApp">📄 Report cards</button>
                {cls.status === 'Finalized' && sendBackButton(cls)}
              </div>
            </div>

            {cls.status !== 'Finalized' ? (
              <div className="er-wait">
                ⏳ Waiting for the class teacher to finalize {cls.className}'s marks. The results show here after that.
              </div>
            ) : (
              <>
                <div className="er-class-stats no-print">
                  <div><span>Class average</span><strong>{st.avg !== null ? `${st.avg}%` : '—'}</strong></div>
                  <div><span>Top student</span><strong>{st.top ? `${st.top.student.name} · ${st.top.percentage}%` : '—'}</strong></div>
                  <div className={st.below ? 'er-warn' : ''}><span>Below pass mark ({passMark}%)</span>
                    <strong>{st.below ? `${st.below} student${st.below === 1 ? '' : 's'}` : 'None 🎉'}</strong>
                    {st.belowSubjects.length > 0 && <em>{st.belowSubjects.map(b => `${b.name} ${b.n}`).join(' · ')}</em>}
                  </div>
                  <div className="er-grades"><span>Grades</span>
                    <div>{st.grades.map(([g, n]) => <span key={g} className={`badge badge-${gradeTone(g)}`}>{g} × {n}</span>)}</div>
                  </div>
                </div>

                {view !== 'all' && (
                  <div className="er-tools no-print">
                    <input className="form-input er-search" type="search" placeholder="🔍 Find a student (name or roll no.)"
                      value={query} onChange={e => setQuery(e.target.value)} aria-label="Find a student" />
                    <label className="er-sort">Sort by
                      <select className="form-input" value={sortBy} onChange={e => setSortBy(e.target.value)}>
                        <option value="roll">Roll no.</option>
                        <option value="rank">Rank (highest first)</option>
                        <option value="name">Name (A–Z)</option>
                      </select>
                    </label>
                    <span className="er-hint">Red marks = below the pass mark · ✏️ to correct a student's marks</span>
                  </div>
                )}

                <div className="er-table-wrap">
                  <table className="er-table">
                    <thead>
                      <tr>
                        <th className="er-sticky er-c-rank">Rank</th>
                        <th className="er-sticky er-c-student">Student</th>
                        {cls.subjects.map(sub => (
                          <th key={sub.id} className="er-num er-subject" style={{ '--print-w': printWidth(cls, sub) }}>
                            <div>{sub.name}</div>
                            <div className="er-max">/ {sub.maxMarks}</div>
                            {sub.componentMaxMarks && <div className="er-parts">{partsSummary(sub.componentMaxMarks)}</div>}
                          </th>
                        ))}
                        <th className="er-num er-sum">Total<div className="er-max">/ {cls.results[0]?.totalMaxMarks ?? ''}</div></th>
                        <th className="er-num er-sum">%</th>
                        <th className="er-num er-sum">Grade</th>
                        <th className="er-num no-print">Edit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.student.id}>
                          <td className="er-sticky er-c-rank er-rank">{st.rankOf.get(row.student.id) ?? '—'}</td>
                          <td className="er-sticky er-c-student">
                            <div className="er-name">{row.student.name}</div>
                            <div className="er-roll">Roll {row.student.rollNumber}</div>
                          </td>
                          {cls.subjects.map(sub => {
                            const val = row.subjects[sub.id];
                            const isFail = typeof val === 'number' && Math.round((val / sub.maxMarks) * 100) < passMark;
                            return (
                              <td key={sub.id} className={`er-num ${isFail ? 'er-fail' : ''} ${val === 'AB' ? 'er-ab' : ''}`}>
                                {val !== null && val !== undefined ? val : '—'}
                                {sub.componentMaxMarks && row.components?.[sub.id] && <div className="er-parts">{partsSummary(row.components[sub.id])}</div>}
                              </td>
                            );
                          })}
                          <td className="er-num er-sum er-strong">{row.totalMarks}</td>
                          <td className={`er-num er-sum er-strong ${row.percentage < passMark ? 'er-fail' : row.percentage >= 80 ? 'er-good' : ''}`}>{row.percentage}%</td>
                          <td className="er-num er-sum"><span className={`badge badge-${gradeTone(row.grade)}`}>{row.grade || '—'}</span></td>
                          <td className="er-num no-print">
                            <button className="btn btn-ghost btn-xs" onClick={() => setEditing(row.student.id)} title={`Correct ${row.student.name}'s marks`} aria-label={`Edit ${row.student.name}'s marks`}>✏️</button>
                          </td>
                        </tr>
                      ))}
                      {rows.length === 0 && (
                        <tr><td colSpan={cls.subjects.length + 6} className="er-empty">
                          {cls.results.length ? `No student matches “${query}”.` : 'No students in this class.'}
                        </td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        );
      })}

      {savedNote && (
        <div className="alert alert-success no-print" style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 50, maxWidth: 420 }} onClick={() => setSavedNote('')}>✓ {savedNote}</div>
      )}
      {editing && (
        <EditStudentMarks examId={id} studentId={editing} onClose={() => setEditing(null)}
          onSaved={(changed) => { setEditing(null); setSavedNote(changed.length ? `Saved: ${changed.join(', ')}` : 'No changes.'); setTimeout(() => setSavedNote(''), 6000); loadData(); }} />
      )}

      {/* Export Modal */}
      {showExportModal && (
        <div className="modal-overlay" onClick={() => setShowExportModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h2 className="modal-title">📥 Export Results</h2>
              <button className="modal-close" onClick={() => setShowExportModal(false)}>✕</button>
            </div>

            <div style={{ padding: '4px 0 16px' }}>
              <p className="form-label" style={{ marginBottom: 10 }}>Select Class to Export:</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 8, border: `2px solid ${selectedClassId === 'all' ? '#1E3A8A' : '#e2e8f0'}`, cursor: 'pointer', background: selectedClassId === 'all' ? '#eff6ff' : 'white' }}>
                  <input type="radio" value="all" checked={selectedClassId === 'all'} onChange={(e) => setSelectedClassId(e.target.value)} />
                  <span>
                    <strong>All Classes (Combined)</strong>
                  </span>
                </label>
                {classResults.map(cls => (
                  <label key={cls.classId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 8, border: `2px solid ${selectedClassId === String(cls.classId) ? '#1E3A8A' : '#e2e8f0'}`, cursor: 'pointer', background: selectedClassId === String(cls.classId) ? '#eff6ff' : 'white' }}>
                    <input type="radio" value={String(cls.classId)} checked={selectedClassId === String(cls.classId)} onChange={(e) => setSelectedClassId(e.target.value)} />
                    <span>
                      <strong>{cls.className}</strong>
                      <span style={{ fontSize: '0.8rem', color: '#64748b', marginLeft: 8 }}>
                        ({cls.studentCount} students)
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="modal-footer" style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', alignItems: 'center' }}>
              <button className="btn btn-ghost" onClick={() => setShowExportModal(false)}>Cancel</button>
              <button 
                className="btn btn-primary" 
                style={{ background: '#059669', borderColor: '#059669' }} 
                onClick={() => handleExport('excel')}
                disabled={exporting}
              >
                {exporting ? <span className="spinner" /> : '📊 Export Excel'}
              </button>
              <button 
                className="btn btn-primary" 
                style={{ background: '#2563eb', borderColor: '#2563eb' }} 
                onClick={() => handleExport('word')}
                disabled={exporting}
              >
                {exporting ? <span className="spinner" /> : '📝 Export Word'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send back for review */}
      {sendBack && (
        <div className="modal-overlay" onClick={() => !actioning && setSendBack(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h2 className="modal-title">↩️ Send {sendBack.className} back for review?</h2>
              <button className="modal-close" onClick={() => setSendBack(null)}>✕</button>
            </div>
            <label className="form-label" htmlFor="sendback-to">Send to</label>
            <select id="sendback-to" className="form-input" value={sendTo} onChange={e => setSendTo(e.target.value)} style={{ marginBottom: 10 }}>
              <option value="">Class teacher (whole class)</option>
              {sendBack.subjects.map(sub => <option key={sub.id} value={sub.id}>{sub.name} teacher (only {sub.name})</option>)}
            </select>
            <p style={{ margin: '0 0 12px', color: '#475569', fontSize: '0.92rem', lineHeight: 1.5 }}>
              {sendTo ? (<>
                Only <strong>{sendBack.subjects.find(x => String(x.id) === sendTo)?.name}</strong> of <strong>{sendBack.className}</strong> opens
                again. Its teacher gets a notice, corrects the marks and sends them again; the class teacher is told too,
                approves it and finalizes again. The other subjects stay approved.
              </>) : (<>
                Only <strong>{sendBack.className}</strong> opens again in <strong>{exam.name}</strong>. Its class teacher gets a
                notice, can correct the marks or return a subject to its teacher, and then finalizes again.
              </>)}
              {' '}Other classes stay finalized. Results already shown to parents stay until it is finalized again.
            </p>
            <label className="form-label" htmlFor="sendback-reason">What is wrong?</label>
            <textarea id="sendback-reason" className="form-input" rows={3} autoFocus
              placeholder="e.g. Maths marks of roll 12 and 15 look wrong"
              value={sendReason} onChange={e => setSendReason(e.target.value)} />
            {sendErr && <div className="alert alert-error" style={{ marginTop: 10 }}>{sendErr}</div>}
            <div className="modal-footer" style={{ marginTop: 18 }}>
              <button className="btn btn-ghost" onClick={() => setSendBack(null)} disabled={actioning}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSendBack} disabled={actioning}>
                {actioning ? <span className="spinner" /> : '↩️ Send back'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unlock the whole exam */}
      {unlockModal && (
        <div className="modal-overlay" onClick={() => setUnlockModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 450 }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ color: '#dc2626' }}>Unlock Exam?</h2>
              <button className="modal-close" onClick={() => setUnlockModal(false)}>✕</button>
            </div>
            <div className="confirm-body">
              <p className="confirm-icon">🔓</p>
              <p className="confirm-msg">Revert <strong>{exam.name}</strong> back to Open?{exam.isPublished ? ' Parents will stop seeing the results until you publish again.' : ''}</p>
              <p className="confirm-sub">
                This is a safety hatch. It will revoke the Class Teacher's finalization and revert all approved marks back to "Submitted" status, allowing the Class Teacher to reject marks again. A notification will be sent to the Class Teacher.
              </p>
            </div>
            <div className="modal-footer" style={{ marginTop: 24 }}>
              <button className="btn btn-ghost" onClick={() => setUnlockModal(false)}>Cancel</button>
              <button className="btn btn-primary" style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={handleUnlock} disabled={actioning}>
                {actioning ? <span className="spinner" /> : 'Yes, Unlock Exam'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
