import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useApi } from '../../hooks/useApi';
import { partsSummary } from '../../utils/subjectParts';
import { gradeTone, passMarkOf, useGradeScale } from '../../utils/grades';
import './admin.css';
import schoolLogo from '../../assets/school-logo.png';
import EditStudentMarks from './EditStudentMarks';

export default function ExamResultsPage() {
  const passMark = passMarkOf(useGradeScale());
  const { id } = useParams();
  const { apiCall } = useApi();
  const navigate = useNavigate();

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

  if (loading) return <div className="admin-page"><div className="empty-state"><div className="spinner spinner-dark" /></div></div>;
  if (error) return <div className="admin-page"><div className="empty-state"><p style={{ color: '#dc2626' }}>⚠ {error}</p><button className="btn btn-primary" onClick={() => navigate('/admin/exams')}>Back to Exams</button></div></div>;

  const exam = data?.exam;
  const classResults = data?.classResults || [];

  return (
    <div className="admin-page">
      {/* Print-only header */}
      <div className="print-only-header" style={{ display: 'none', textAlign: 'center', marginBottom: 16 }}>
        <img src={schoolLogo} alt="School Logo" style={{ height: 60, marginBottom: 8 }} />
        <h1 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0 }}>Matha English Medium School</h1>
        <h2 style={{ fontSize: '1rem', fontWeight: 600, margin: '4px 0', color: '#374151' }}>{exam.name} Results</h2>
        <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: 0 }}>Academic Year 2026-27</p>
      </div>

      <style>{`
        @media print {
          /* Hide all UI chrome */
          .sidebar, .navbar, nav, .detail-breadcrumb, .page-header,
          .export-buttons, .alert-warning, .unlock-btn, .modal-overlay, .no-print {
            display: none !important;
          }

          /* Full width for print */
          .admin-page {
            padding: 0 !important;
            margin: 0 !important;
            background: white !important;
            width: 100% !important;
          }

          /* Show print header */
          .print-only-header {
            display: block !important;
          }

          /* Landscape A4 */
          @page {
            size: A4 landscape;
            margin: 10mm;
          }

          /* Table adjustments */
          .data-card {
            box-shadow: none !important;
            border: 1px solid #ccc !important;
            overflow: visible !important;
          }

          table {
            width: 100% !important;
            font-size: 8px !important;
            border-collapse: collapse !important;
            white-space: normal !important;
          }

          th, td {
            padding: 2px 4px !important;
            border: 1px solid #aaa !important;
            word-break: break-word !important;
          }

          /* Class sections page breaks */
          .print-section {
            page-break-before: always !important;
          }

          .print-section:first-child {
            page-break-before: avoid !important;
          }

          h2 {
            font-size: 11px !important;
            margin: 8px 0 4px !important;
          }

          /* Hide sticky positioning in print */
          td[style*="sticky"], th[style*="sticky"] {
            position: static !important;
          }
        }
      `}</style>

      <div className="detail-breadcrumb">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/admin/exams')}>← Exams</button>
        <span style={{ color: '#94a3b8', margin: '0 6px' }}>/</span>
        <span style={{ fontWeight: 600 }}>{exam.name} Results</span>
      </div>

      <div className="page-header" style={{ marginBottom: 24 }}>
        <div>
          <h1 className="page-title">{exam.name} Results</h1>
          <p className="page-sub">
            {exam.examType === 'INTERNAL_EXAM' ? 'Multi-Class Exam' : (exam.class?.name || 'Class Exam')}
            {' '}·{' '}
            {data.classResults.reduce((acc, c) => acc + c.studentCount, 0)} Students
          </p>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }} className="export-buttons">
          {classResults.length === 1 && (
            <button className="btn btn-primary" onClick={() => navigate(`/admin/classes/${classResults[0].classId}?tab=reports&exam=${exam.id}`)}
              title="Download / print report cards and send results on WhatsApp">
              📄 Report cards
            </button>
          )}
          <button
            className="btn btn-primary"
            style={{ background: '#059669', borderColor: '#059669' }}
            onClick={() => setShowExportModal(true)}
          >
            📊 Export Excel
          </button>
          <button
            className="btn btn-primary"
            style={{ background: '#2563eb', borderColor: '#2563eb' }}
            onClick={() => setShowExportModal(true)}
          >
            📝 Export Word
          </button>
          <button className="btn btn-ghost" onClick={() => window.print()}>
            🖨️ Print
          </button>
          {exam.status !== 'Draft' && !exam.isPublished && (
            <button className="btn btn-primary" style={{ background: '#16a34a', borderColor: '#16a34a' }} disabled={publishing}
              onClick={async () => {
                if (!window.confirm(`Publish "${exam.name}" results to parents? They will see them on the results website and in the Student App.`)) return;
                setPublishing(true);
                try { await apiCall(`/api/admin/exams/${exam.id}/publish-results`, { method: 'PUT' }); await loadData(); }
                catch (e) { window.alert(e.message); }
                finally { setPublishing(false); }
              }}>
              {publishing ? <span className="spinner" /> : '🌐 Publish results'}
            </button>
          )}
          {exam.isPublished && <span className="badge badge-green" style={{ alignSelf: 'center' }}>🌐 Published to parents</span>}
          {exam.isLocked && (
            <button
              className="btn btn-ghost unlock-btn"
              style={{ color: '#dc2626', borderColor: '#fecaca', marginLeft: 'auto' }}
              onClick={() => setUnlockModal(true)}
              title="Let teachers change marks again"
            >
              🔓 Unlock
            </button>
          )}
        </div>
      </div>

      {!exam.isLocked && exam.status === 'Open' && (
        <div className="alert alert-warning" style={{ marginBottom: 24 }}>
          ⚠️ This exam is currently OPEN. The results below may be incomplete or subject to change until finalized by the Class Teacher.
        </div>
      )}

      {/* Summary Card for Internal Exams */}
      {exam.examType === 'INTERNAL_EXAM' && (
        <div className="data-card" style={{ marginBottom: 24, padding: 20 }}>
          <h3 style={{ marginTop: 0, marginBottom: 12, color: '#0f172a' }}>Exam Summary</h3>
          <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap' }}>
            <div>
              <span style={{ color: '#64748b', fontSize: '0.85rem', textTransform: 'uppercase' }}>Total Classes</span>
              <div style={{ fontSize: '1.25rem', fontWeight: 600 }}>{classResults.length}</div>
            </div>
            <div>
              <span style={{ color: '#64748b', fontSize: '0.85rem', textTransform: 'uppercase' }}>Total Students</span>
              <div style={{ fontSize: '1.25rem', fontWeight: 600 }}>{classResults.reduce((acc, c) => acc + c.studentCount, 0)}</div>
            </div>
            <div style={{ flex: 1 }}>
              <span style={{ color: '#64748b', fontSize: '0.85rem', textTransform: 'uppercase' }}>Class Breakdown</span>
              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginTop: 4 }}>
                {classResults.map(cls => (
                  <span key={cls.classId} style={{ background: '#f1f5f9', padding: '4px 12px', borderRadius: 16, fontSize: '0.9rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {cls.className}: {cls.studentCount}
                    {cls.status === 'Finalized' ? '✅' : '⏳'}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Render tables per class */}
      {classResults.map((cls, idx) => (
        <div key={cls.classId} className="print-section" style={{ pageBreakBefore: idx > 0 ? 'always' : 'auto', marginBottom: 40 }}>
          {exam.examType === 'INTERNAL_EXAM' && (
            <h2 style={{ color: '#1e293b', marginBottom: 12, fontSize: '1.25rem', borderBottom: '2px solid #e2e8f0', paddingBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span>{cls.className} <span style={{ color: '#64748b', fontSize: '1rem', fontWeight: 400 }}>— {cls.studentCount} Students</span></span>
                <button className="btn btn-ghost btn-sm no-print" onClick={() => navigate(`/admin/classes/${cls.classId}?tab=reports&exam=${exam.id}`)}>📄 Report cards</button>
              </div>
              <div>
                {cls.status === 'Finalized' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                    {sendBackButton(cls)}
                    <span style={{ fontSize: '0.9rem', color: '#16a34a', fontWeight: 'bold' }}>✅ Finalized</span>
                  </span>
                ) : (
                  <span style={{ fontSize: '0.9rem', color: '#d97706', fontWeight: 'bold' }}>⏳ {cls.status}</span>
                )}
              </div>
            </h2>
          )}
          {exam.examType !== 'INTERNAL_EXAM' && cls.status === 'Finalized' && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>{sendBackButton(cls)}</div>
          )}
          
          {cls.status !== 'Finalized' ? (
            <div className="alert alert-warning" style={{ background: '#fffbeb', color: '#b45309', border: '1px solid #fcd34d', padding: 16, borderRadius: 8 }}>
              ⏳ Waiting for Class Teacher to finalize marks for {cls.className}.
            </div>
          ) : (
            <>
            {(() => {
              // Who is below the pass mark in each subject (absent "AB" is not counted)
              const below = cls.subjects.map(sub => ({
                name: sub.name,
                n: cls.results.filter(r => typeof r.subjects[sub.id] === 'number' && Math.round((r.subjects[sub.id] / sub.maxMarks) * 100) < passMark).length,
              })).filter(x => x.n > 0);
              return (
                <div className={`alert ${below.length ? 'alert-info' : 'alert-success'} no-print`} style={{ marginBottom: 10 }}><div>
                  {below.length
                    ? <>Below the pass mark ({passMark}%): {below.map(b => <strong key={b.name} style={{ marginRight: 10 }}>{b.name} {b.n}</strong>)} <span style={{ color: '#64748b' }}>· red marks in the table</span></>
                    : <>✅ Every student is at or above the pass mark ({passMark}%) in every subject.</>}
                </div></div>
              );
            })()}
            <div className="data-card" style={{ overflowX: 'auto', margin: 0 }}>
            <table className="data-table" style={{ whiteSpace: 'nowrap' }}>
              <thead>
                <tr>
                  <th style={{ position: 'sticky', left: 0, background: '#f8fafc', zIndex: 10 }}>Roll No</th>
                  <th style={{ position: 'sticky', left: '70px', background: '#f8fafc', zIndex: 10, borderRight: '2px solid #e2e8f0' }}>Student Name</th>
                  {cls.subjects.map(sub => (
                    <th key={sub.id} style={{ textAlign: 'center' }}>
                      <div>{sub.name}</div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>Max: {sub.maxMarks}</div>
                      {sub.componentMaxMarks && (
                        <div style={{ fontSize: '0.68rem', color: '#6d28d9', fontWeight: 500, whiteSpace: 'nowrap' }}>{partsSummary(sub.componentMaxMarks)}</div>
                      )}
                    </th>
                  ))}
                  <th style={{ textAlign: 'center', background: '#f0f9ff' }}>Total</th>
                  <th style={{ textAlign: 'center', background: '#f0f9ff' }}>Percentage</th>
                  <th style={{ textAlign: 'center', background: '#f0f9ff' }}>Grade</th>
                  <th className="no-print" style={{ textAlign: 'center' }}>Edit</th>
                </tr>
              </thead>
              <tbody>
                {cls.results.map((row) => (
                  <tr key={row.student.id}>
                    <td style={{ position: 'sticky', left: 0, background: 'white', zIndex: 1 }}>{row.student.rollNumber}</td>
                    <td style={{ position: 'sticky', left: '70px', background: 'white', zIndex: 1, borderRight: '2px solid #e2e8f0', fontWeight: 500 }}>
                      {row.student.name}
                    </td>
                    {cls.subjects.map(sub => {
                      const val = row.subjects[sub.id];
                      const isFail = val !== null && Math.round((val / sub.maxMarks) * 100) < passMark; // below the pass mark = fail grade
                      return (
                        <td key={sub.id} style={{ textAlign: 'center', color: isFail ? '#dc2626' : 'inherit', fontWeight: isFail ? 600 : 400 }}>
                          {val !== null ? val : '—'}
                          {sub.componentMaxMarks && row.components?.[sub.id] && (
                            <div style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 400, whiteSpace: 'nowrap' }}>
                              {partsSummary(row.components[sub.id])}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td style={{ textAlign: 'center', background: '#f8fafc', fontWeight: 600 }}>{row.totalMarks} / {row.totalMaxMarks}</td>
                    <td style={{ textAlign: 'center', background: '#f8fafc', fontWeight: 700, color: row.percentage >= 80 ? '#059669' : row.percentage < 40 ? '#dc2626' : '#1e3a8a' }}>
                      {row.percentage}%
                    </td>
                    <td style={{ textAlign: 'center', background: '#f8fafc', fontWeight: 700 }}>
                      <span className={`badge badge-${gradeTone(row.grade)}`}>
                        {row.grade || '—'}
                      </span>
                    </td>
                    <td className="no-print" style={{ textAlign: 'center' }}>
                      <button className="btn btn-ghost btn-xs" onClick={() => setEditing(row.student.id)} title={`Correct ${row.student.name}'s marks`} aria-label={`Edit ${row.student.name}'s marks`}>✏️</button>
                    </td>
                  </tr>
                ))}
                {cls.results.length === 0 && (
                  <tr>
                    <td colSpan={cls.subjects.length + 6} style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>
                      No students found for this class.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
            </>
          )}
        </div>
      ))}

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

      {/* Unlock Modal */}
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

      {unlockModal && (
        <div className="modal-overlay" onClick={() => setUnlockModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 450 }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ color: '#dc2626' }}>Unlock Exam?</h2>
              <button className="modal-close" onClick={() => setUnlockModal(false)}>✕</button>
            </div>
            <div className="confirm-body">
              <p className="confirm-icon">🔓</p>
              <p className="confirm-msg">Revert <strong>{exam.name}</strong> back to Open?</p>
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
