/**
 * ✏️ Admin corrects one student's marks in an exam, even after the teachers submitted and
 * the class teacher finalized. Type a number, "AB" for absent, or leave blank. Subjects with
 * parts (Reading / Writing / Dictation) get a box per part. The change is saved straight away,
 * recorded in the audit log, and the class teacher gets a notification.
 */
import { useEffect, useState } from 'react';
import { useApi } from '../../hooks/useApi';
import { partKeys, keyLabel } from '../../utils/subjectParts';

const toText = (mark) => (mark?.isAbsent ? 'AB' : mark?.marksObtained ?? '');

export default function EditStudentMarks({ examId, studentId, onClose, onSaved }) {
  const { apiCall } = useApi();
  const [d, setD] = useState(null);
  const [vals, setVals] = useState({});    // subjectId → '45' | 'AB' | '' | { Main, Reading, ... }
  const [absent, setAbsent] = useState({}); // subjectId → true (for subjects with parts)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiCall(`/api/admin/exams/${examId}/students/${studentId}/marks`).then((r) => {
      setD(r);
      const v = {}; const a = {};
      r.subjects.forEach((s) => {
        if (s.componentMaxMarks) {
          const saved = s.mark?.componentMarks;
          v[s.id] = Object.fromEntries(partKeys(s.componentMaxMarks).map((k) => [k, saved ? (saved[k] ?? '') : (k === 'Main' ? (s.mark?.marksObtained ?? '') : '')]));
          a[s.id] = !!s.mark?.isAbsent;
        } else v[s.id] = String(toText(s.mark));
      });
      setVals(v); setAbsent(a);
    }).catch((e) => setError(e.message));
  }, [apiCall, examId, studentId]);

  const save = async () => {
    setBusy(true); setError('');
    try {
      const marks = d.subjects.map((s) => (s.componentMaxMarks
        ? (absent[s.id] ? { subjectId: s.id, absent: true } : { subjectId: s.id, componentMarks: vals[s.id] })
        : { subjectId: s.id, marksObtained: String(vals[s.id]).trim() }));
      const r = await apiCall(`/api/admin/exams/${examId}/students/${studentId}/marks`, { method: 'PUT', body: { marks } });
      onSaved(r.changed);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
        <div className="modal-header">
          <h2 className="modal-title">✏️ {d ? `${d.student.name} · Roll ${d.student.rollNumber}` : 'Edit marks'}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {error && <div className="alert alert-error" style={{ marginBottom: 10 }}>⚠ {error}</div>}
        {!d ? !error && <div className="spinner spinner-dark" /> : (
          <>
            <p style={{ color: '#64748b', fontSize: '0.85rem', marginTop: 0 }}>
              {d.exam.name} · {d.student.className}. Type the mark, <strong>AB</strong> for absent, or leave it empty.
              {d.finalized && ' The class teacher has finalized this class: your change is saved as final and they get a notification.'}
            </p>
            <div style={{ display: 'grid', gap: 8, maxHeight: '55vh', overflowY: 'auto' }}>
              {d.subjects.map((s) => (
                <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 10, flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 140px' }}>
                    <strong>{s.name}</strong>
                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>out of {s.maxMarks}</div>
                  </div>
                  {s.componentMaxMarks ? (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      {!absent[s.id] && partKeys(s.componentMaxMarks).map((k) => (
                        <label key={k} style={{ display: 'grid', fontSize: '0.7rem', color: '#64748b' }}>
                          {keyLabel(k, 'Main')} /{s.componentMaxMarks[k]}
                          <input className="form-input" style={{ width: 64, margin: 0 }} type="number" min="0" max={s.componentMaxMarks[k]}
                            value={vals[s.id]?.[k] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [s.id]: { ...v[s.id], [k]: e.target.value } }))} />
                        </label>
                      ))}
                      <label style={{ fontSize: '0.8rem', display: 'flex', gap: 4, alignItems: 'center' }}>
                        <input type="checkbox" checked={!!absent[s.id]} onChange={(e) => setAbsent((a) => ({ ...a, [s.id]: e.target.checked }))} /> AB
                      </label>
                    </div>
                  ) : (
                    <input className="form-input" style={{ width: 90, margin: 0, textAlign: 'center', fontWeight: 700 }} value={vals[s.id] ?? ''}
                      onChange={(e) => setVals((v) => ({ ...v, [s.id]: e.target.value }))} aria-label={`${s.name} marks`} placeholder="—" />
                  )}
                </div>
              ))}
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? <span className="spinner" /> : '✓ Save marks'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
