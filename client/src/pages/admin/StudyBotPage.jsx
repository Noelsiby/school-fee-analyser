import { useState, useEffect, useCallback } from 'react';
import { useApi } from '../../hooks/useApi';
import './admin.css';
import '../../components/analysis/Analysis.css';

const when = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Admin → 🤖 Study helper: switch on the study chatbot of the Student App, name it, choose the board
 * and languages, set the daily limit, add chapter lists, and check the "this looks wrong" reports.
 */
export default function StudyBotPage() {
  const { apiCall } = useApi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [reports, setReports] = useState([]);
  const [tab, setTab] = useState('open');
  const [cls, setCls] = useState('');
  const [sub, setSub] = useState('');
  const [text, setText] = useState('');
  const [answers, setAnswers] = useState({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState(null);

  const load = useCallback(async () => {
    const d = await apiCall('/api/admin/study-bot');
    setData(d);
    setForm((f) => f || d.settings);
  }, [apiCall]);
  const loadReports = useCallback(async () => {
    const d = await apiCall(`/api/admin/study-bot/reports?status=${tab}`);
    setReports(d.reports);
  }, [apiCall, tab]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);
  useEffect(() => { loadReports().catch(() => {}); }, [loadReports]);

  const flash = (m) => { setNotice(m); setError(''); setTimeout(() => setNotice(''), 4000); };
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleLang = (l) => set('languages', form.languages.includes(l) ? form.languages.filter((x) => x !== l) : [...form.languages, l]);

  const save = async () => {
    setBusy(true);
    try {
      const d = await apiCall('/api/admin/study-bot', { method: 'PUT', body: { ...form, dailyLimit: Number(form.dailyLimit) } });
      setForm(d.settings); await load(); flash('Saved.');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const runTest = async () => {
    setBusy(true); setCheck(null);
    try { setCheck(await apiCall('/api/admin/study-bot/test', { method: 'POST' })); } catch (e) { setCheck({ ok: false, error: e.message }); } finally { setBusy(false); }
  };

  const pickSubject = (c, s) => { setCls(c); setSub(s); setText(data?.syllabus?.[c]?.[s] || ''); };
  const saveChapters = async () => {
    setBusy(true);
    try {
      await apiCall('/api/admin/study-bot/syllabus', { method: 'PUT', body: { className: cls, subject: sub, text } });
      await load(); flash('Chapters saved.');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const resolve = async (r) => {
    try {
      await apiCall(`/api/admin/study-bot/reports/${r.id}`, { method: 'PUT', body: { teacherAnswer: answers[r.id] || '' } });
      await Promise.all([loadReports(), load()]); flash('Marked as checked.');
    } catch (e) { setError(e.message); }
  };

  if (!data || !form) return <div className="admin-page">{error ? <div className="alert alert-error">⚠ {error}</div> : <div className="spinner spinner-dark" />}</div>;
  const classOpts = data.classes;
  const subjects = classOpts.find((c) => c.name === cls)?.subjects || [];

  return (
    <div className="admin-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Study helper</h1>
          <p className="page-sub">A friendly chatbot inside the Student App. Children ask doubts from their own syllabus; anything else is politely refused.</p>
        </div>
      </div>
      {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>⚠ {error}</div>}
      {notice && <div className="alert alert-success" style={{ marginBottom: 12 }}>{notice}</div>}
      {!data.aiReady && <div className="alert alert-error" style={{ marginBottom: 12 }}>The AI key is not set on this site yet, so the helper cannot answer. Add <b>GEMINI_API_KEY</b> (free) or <b>ANTHROPIC_API_KEY</b> in your hosting settings.</div>}

      <div className="data-card an-card">
        <h3 className="an-title">Settings</h3>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <input type="checkbox" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          <b>Switch on the study helper in the Student App</b>
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 12 }}>
          <div className="form-group"><label className="form-label">Helper's name</label>
            <input className="form-input" maxLength={20} value={form.name} onChange={(e) => set('name', e.target.value)} /></div>
          <div className="form-group"><label className="form-label">Syllabus (board)</label>
            <select className="form-input" value={form.board} onChange={(e) => set('board', e.target.value)}>{data.boards.map((b) => <option key={b}>{b}</option>)}</select></div>
          <div className="form-group"><label className="form-label">Questions per child per day</label>
            <input className="form-input" type="number" min="1" max="100" value={form.dailyLimit} onChange={(e) => set('dailyLimit', e.target.value)} /></div>
        </div>
        <div className="form-group"><label className="form-label">Languages children can choose</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {data.languages.map((l) => <label key={l}><input type="checkbox" checked={form.languages.includes(l)} onChange={() => toggleLang(l)} /> {l}</label>)}
          </div></div>
        <details style={{ marginBottom: 12 }}>
          <summary style={{ cursor: 'pointer' }}>A class follows a different board?</summary>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 8, marginTop: 8 }}>
            {classOpts.map((c) => (
              <label key={c.name} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ minWidth: 70 }}>{c.name}</span>
                <select className="form-input" value={form.classBoards?.[c.name] || ''} onChange={(e) => {
                  const m = { ...(form.classBoards || {}) }; if (e.target.value) m[c.name] = e.target.value; else delete m[c.name]; set('classBoards', m);
                }}>
                  <option value="">Same as above</option>{data.boards.map((b) => <option key={b}>{b}</option>)}
                </select>
              </label>
            ))}
          </div>
        </details>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 12 }}>
          <input type="checkbox" style={{ marginTop: 4 }} checked={form.saveChats} onChange={(e) => set('saveChats', e.target.checked)} />
          <span><b>Save the questions for 30 days</b><br /><small className="an-sub">Off by default. When off, nothing a child types is stored. If you switch it on, tell parents; saved questions are deleted after 30 days.</small></span>
        </label>
        <button className="btn btn-primary" onClick={save} disabled={busy}>Save settings</button>
        <button className="btn btn-ghost" style={{ marginLeft: 8 }} onClick={runTest} disabled={busy}>Test the AI</button>
        {check && (check.ok
          ? <div className="alert alert-success" style={{ marginTop: 10 }}>✅ The AI works ({check.provider}, {check.model}).</div>
          : <div className="alert alert-error" style={{ marginTop: 10 }}>⚠ The AI did not answer ({check.provider}{check.model ? `, ${check.model}` : ''}): {check.error}</div>)}
        <p className="an-sub" style={{ marginTop: 10 }}>This month: {data.month.questions} questions, about ${data.month.spentUsd} of the ${data.month.budgetUsd} monthly limit. The helper rests by itself when the limit is reached.</p>
      </div>

      <div className="data-card an-card">
        <h3 className="an-title">Chapters (makes answers more accurate)</h3>
        <p className="an-sub">Type the chapters of a subject, one per line. The helper then sticks to them. Sections like 3 A and 3 B share one list.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <select className="form-input" style={{ maxWidth: 180 }} value={cls} onChange={(e) => { setCls(e.target.value); setSub(''); setText(''); }}>
            <option value="">Class…</option>{classOpts.map((c) => <option key={c.name}>{c.name}</option>)}</select>
          <select className="form-input" style={{ maxWidth: 220 }} value={sub} disabled={!cls} onChange={(e) => pickSubject(cls, e.target.value)}>
            <option value="">Subject…</option>{subjects.map((s) => <option key={s} value={s}>{s}{data.syllabus?.[cls]?.[s] ? ' ✓' : ''}</option>)}</select>
        </div>
        {sub && <>
          <textarea className="form-input" rows={7} maxLength={4000} placeholder={'Chapter 1: Numbers\nChapter 2: Fractions'} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={saveChapters} disabled={busy}>Save chapters</button>
        </>}
      </div>

      <div className="data-card an-card">
        <h3 className="an-title">"This looks wrong" reports {data.openReports > 0 && <span className="badge badge-amber">{data.openReports} new</span>}</h3>
        <p className="an-sub">When a child or parent thinks an answer is wrong, it comes here. Check it, add the right answer if you like, and mark it checked.</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <button className={`btn btn-sm ${tab === 'open' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('open')}>To check</button>
          <button className={`btn btn-sm ${tab === 'resolved' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('resolved')}>Checked</button>
        </div>
        {reports.length === 0 && <p className="an-sub">Nothing here.</p>}
        {reports.map((r) => (
          <div key={r.id} style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
            <div className="an-sub">{r.studentName || 'Student'} · {r.className}{r.subject ? ` · ${r.subject}` : ''} · {when(r.createdAt)}</div>
            <p style={{ margin: '6px 0' }}><b>Question:</b> {r.question}</p>
            <p style={{ margin: '6px 0' }}><b>Helper answered:</b> {r.answer}</p>
            {r.note && <p style={{ margin: '6px 0' }}><b>Note:</b> {r.note}</p>}
            {tab === 'open' ? <>
              <textarea className="form-input" rows={2} placeholder="Correct answer (optional)" value={answers[r.id] || ''} onChange={(e) => setAnswers((a) => ({ ...a, [r.id]: e.target.value }))} />
              <button className="btn btn-primary btn-sm" style={{ marginTop: 6 }} onClick={() => resolve(r)}>Mark as checked</button>
            </> : r.teacherAnswer && <p style={{ margin: '6px 0' }}><b>Teacher:</b> {r.teacherAnswer}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
