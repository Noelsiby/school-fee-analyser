import { useState, useEffect, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApi } from '../../hooks/useApi';
import Modal from '../../components/Modal';
import MaxMarksField from '../../components/MaxMarksField';
import ApplyAllBar from '../../components/ApplyAllBar';
import { hasParts, partsLabel, initialMaxMarks, savedMaxMarks, toConfigPayload, totalOf } from '../../utils/subjectParts';
import './admin.css';
import './Exams.css';
import NewExamWizard from '../../components/exams/NewExamWizard';

const EMPTY_FORM = { name: '', examType: 'CLASS_EXAM', classId: '', classIds: [], deadline: '' };

export default function ExamsPage() {
  const { apiCall } = useApi();
  const navigate = useNavigate();

  const [exams, setExams] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');   // all | Draft | Open | Closed | published
  const [search, setSearch] = useState('');

  const [modal, setModal] = useState(null); // 'create' | 'config' | 'publish'
  const [deleteModal, setDeleteModal] = useState(null);
  const [publishPublicModal, setPublishPublicModal] = useState(null);
  const [selectedExam, setSelectedExam] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // State for config modal
  const [classSubjects, setClassSubjects] = useState([]);
  const [groupedSubjects, setGroupedSubjects] = useState([]); // Array of { classId, className, studentCount, subjects }
  const [expandedSections, setExpandedSections] = useState({}); // { [classId]: boolean }
  const [maxMarksValues, setMaxMarksValues] = useState({});
  const [configSuccess, setConfigSuccess] = useState([]);

  // State for enhanced Edit modal
  const [editAccordion, setEditAccordion] = useState({ basic: true, classes: true, maxmarks: false });
  const [editEnrollments, setEditEnrollments] = useState([]); // local copy of enrollments
  const [editOverview, setEditOverview] = useState(null); // { classes: [{ classId, className, locked, subjects: [...] }] }
  const [editMaxMarks, setEditMaxMarks] = useState({}); // { subjectId: maxMarks }
  const [addClassId, setAddClassId] = useState('');
  const [editActionError, setEditActionError] = useState('');
  const [editActionLoading, setEditActionLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [examsData, classesData] = await Promise.all([
        apiCall('/api/admin/exams'),
        apiCall('/api/admin/classes')
      ]);
      setExams(examsData.exams);
      setClasses(classesData.classes);
    } catch (e) {
      setError(e.message || 'Failed to load data.');
    } finally {
      setLoading(false);
    }
  }, [apiCall]);

  useEffect(() => { loadData(); }, [loadData]);

  // "+ New exam" opens the step-by-step guide (also from the top bar: /admin/exams?new=1)
  const openCreate = () => { setForm(EMPTY_FORM); setFormError(''); setModal('wizard'); };
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('new') === '1') { setModal('wizard'); window.history.replaceState({}, '', '/admin/exams'); }
  }, []);
  
  const openConfig = async (exam) => {
    setSelectedExam(exam);
    setFormError('');
    setModal('config');
    setSaving(true);
    try {
      let subjects = [];
      let grouped = [];
      const initExpanded = {};

      if (exam.examType === 'INTERNAL_EXAM' && exam.enrollments?.length > 0) {
        const promises = exam.enrollments.map(async (e) => {
          const res = await apiCall(`/api/admin/subjects?classId=${e.classId}`);
          const classSubjects = res.subjects.map(s => ({ ...s, className: e.class.name }));
          
          grouped.push({
            classId: e.classId,
            className: e.class.name,
            studentCount: e.class?._count?.students || 0,
            subjects: classSubjects
          });
          initExpanded[e.classId] = true;
          return classSubjects;
        });
        const results = await Promise.all(promises);
        subjects = results.flat();
      } else {
        const res = await apiCall(`/api/admin/subjects?classId=${exam.classId}`);
        subjects = res.subjects.map(s => ({ ...s, className: exam.class?.name }));
        
        grouped.push({
          classId: exam.classId,
          className: exam.class?.name,
          studentCount: exam.class?._count?.students || 0,
          subjects: subjects
        });
        initExpanded[exam.classId] = true;
      }
      
      setClassSubjects(subjects);
      setGroupedSubjects(grouped);
      setExpandedSections(initExpanded);
      
      const saved = Object.fromEntries(exam.subjectConfigs.map(c => [c.subjectId, savedMaxMarks(c)]));
      const initialValues = {};
      subjects.forEach(s => {
        initialValues[s.id] = initialMaxMarks(s, saved[s.id]); // 100, or R/W/D defaults for split subjects
      });
      setMaxMarksValues(initialValues);
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const openPublish = (exam) => {
    setSelectedExam(exam);
    setFormError('');
    setModal('publish');
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || form.classIds.length === 0) { setFormError('Name and at least one class are required.'); return; }
    setSaving(true); setFormError('');
    try {
      await apiCall('/api/admin/exams', { method: 'POST', body: form });
      setModal(null);
      loadData();
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfigSave = async (e) => {
    e.preventDefault();
    setSaving(true); setFormError('');
    try {
      const configs = classSubjects.map(s => toConfigPayload(s, maxMarksValues[s.id]));
      await apiCall(`/api/admin/exams/${selectedExam.id}/subject-config`, { 
        method: 'POST', 
        body: { configs } 
      });

      // Generate success messages per class for INTERNAL_EXAM
      if (selectedExam.examType === 'INTERNAL_EXAM') {
        const messages = groupedSubjects.map(g => 
          `✅ ${g.className} configured (${g.subjects.length} subjects)`
        );
        setConfigSuccess(messages);
        setTimeout(() => setConfigSuccess([]), 5000);
      }

      setModal(null);
      loadData();
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    setSaving(true); setFormError('');
    try {
      await apiCall(`/api/admin/exams/${selectedExam.id}/publish`, { method: 'PUT' });
      setModal(null);
      loadData();
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePublishPublic = async () => {
    if (!publishPublicModal) return;
    setSaving(true);
    try {
      await apiCall(`/api/admin/exams/${publishPublicModal.id}/publish-results`, { method: 'PUT' });
      setConfigSuccess([
        '✅ Results published! Parents can now view results at /results',
        `Share this link with parents: ${window.location.origin}/results`
      ]);
      setPublishPublicModal(null);
      setTimeout(() => setConfigSuccess([]), 10000);
      loadData();
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUnpublishPublic = async (examId) => {
    setLoading(true);
    try {
      await apiCall(`/api/admin/exams/${examId}/unpublish-results`, { method: 'PUT' });
      setConfigSuccess(['Results hidden from public view']);
      setTimeout(() => setConfigSuccess([]), 5000);
      loadData();
    } catch (e) {
      setError(e.message);
      setLoading(false);
    }
  };



  // Every subject of the exam's classes: is it in this exam, its max marks, who teaches it
  const loadOverview = async (examId) => {
    const o = await apiCall(`/api/admin/exams/${examId}/subjects`);
    setEditOverview(o);
    setEditMaxMarks(prev => {
      const m = { ...prev };
      o.classes.forEach(c => c.subjects.forEach(sub => {
        if (m[sub.id] === undefined) m[sub.id] = initialMaxMarks(sub, sub.inExam ? savedMaxMarks(sub.config) : undefined);
      }));
      return m;
    });
  };

  const openRename = async (exam) => {
    setSelectedExam(exam);
    setForm({ name: exam.name, deadline: exam.deadline ? exam.deadline.split('T')[0] : '' });
    setFormError('');
    setEditActionError('');
    setAddClassId('');
    setEditAccordion({ basic: true, classes: exam.examType === 'INTERNAL_EXAM', maxmarks: false });
    setModal('rename'); // Open modal immediately for better UX

    // Populate enrollments from exam data
    const enrollments = exam.enrollments || [];
    setEditEnrollments(enrollments);

    setEditMaxMarks({});
    setEditOverview(null);
    try { await loadOverview(exam.id); } catch (err) { console.error(err); }
  };

  const handleRename = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setFormError('Name is required.'); return; }
    setSaving(true); setFormError('');
    try {
      await apiCall(`/api/admin/exams/${selectedExam.id}`, { method: 'PUT', body: { name: form.name, deadline: form.deadline } });
      setModal(null);
      loadData();
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMaxMarks = async () => {
    if (!selectedExam) return;
    setEditActionLoading(true); setEditActionError('');
    try {
      const allSubjects = (editOverview?.classes || []).flatMap(c => c.subjects.filter(sub => sub.inExam));
      if (allSubjects.length === 0) {
        setEditActionError('No subjects to configure.');
        return;
      }
      const configs = allSubjects.map(s => toConfigPayload(s, editMaxMarks[s.id]));
      await apiCall(`/api/admin/exams/${selectedExam.id}/max-marks`, { method: 'PUT', body: { configs } });
      setConfigSuccess(['✅ Max marks updated successfully!']);
      setTimeout(() => setConfigSuccess([]), 4000);
      loadData();
    } catch (err) {
      setEditActionError(err.message);
    } finally {
      setEditActionLoading(false);
    }
  };

  const handleAddClass = async () => {
    if (!addClassId || !selectedExam) return;
    setEditActionLoading(true); setEditActionError('');
    try {
      const res = await apiCall(`/api/admin/exams/${selectedExam.id}/classes`, { method: 'POST', body: { classId: Number(addClassId) } });
      // Update local state
      const newEnrollment = res.enrollment;
      setEditEnrollments(prev => [...prev, newEnrollment]);
      await loadOverview(selectedExam.id);
      setAddClassId('');
      loadData();
    } catch (err) {
      setEditActionError(err.message);
    } finally {
      setEditActionLoading(false);
    }
  };

  // Take one subject out of THIS exam (it stays in the class). Asks again if marks are already entered.
  const handleRemoveSubject = async (sub, className) => {
    if (!selectedExam) return;
    if (!window.confirm(`Remove ${sub.name} (${className}) from this exam?\n\nIt stays in the class and can be added back any time.`)) return;
    setEditActionLoading(true); setEditActionError('');
    try {
      try {
        await apiCall(`/api/admin/exams/${selectedExam.id}/subjects/${sub.id}`, { method: 'DELETE' });
      } catch (err) {
        if (!err.data?.needsForce) throw err;
        if (!window.confirm(`${err.data.marks} mark(s) are already entered for ${sub.name}.\n\nRemoving it will DELETE those marks. Continue?`)) return;
        await apiCall(`/api/admin/exams/${selectedExam.id}/subjects/${sub.id}?force=1`, { method: 'DELETE' });
      }
      await loadOverview(selectedExam.id);
      setConfigSuccess([`${sub.name} removed from the exam`]); setTimeout(() => setConfigSuccess([]), 4000);
      loadData();
    } catch (err) {
      setEditActionError(err.message);
    } finally {
      setEditActionLoading(false);
    }
  };

  // Same subject, every class of this exam, in one click
  const handleRemoveEverywhere = async (name, n) => {
    if (!selectedExam) return;
    if (!window.confirm(`Remove ${name} from this exam in all ${n} classes?\n\nIt stays in the classes and can be added back any time.`)) return;
    setEditActionLoading(true); setEditActionError('');
    try {
      let r;
      try {
        r = await apiCall(`/api/admin/exams/${selectedExam.id}/subjects/remove-everywhere`, { method: 'POST', body: { name } });
      } catch (err) {
        if (!err.data?.needsForce) throw err;
        if (!window.confirm(`${err.data.marks} mark(s) are already entered for ${name}.\n\nRemoving it will DELETE those marks. Continue?`)) return;
        r = await apiCall(`/api/admin/exams/${selectedExam.id}/subjects/remove-everywhere`, { method: 'POST', body: { name, force: true } });
      }
      await loadOverview(selectedExam.id);
      const note = r.skipped?.length ? ` (skipped, already finalized: ${r.skipped.map(x => x.class).join(', ')})` : '';
      setConfigSuccess([`${name} removed from ${r.removed.length} class(es)${note}`]); setTimeout(() => setConfigSuccess([]), 6000);
      loadData();
    } catch (err) {
      setEditActionError(err.message);
    } finally {
      setEditActionLoading(false);
    }
  };

  const handleAddSubject = async (sub) => {
    if (!selectedExam) return;
    setEditActionLoading(true); setEditActionError('');
    try {
      await apiCall(`/api/admin/exams/${selectedExam.id}/max-marks`, { method: 'PUT', body: { configs: [toConfigPayload(sub, editMaxMarks[sub.id])] } });
      await loadOverview(selectedExam.id);
      setConfigSuccess([`${sub.name} added to the exam`]); setTimeout(() => setConfigSuccess([]), 4000);
      loadData();
    } catch (err) {
      setEditActionError(err.message);
    } finally {
      setEditActionLoading(false);
    }
  };

  const handleRemoveClass = async (classId, className) => {
    if (!selectedExam) return;
    if (!window.confirm(`Remove ${className} from this exam?`)) return;
    setEditActionLoading(true); setEditActionError('');
    try {
      await apiCall(`/api/admin/exams/${selectedExam.id}/classes/${classId}`, { method: 'DELETE' });
      setEditEnrollments(prev => prev.filter(e => e.classId !== classId));
      loadData();
    } catch (err) {
      setEditActionError(err.message);
    } finally {
      setEditActionLoading(false);
    }
  };

  const handleDeleteExam = async () => {
    if (!deleteModal) return;
    setSaving(true);
    try {
      await apiCall(`/api/admin/exams/${deleteModal.id}`, { method: 'DELETE' });
      setConfigSuccess([`Exam '${deleteModal.name}' has been permanently deleted`]);
      setDeleteModal(null);
      setTimeout(() => setConfigSuccess([]), 5000);
      loadData();
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const statusBadge = (status) => {
    switch(status) {
      case 'Draft': return <span className="badge badge-gray">Draft</span>;
      case 'Open': return <span className="badge badge-green">✍️ Marks entry</span>;
      case 'Closed': return <span className="badge badge-blue">✅ Finalized</span>;
      case 'Completed': return <span className="badge badge-blue">Completed</span>;
      default: return <span className="badge badge-gray">{status}</span>;
    }
  };

  return (
    <div className="admin-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">📝 Exams</h1>
          <p className="page-sub">Create an exam → set max marks → send to teachers → publish results to parents.</p>
        </div>
        <button className="btn btn-primary" onClick={openCreate}>+ New exam</button>
      </div>

      {configSuccess.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          {configSuccess.map((msg, i) => (
            <div key={i} className="alert alert-success" style={{ marginBottom: 8 }}>{msg}</div>
          ))}
        </div>
      )}

      {loading ? (
        <div className="empty-state"><div className="spinner spinner-dark" /></div>
      ) : error ? (
        <div className="empty-state">
          <p style={{ color: '#dc2626' }}>⚠ {error}</p>
          <button className="btn btn-ghost" onClick={loadData}>Retry</button>
        </div>
      ) : exams.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state-icon">📝</p>
          <p className="empty-state-text">No exams yet. Create your first exam!</p>
          <button className="btn btn-primary" onClick={openCreate}>Create Exam</button>
        </div>
      ) : (
        <>
          <div className="ex-toolbar">
            <div className="ex-tabs" role="tablist">
              {[
                ['all', 'All', exams.length],
                ['Draft', 'Draft', exams.filter(e => e.status === 'Draft').length],
                ['Open', 'Marks entry', exams.filter(e => e.status === 'Open').length],
                ['Closed', 'Finalized', exams.filter(e => e.status === 'Closed' && !e.isPublished).length],
                ['published', 'Published', exams.filter(e => e.isPublished).length],
              ].map(([key, label, n]) => (
                <button key={key} role="tab" aria-selected={filter === key} className={`ex-tab${filter === key ? ' ex-tab-on' : ''}`} onClick={() => setFilter(key)}>
                  {label} <span>{n}</span>
                </button>
              ))}
            </div>
            <input className="form-input ex-search" placeholder="Search exam or class…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search exams" />
          </div>

          <div className="ex-list">
            {exams
              .filter(exam => filter === 'all' || (filter === 'published' ? exam.isPublished : filter === 'Closed' ? exam.status === 'Closed' && !exam.isPublished : exam.status === filter))
              .filter(exam => {
                const q = search.trim().toLowerCase();
                if (!q) return true;
                const names = exam.examType === 'INTERNAL_EXAM' ? (exam.enrollments || []).map(e => e.class.name) : [exam.class?.name || ''];
                return exam.name.toLowerCase().includes(q) || names.some(n => n.toLowerCase().includes(q));
              })
              .map(exam => {
                const isConfigured = exam.subjectConfigs.length > 0;
                const isInternal = exam.examType === 'INTERNAL_EXAM';
                const canPublish = !exam.isPublished && exam.status === 'Closed';
                const classList = isInternal
                  ? (exam.enrollments || []).map(e => ({ id: e.class.id, name: e.class.name, done: e.status === 'Finalized' || exam.status === 'Closed' }))
                  : exam.class ? [{ id: exam.class.id, name: exam.class.name, done: exam.status === 'Closed' }] : [];
                const done = classList.filter(c => c.done).length;
                const pct = classList.length ? Math.round((done / classList.length) * 100) : 0;
                const step = exam.status === 'Draft' ? (isConfigured ? 'Ready to send to teachers' : 'Set max marks first')
                  : exam.status === 'Open' ? 'Teachers are entering marks'
                  : exam.isPublished ? 'Results published to parents' : 'Marks finalized: publish when ready';
                return (
                  <div key={exam.id} className={`ex-card ex-${exam.isPublished ? 'published' : exam.status.toLowerCase()}`}>
                    <div className="ex-top">
                      <div className="ex-title">
                        <h3>{exam.name}</h3>
                        <div className="ex-badges">
                          {statusBadge(exam.status === 'Open' ? 'Open' : exam.status)}
                          <span className={`badge ${isInternal ? 'badge-amber' : 'badge-blue'}`}>{isInternal ? 'Internal exam' : 'Class exam'}</span>
                          {exam.isPublished && <span className="badge badge-green">🌐 Published</span>}
                        </div>
                      </div>
                      <div className="ex-meta">
                        <span>🏫 {classList.length} class{classList.length === 1 ? '' : 'es'}</span>
                        <span>📚 {isConfigured ? `${exam.subjectConfigs.length} subjects` : 'Max marks not set'}</span>
                        {exam.deadline && <span>⏰ {new Date(exam.deadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
                      </div>
                    </div>

                    {exam.status !== 'Draft' && classList.length > 0 && (
                      <div className="ex-progress">
                        <div className="ex-progress-label"><span>{step}</span><strong>{done} of {classList.length} classes finalized</strong></div>
                        <div className="ex-bar"><div style={{ width: `${pct}%` }} /></div>
                      </div>
                    )}
                    {exam.status === 'Draft' && <div className="ex-step">👉 {step}</div>}
                    {exam.noTeacher?.length > 0 && (
                      <div className="ex-step" style={{ color: '#b91c1c', background: '#fef2f2' }}>
                        ⚠ No teacher assigned for: {exam.noTeacher.map(n => `${n.subject}${n.classes > 1 ? ` (${n.classes} classes)` : ''}`).join(', ')}. Nobody can enter these marks yet. Assign a teacher under Subjects, or remove the subject from this exam (Edit).
                      </div>
                    )}

                    <div className="ex-chips">
                      {classList.map(c => (
                        <span key={c.id} className={`ex-chip${c.done ? ' ex-chip-done' : ''}`} title={c.done ? 'Finalized' : 'Waiting for marks'}>
                          {c.done ? '✓' : '⏳'} {c.name}
                        </span>
                      ))}
                    </div>

                    <div className="ex-actions">
                      {exam.status === 'Draft' && (
                        <>
                          <button className="btn btn-primary btn-sm" onClick={() => openConfig(exam)}>⚙️ Set max marks</button>
                          <button className="btn btn-primary btn-sm" onClick={() => openPublish(exam)} disabled={!isConfigured}
                            title={!isConfigured ? 'Set max marks first' : 'Teachers can start entering marks'}>🚀 Send to teachers</button>
                        </>
                      )}
                      {exam.status !== 'Draft' && (
                        <button className="btn btn-primary btn-sm" onClick={() => navigate(`/admin/exams/${exam.id}/results`)}>📊 View results</button>
                      )}
                      {canPublish && (
                        <button className="btn btn-sm ex-btn-green" onClick={() => setPublishPublicModal(exam)}>🌐 Publish results</button>
                      )}
                      {exam.isPublished && (
                        <button className="btn btn-ghost btn-sm" style={{ color: '#b45309' }} onClick={() => handleUnpublishPublic(exam.id)}>🚫 Unpublish</button>
                      )}
                      <div style={{ flex: 1 }} />
                      <button className="btn btn-ghost btn-sm" onClick={() => openRename(exam)}>✏️ Edit</button>
                      <button className="btn btn-ghost btn-sm ex-btn-delete" onClick={() => setDeleteModal(exam)} title="Delete exam">🗑️</button>
                    </div>
                  </div>
                );
              })}
          </div>
        </>
      )}

      {/* Edit Exam Modal — Full Accordion */}
      {modal === 'rename' && selectedExam && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 680, maxHeight: '92vh', overflowY: 'auto' }}>
            <div className="modal-header" style={{ position: 'sticky', top: 0, background: 'white', zIndex: 10, borderBottom: '1px solid #e2e8f0' }}>
              <h2 className="modal-title">✏️ Edit Exam — {selectedExam.name}</h2>
              <button className="modal-close" onClick={() => setModal(null)}>✕</button>
            </div>

            {editActionError && <div className="alert alert-error" style={{ margin: '12px 16px 0' }}>⚠ {editActionError}</div>}
            {formError && <div className="alert alert-error" style={{ margin: '12px 16px 0' }}>⚠ {formError}</div>}

            <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>

              {/* ── SECTION 1: Basic Info ── */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => setEditAccordion(a => ({ ...a, basic: !a.basic }))}
                  style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#f8fafc', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: '0.95rem', color: '#1e293b' }}
                >
                  <span>📋 Basic Info</span>
                  <span>{editAccordion.basic ? '▲' : '▼'}</span>
                </button>
                {editAccordion.basic && (
                  <form onSubmit={handleRename} style={{ padding: '16px' }}>
                    <div className="form-group">
                      <label className="form-label">Exam Name <span className="required">*</span></label>
                      <input
                        className="form-input"
                        value={form.name}
                        onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                        autoFocus
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Deadline (Optional)</label>
                      <input
                        type="date"
                        className="form-input"
                        value={form.deadline}
                        onChange={e => setForm(f => ({ ...f, deadline: e.target.value }))}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                        {saving ? <span className="spinner" /> : '💾 Save Name & Deadline'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* ── SECTION 2: Enrolled Classes (Internal Exams only) ── */}
              {selectedExam.examType === 'INTERNAL_EXAM' && (
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
                  <button
                    type="button"
                    onClick={() => setEditAccordion(a => ({ ...a, classes: !a.classes }))}
                    style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#f8fafc', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: '0.95rem', color: '#1e293b' }}
                  >
                    <span>🏫 Enrolled Classes ({editEnrollments.length})</span>
                    <span>{editAccordion.classes ? '▲' : '▼'}</span>
                  </button>
                  {editAccordion.classes && (
                    <div style={{ padding: '16px' }}>

                      {/* Enrolled list */}
                      <div style={{ marginBottom: 16 }}>
                        <p style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: 8, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Currently Enrolled</p>
                        {editEnrollments.length === 0 ? (
                          <p style={{ color: '#94a3b8', fontSize: '0.85rem', fontStyle: 'italic' }}>No classes enrolled.</p>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {editEnrollments.map(e => {
                              const cls = e.class;
                              const studentCount = cls?._count?.students ?? (cls?.students?.length ?? '?');
                              return (
                                <div key={e.classId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8 }}>
                                  <span style={{ fontWeight: 500, fontSize: '0.9rem' }}>
                                    ✅ {cls?.name || `Class #${e.classId}`}
                                    <span style={{ color: '#64748b', fontWeight: 400, marginLeft: 8, fontSize: '0.82rem' }}>({studentCount} students)</span>
                                    {e.status === 'Finalized' && <span style={{ marginLeft: 8, fontSize: '0.75rem', color: '#16a34a', fontWeight: 600 }}>• Finalized</span>}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ color: '#dc2626', borderColor: '#fecaca', fontSize: '0.78rem', padding: '2px 8px' }}
                                    onClick={() => handleRemoveClass(e.classId, cls?.name)}
                                    disabled={editActionLoading}
                                  >
                                    ✕ Remove
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Add class */}
                      <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 14 }}>
                        <p style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: 8, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Add a New Class</p>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <select
                            className="form-input"
                            style={{ flex: 1 }}
                            value={addClassId}
                            onChange={e => setAddClassId(e.target.value)}
                          >
                            <option value="">— Select class to add —</option>
                            {classes
                              .filter(c => !editEnrollments.some(e => e.classId === c.id))
                              .map(c => (
                                <option key={c.id} value={c.id}>{c.name} ({c._count?.students ?? 0} students)</option>
                              ))
                            }
                          </select>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={handleAddClass}
                            disabled={!addClassId || editActionLoading}
                            style={{ whiteSpace: 'nowrap' }}
                          >
                            {editActionLoading ? <span className="spinner" /> : '+ Add'}
                          </button>
                        </div>
                        <p style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 6 }}>
                          Teachers for the new class will be notified automatically.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── SECTION 3: Max Marks per Subject ── */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => setEditAccordion(a => ({ ...a, maxmarks: !a.maxmarks }))}
                  style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#f8fafc', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: '0.95rem', color: '#1e293b' }}
                >
                  <span>📊 Max Marks per Subject</span>
                  <span>{editAccordion.maxmarks ? '▲' : '▼'}</span>
                </button>
                {editAccordion.maxmarks && (
                  <div style={{ padding: '16px' }}>
                    {selectedExam.status !== 'Draft' && (
                      <div className="alert alert-warning" style={{ marginBottom: 12, fontSize: '0.82rem' }}>
                        ⚠️ Changing max marks after teachers have entered marks will affect percentage calculations.
                      </div>
                    )}
                    {!editOverview ? (
                      <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Loading subjects…</p>
                    ) : editOverview.classes.length === 0 ? (
                      <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>No classes in this exam yet.</p>
                    ) : (
                      <>
                        {editOverview.classes.length > 1 && (
                          <ApplyAllBar
                            label="Set all classes to same marks:"
                            subjects={editOverview.classes.flatMap(c => c.subjects.filter(x => x.inExam))}
                            setValues={setEditMaxMarks}
                          />
                        )}
                        {(() => {
                          const byName = {};
                          editOverview.classes.forEach(c => c.subjects.forEach(x => {
                            if (!x.inExam) return;
                            const k = x.name.trim().toLowerCase();
                            (byName[k] = byName[k] || { name: x.name, n: 0 }).n += 1;
                          }));
                          const multi = Object.values(byName).filter(x => x.n > 1);
                          if (!multi.length) return null;
                          return (
                            <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', marginBottom: 12, background: '#fff' }}>
                              <p style={{ fontWeight: 600, fontSize: '0.82rem', marginBottom: 6 }}>🗑 Remove a subject from every class at once</p>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {multi.map(x => (
                                  <button key={x.name} type="button" className="btn btn-ghost btn-sm" disabled={editActionLoading}
                                    onClick={() => handleRemoveEverywhere(x.name, x.n)}>{x.name} · {x.n} classes ✕</button>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                        {editOverview.classes.map(cls => {
                          const singleClass = selectedExam.examType === 'CLASS_EXAM';
                          return (
                            <div key={cls.classId} style={{ marginBottom: 16 }}>
                              {!singleClass && <p style={{ fontWeight: 600, fontSize: '0.88rem', color: '#0f172a', marginBottom: 8 }}>🏫 {cls.className}</p>}
                              {cls.locked && <p style={{ fontSize: '0.78rem', color: '#92400e', marginBottom: 6 }}>🔒 Finalized: send it back to the teacher before changing its subjects.</p>}
                              <ApplyAllBar
                                compact
                                label={singleClass ? 'Set all subjects to same marks:' : `${cls.className} only:`}
                                subjects={cls.subjects.filter(x => x.inExam)}
                                setValues={setEditMaxMarks}
                              />
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {cls.subjects.map(sub => (
                                  <div key={sub.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', padding: '6px 10px', background: sub.inExam ? '#f8fafc' : '#fffbeb', borderRadius: 6, border: `1px solid ${sub.inExam ? '#e2e8f0' : '#fde68a'}`, opacity: sub.inExam ? 1 : 0.9 }}>
                                    <span style={{ fontSize: '0.88rem', fontWeight: 500, minWidth: 140 }}>
                                      {sub.name}
                                      {hasParts(sub) && <span style={{ display: 'block', fontSize: '0.72rem', color: '#6d28d9' }}>{partsLabel(sub.components)}</span>}
                                      <span style={{ display: 'block', fontSize: '0.72rem', color: sub.teachers.length ? '#475569' : '#b91c1c', fontWeight: 600 }}>
                                        {sub.teachers.length ? `👩‍🏫 ${sub.teachers.join(', ')}` : '⚠ No teacher assigned: nobody can enter its marks'}
                                      </span>
                                      {!sub.inExam && <span style={{ display: 'block', fontSize: '0.72rem', color: '#92400e' }}>Not in this exam</span>}
                                    </span>
                                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                      {sub.inExam && (
                                        <MaxMarksField subject={sub} value={editMaxMarks[sub.id]} onChange={v => setEditMaxMarks(prev => ({ ...prev, [sub.id]: v }))} />
                                      )}
                                      {sub.inExam ? (
                                        <button type="button" className="btn btn-ghost btn-sm" disabled={editActionLoading || cls.locked}
                                          title={sub.marks ? `${sub.marks} mark(s) entered` : 'Remove from this exam'}
                                          onClick={() => handleRemoveSubject(sub, cls.className)}>🗑 Remove</button>
                                      ) : (
                                        <button type="button" className="btn btn-ghost btn-sm" disabled={editActionLoading || cls.locked}
                                          onClick={() => handleAddSubject(sub)}>＋ Add to exam</button>
                                      )}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                        <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '4px 0 8px' }}>
                          Teachers see a subject only when a teacher is assigned to it: School setup → Subjects.
                        </p>
                      </>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleSaveMaxMarks}
                        disabled={editActionLoading}
                        style={{ background: '#0f766e', borderColor: '#0f766e' }}
                      >
                        {editActionLoading ? <span className="spinner" /> : '💾 Save Max Marks'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

            </div>{/* end sections */}

            <div className="modal-footer" style={{ position: 'sticky', bottom: 0, background: 'white', borderTop: '1px solid #e2e8f0', padding: '12px 20px' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {modal === 'wizard' && (
        <NewExamWizard classes={classes} onClose={() => setModal(null)}
          onDone={(msg) => { setModal(null); setConfigSuccess([msg]); setTimeout(() => setConfigSuccess([]), 8000); loadData(); }} />
      )}

      {modal === 'create' && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Create New Exam</h2>
              <button className="modal-close" onClick={() => setModal(null)}>✕</button>
            </div>
            <form onSubmit={handleCreate}>
              {formError && <div className="alert alert-error" style={{ marginBottom: 12 }}>⚠ {formError}</div>}
              
              <div className="form-group">
                <label className="form-label">Exam Type</label>
                <div style={{ display: 'flex', gap: '16px', marginBottom: '8px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input 
                      type="radio" 
                      name="examType" 
                      checked={form.examType === 'CLASS_EXAM'} 
                      onChange={() => setForm(f => ({ ...f, examType: 'CLASS_EXAM', classIds: [] }))} 
                    />
                    Class Exam (Single Class)
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input 
                      type="radio" 
                      name="examType" 
                      checked={form.examType === 'INTERNAL_EXAM'} 
                      onChange={() => setForm(f => ({ ...f, examType: 'INTERNAL_EXAM', classId: '' }))} 
                    />
                    Internal Exam (Multi-Class)
                  </label>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Exam Name <span className="required">*</span></label>
                <input 
                  className="form-input" 
                  value={form.name} 
                  placeholder="e.g. First Internal, Mid Term"
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))} 
                  autoFocus 
                />
              </div>

              {form.examType === 'CLASS_EXAM' ? (
                <div className="form-group">
                  <label className="form-label">Select Class <span className="required">*</span></label>
                  <select 
                    className="form-select" 
                    value={form.classId} 
                    onChange={e => setForm(f => ({ ...f, classId: e.target.value }))}
                  >
                    <option value="">— Select Class —</option>
                    {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label">Select Classes <span className="required">*</span></label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', maxHeight: '150px', overflowY: 'auto', border: '1px solid var(--gray-200)', padding: '8px', borderRadius: '8px' }}>
                    {classes.map(c => (
                      <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}>
                        <input 
                          type="checkbox" 
                          checked={form.classIds.includes(c.id)}
                          onChange={e => {
                            const checked = e.target.checked;
                            setForm(f => ({
                              ...f, 
                              classIds: checked ? [...f.classIds, c.id] : f.classIds.filter(id => id !== c.id)
                            }));
                          }}
                        />
                        {c.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Deadline (Optional)</label>
                <input 
                  type="date"
                  className="form-input" 
                  value={form.deadline} 
                  onChange={e => setForm(f => ({ ...f, deadline: e.target.value }))} 
                />
              </div>
              
              <div className="modal-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? <span className="spinner" /> : 'Create (Draft)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Config Modal */}
      {modal === 'config' && selectedExam && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 720 }}>
            <div className="modal-header">
              <h2 className="modal-title">Configure Max Marks</h2>
              <button className="modal-close" onClick={() => setModal(null)}>✕</button>
            </div>
            
            {saving && classSubjects.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center' }}><span className="spinner spinner-dark" /></div>
            ) : (
              <form onSubmit={handleConfigSave}>
                {formError && <div className="alert alert-error" style={{ marginBottom: 12 }}>⚠ {formError}</div>}
                
                <p style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: 16 }}>
                  Set the maximum marks for each subject in <strong>{selectedExam.name}</strong>.
                  {classSubjects.some(s => s.components?.length) && (
                    <> For Reading / Writing / Dictation, type the max marks for each part — leave a part empty if it isn’t in this exam.</>
                  )}
                </p>

                {classSubjects.length === 0 ? (
                  <div className="alert alert-warning">
                    No subjects found for the enrolled classes. Please go to Classes to add subjects first.
                  </div>
                ) : (
                  <>
                    <ApplyAllBar
                      label={selectedExam.examType === 'INTERNAL_EXAM' ? 'Set all classes to same marks:' : 'Set all subjects to same marks:'}
                      subjects={classSubjects}
                      setValues={setMaxMarksValues}
                    />

                    <div style={{ maxHeight: '400px', overflowY: 'auto', paddingRight: '4px' }}>
                      {selectedExam.examType === 'INTERNAL_EXAM' ? (
                        groupedSubjects.map(group => {
                          const isExpanded = expandedSections[group.classId];
                          return (
                            <div key={group.classId} style={{ marginBottom: 16, border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
                              <div 
                                style={{ background: '#f8fafc', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', cursor: 'pointer', userSelect: 'none' }}
                                onClick={() => setExpandedSections(prev => ({ ...prev, [group.classId]: !isExpanded }))}
                              >
                                <div style={{ fontWeight: 600, color: '#1e293b' }}>
                                  📚 {group.className} <span style={{ color: '#64748b', fontSize: '0.85rem', fontWeight: 400, marginLeft: 8 }}>— {group.studentCount} Students</span>
                                </div>
                                <div style={{ color: '#64748b', fontSize: '0.85rem', fontWeight: 500 }}>
                                  {isExpanded ? '▼ Expand' : '▶ Expand'}
                                </div>
                              </div>
                              {isExpanded && (
                                <div style={{ padding: '12px 16px', background: '#fff' }}>
                                  <ApplyAllBar
                                    compact
                                    label={`${group.className} only:`}
                                    subjects={group.subjects}
                                    setValues={setMaxMarksValues}
                                  />
                                  {group.subjects.length === 0 ? (
                                    <div style={{ fontSize: '0.85rem', color: '#64748b' }}>No subjects in this class.</div>
                                  ) : (
                                    group.subjects.map(sub => (
                                      <div key={sub.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingBottom: 12, borderBottom: '1px dashed #e2e8f0' }}>
                                        <div style={{ fontWeight: 500, color: '#334155' }}>
                                          {sub.name}
                                          {hasParts(sub) && <div style={{ fontSize: '0.72rem', color: '#6d28d9', fontWeight: 500 }}>{partsLabel(sub.components)}</div>}
                                        </div>
                                        <MaxMarksField
                                          subject={sub}
                                          value={maxMarksValues[sub.id]}
                                          onChange={v => setMaxMarksValues(prev => ({ ...prev, [sub.id]: v }))}
                                        />
                                      </div>
                                    ))
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        // Flat list for CLASS_EXAM
                        classSubjects.map(sub => (
                          <div key={sub.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                            <div>
                              <div style={{ fontWeight: 600, color: '#334155' }}>📚 {sub.name}</div>
                              <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                                Class: {sub.className}
                                {hasParts(sub) && <span style={{ color: '#6d28d9' }}> · {partsLabel(sub.components)}</span>}
                              </div>
                            </div>
                            <MaxMarksField
                              subject={sub}
                              value={maxMarksValues[sub.id]}
                              onChange={v => setMaxMarksValues(prev => ({ ...prev, [sub.id]: v }))}
                            />
                          </div>
                        ))
                      )}
                    </div>
                    
                    {selectedExam.examType === 'INTERNAL_EXAM' && groupedSubjects.length > 0 && (
                      <div style={{ marginTop: 16, padding: 12, background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#475569', marginBottom: 8 }}>Configuration Summary</div>
                        {groupedSubjects.map(group => {
                          const classTotal = group.subjects.reduce((sum, s) => sum + totalOf(maxMarksValues[s.id]), 0);
                          const subjectBreakdown = group.subjects.map(s => `${s.name}(${totalOf(maxMarksValues[s.id])})`).join(' + ');
                          return (
                            <div key={group.classId} style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: 4 }}>
                              <strong>{group.className}:</strong> {subjectBreakdown || '0'} = {classTotal} total
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                <div className="modal-footer" style={{ marginTop: 20 }}>
                  <button type="button" className="btn btn-ghost" onClick={() => setModal(null)}>Cancel</button>
                  <button type="submit" className="btn btn-primary" disabled={saving || classSubjects.length === 0}>
                    {saving ? <span className="spinner" /> : 'Save Configuration'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Publish Modal */}
      {modal === 'publish' && selectedExam && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h2 className="modal-title">Publish Exam</h2>
              <button className="modal-close" onClick={() => setModal(null)}>✕</button>
            </div>
            <div className="confirm-body">
              <p className="confirm-icon">🚀</p>
              <p className="confirm-msg">Publish <strong>{selectedExam.name}</strong>?</p>
              <p className="confirm-sub">
                Once published, this exam becomes <strong>Open</strong>. Notifications will be sent to the Class Teacher and all assigned Subject Teachers to start entering marks.
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={saving} onClick={handlePublish}>
                {saving ? <span className="spinner" /> : 'Yes, Publish Exam'}
              </button>
            </div>
          </div>
        </div>
      )}
      {deleteModal && (
        <div className="modal-overlay" onClick={() => setDeleteModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ color: '#dc2626' }}>Delete Exam</h2>
              <button className="modal-close" onClick={() => setDeleteModal(null)}>✕</button>
            </div>
            <div className="confirm-body">
              {deleteModal.status === 'Draft' ? (
                <>
                  <p className="confirm-icon">🗑️</p>
                  <p className="confirm-msg">Are you sure you want to delete <strong>'{deleteModal.name}'</strong>?</p>
                  <p className="confirm-sub">This cannot be undone.</p>
                </>
              ) : deleteModal.status === 'Open' ? (
                <>
                  <p className="confirm-icon" style={{ fontSize: '3rem' }}>⚠️</p>
                  <p className="confirm-msg" style={{ color: '#b45309' }}>WARNING: '{deleteModal.name}' is currently Open.</p>
                  <p className="confirm-sub" style={{ color: '#dc2626', fontWeight: 500 }}>
                    Teachers may have entered marks already.
                    <br/>ALL marks will be permanently deleted.
                  </p>
                  <p className="confirm-sub" style={{ marginTop: 8 }}>
                    Are you sure?
                  </p>
                </>
              ) : (
                <>
                  <p className="confirm-icon" style={{ fontSize: '3rem' }}>⚠️</p>
                  <p className="confirm-msg" style={{ color: '#b45309' }}>WARNING: '{deleteModal.name}' is a completed exam with finalized results.</p>
                  <p className="confirm-sub" style={{ color: '#dc2626', fontWeight: 500 }}>
                    Deleting will permanently remove all marks, results and grade data for all students.
                  </p>
                  <p className="confirm-sub" style={{ marginTop: 8 }}>
                    This CANNOT be undone. Are you sure?
                  </p>
                </>
              )}
            </div>
            <div className="modal-footer" style={{ marginTop: 24 }}>
              <button className="btn btn-ghost" onClick={() => setDeleteModal(null)}>Cancel</button>
              <button 
                className="btn btn-primary" 
                style={{ background: '#dc2626', borderColor: '#dc2626' }} 
                disabled={saving} 
                onClick={handleDeleteExam}
              >
                {saving ? <span className="spinner" /> : (deleteModal.status === 'Open' ? 'Yes, Delete Everything' : deleteModal.status === 'Closed' || deleteModal.status === 'Completed' ? 'Yes, Delete Permanently' : 'Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
      {publishPublicModal && (() => {
        const publishedExam = exams.find(e => e.isPublished);
        return (
          <div className="modal-overlay" onClick={() => setPublishPublicModal(null)}>
            <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 450 }}>
              <div className="modal-header">
                <h2 className="modal-title">Publish Results</h2>
                <button className="modal-close" onClick={() => setPublishPublicModal(null)}>✕</button>
              </div>
              <div className="confirm-body">
                <p className="confirm-icon" style={{ fontSize: '3rem' }}>🌐</p>
                {publishedExam ? (
                  <>
                    <p className="confirm-msg" style={{ color: '#b45309' }}>WARNING</p>
                    <p className="confirm-sub" style={{ fontWeight: 500 }}>
                      This will replace the currently published <strong>'{publishedExam.name}'</strong> results with <strong>'{publishPublicModal.name}'</strong>.
                    </p>
                    <p className="confirm-sub" style={{ marginTop: 8 }}>
                      Parents will see the new results immediately. Continue?
                    </p>
                  </>
                ) : (
                  <>
                    <p className="confirm-msg">Publish results for <strong>'{publishPublicModal.name}'</strong>?</p>
                    <p className="confirm-sub">These results will be instantly visible to parents on the public portal.</p>
                    {publishPublicModal.status === 'Open' && (
                      <div style={{ marginTop: 16, padding: '12px', backgroundColor: '#fffbeb', color: '#b45309', borderRadius: '8px', border: '1px solid #fde68a', fontSize: '0.9rem', textAlign: 'left' }}>
                        <strong>⚠️ Note:</strong> Only finalized classes will be visible to parents. Remaining classes will appear automatically once their Class Teachers finalize.
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="modal-footer" style={{ marginTop: 24 }}>
                <button className="btn btn-ghost" onClick={() => setPublishPublicModal(null)}>Cancel</button>
                <button 
                  className="btn btn-primary" 
                  disabled={saving} 
                  onClick={handlePublishPublic}
                >
                  {saving ? <span className="spinner" /> : (publishedExam ? 'Yes, Publish New Results' : 'Publish Results')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

    </div>
  );
}
