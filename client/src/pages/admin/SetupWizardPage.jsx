import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../../hooks/useApi';
import { SCHOOL, applySchool, logoSrc, colorFromImage, applyBrand } from '../../utils/school';
import SchoolColorPicker from '../../components/SchoolColorPicker';
import { readLogo } from '../../utils/logoImage';
import schoolLogo from '../../assets/school-logo.png';
import './SetupWizard.css';

/*
 * First-time setup for a new school, one step at a time:
 *   1 logo + name   2 address, phones, year   3 classes   4 subjects   5 done
 * Every step saves as soon as "Next" is pressed, so the admin can stop and come back:
 * the guide opens again at the first step that is still empty.
 */

// "Class 3" + section A -> "Class 3 A"; + section 1 -> "Class 3-1"
const withSection = (cls, sec) => { const x = String(sec).trim().toUpperCase(); return /^\d+$/.test(x) ? `${cls}-${x}` : `${cls} ${x}`; };
// What the admin typed for one class -> its section names. "2" = two sections (A, B); "A, B, C" = those names.
const sectionList = (text) => {
  const parts = splitList(text || '');
  if (parts.length === 1 && /^\d+$/.test(parts[0])) {
    const n = Math.min(parseInt(parts[0], 10), 10);
    return n > 1 ? Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i)) : [];
  }
  return parts.map((x) => x.toUpperCase());
};
const PRESET_CLASSES = ['Nursery', 'LKG', 'UKG', 'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5', 'Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10'];
const PRESET_SUBJECTS = ['English', 'Mathematics', 'Telugu', 'Hindi', 'EVS', 'Science', 'Social Studies', 'Computer', 'General Knowledge', 'Drawing'];
const STEPS = ['Logo & name', 'Address & phones', 'Classes', 'Subjects', 'Done'];

/** "2026-27" for dates from June onwards, "2025-26" before that. */
function currentYear() {
  const d = new Date();
  const start = d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
const splitList = (v) => String(v || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

export default function SetupWizardPage() {
  const { apiCall } = useApi();
  const navigate = useNavigate();
  const fileRef = useRef(null);

  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Step 1 + 2
  const fresh = SCHOOL.unconfigured; // a brand-new school: nothing of its own saved yet
  const [logo, setLogo] = useState(SCHOOL.logo);
  const [color, setColor] = useState(SCHOOL.color || '');
  const [name, setName] = useState(fresh ? '' : SCHOOL.name);
  const [shortName, setShortName] = useState(fresh ? '' : SCHOOL.shortName);
  const [shortTouched, setShortTouched] = useState(false);
  const [address, setAddress] = useState(fresh ? '' : SCHOOL.address);
  const [place, setPlace] = useState(fresh ? '' : SCHOOL.place);
  const [phones, setPhones] = useState(fresh ? '' : SCHOOL.phones.join(', '));
  const [year, setYear] = useState(fresh ? currentYear() : SCHOOL.academicYear);

  // Step 3 + 4
  const [classes, setClasses] = useState([]);                 // [{ id, name }] already in the school
  const [pickClasses, setPickClasses] = useState(new Set());
  const [customClasses, setCustomClasses] = useState('');
  const [sectionsBy, setSectionsBy] = useState({}); // { 'Class 1': 'A, B' }
  const [allSections, setAllSections] = useState('');
  const [pickSubjects, setPickSubjects] = useState(new Set());
  const [customSubjects, setCustomSubjects] = useState('');
  const [subjectClassIds, setSubjectClassIds] = useState(new Set());
  const [subjectCount, setSubjectCount] = useState(0);
  const [made, setMade] = useState('');                       // what the last step added, in words
  const [stats, setStats] = useState({ teachers: 0, students: 0 });

  const refresh = useCallback(async () => {
    const [setup, cl] = await Promise.all([apiCall('/api/admin/setup'), apiCall('/api/admin/classes')]);
    const list = (cl.classes || cl || []).map((c) => ({ id: c.id, name: c.name }));
    setClasses(list);
    setSubjectCount(setup.steps.subjects);
    setStats({ teachers: setup.steps.teachers, students: setup.steps.students });
    return { setup, list };
  }, [apiCall]);

  // Open at the first step that is still empty
  useEffect(() => {
    (async () => {
      try {
        const { setup, list } = await refresh();
        setSubjectClassIds(new Set(list.map((c) => c.id)));
        if (!setup.steps.school) setStep(0);
        else if (!setup.steps.classes) setStep(2);
        else if (!setup.steps.subjects) setStep(3);
        else setStep(4);
      } catch (e) { setError(e.message); }
      setReady(true);
    })();
  }, [refresh]);

  const toggle = (setter, value) => setter((s) => { const n = new Set(s); n.has(value) ? n.delete(value) : n.add(value); return n; });

  const pickLogo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { const url = await readLogo(file); setLogo(url); setError(''); const c = await colorFromImage(url); if (c) { setColor(c); applyBrand(c); } } catch (err) { setError(err.message); }
  };

  const saveSchool = async (body) => {
    const data = await apiCall('/api/admin/school', { method: 'PUT', body });
    applySchool(data);
    return data;
  };

  const run = async (fn, next) => {
    setBusy(true); setError('');
    let ok = false;
    try { await fn(); if (next !== undefined) setStep(next); ok = true; }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
    return ok;
  };

  const nextFromLogoName = () => {
    if (!name.trim()) { setError('Please type your school name.'); return; }
    run(() => saveSchool({ name, shortName: shortName.trim() || name.trim().slice(0, 30), logo, color }), 1);
  };
  const nextFromContact = () => {
    if (!/^\d{4}-\d{2,4}$/.test(year.trim())) { setError('Academic year looks like 2026-27.'); return; }
    run(() => saveSchool({ address, place, phones: splitList(phones), academicYear: year.trim() }), 2);
  };
  const renameClass = async (c) => {
    const name = window.prompt('New name for this class:', c.name);
    if (name == null || !name.trim() || name.trim() === c.name) return;
    setError('');
    try { await apiCall(`/api/admin/classes/${c.id}`, { method: 'PUT', body: { name: name.trim() } }); await refresh(); }
    catch (e) { setError(e.message); }
  };
  const removeClass = async (c) => {
    if (!window.confirm(`Delete ${c.name}? This removes the class. You can add it again any time.`)) return;
    setError('');
    try { await apiCall(`/api/admin/classes/${c.id}`, { method: 'DELETE' }); await refresh(); }
    catch (e) { setError(/foreign|constraint|referenc/i.test(e.message) ? `${c.name} already has students or marks, so it cannot be deleted here.` : e.message); }
  };
  const nextFromClasses = () => run(async () => {
    const have = new Set(classes.map((c) => c.name.toLowerCase()));
    // A ticked class with sections (A, B ...) becomes one class per section, e.g. "Class 1 A", "Class 1 B"
    const ticked = PRESET_CLASSES.filter((c) => pickClasses.has(c)).flatMap((c) => {
      const secs = sectionList(sectionsBy[c]);
      return secs.length ? secs.map((x) => withSection(c, x)) : [c];
    });
    const wanted = [...ticked, ...splitList(customClasses)]
      .filter((n, i, a) => a.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i && !have.has(n.toLowerCase()));
    for (const n of wanted) await apiCall('/api/admin/classes', { method: 'POST', body: { name: n } });
    const { list } = await refresh();
    if (!list.length) throw new Error('Pick at least one class to continue.');
    setSubjectClassIds(new Set(list.map((c) => c.id)));
    setMade(wanted.length ? `Added ${wanted.length} class${wanted.length === 1 ? '' : 'es'}.` : '');
    setPickClasses(new Set()); setCustomClasses(''); setSectionsBy({}); setAllSections('');
  }, 3);
  const nextFromSubjects = async () => {
    const ok = await run(async () => {
    const names = [...PRESET_SUBJECTS.filter((s) => pickSubjects.has(s)), ...splitList(customSubjects)]
      .filter((n, i, a) => a.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i);
    if (names.length) {
      if (!subjectClassIds.size) throw new Error('Tick at least one class for these subjects.');
      let added = 0;
      for (const n of names) {
        try { const r = await apiCall('/api/admin/subjects', { method: 'POST', body: { name: n, classIds: [...subjectClassIds] } }); added += r.created?.length || 0; }
        catch (e) { if (!/already exists/i.test(e.message)) throw e; }
      }
      setMade(`Added ${names.length} subject${names.length === 1 ? '' : 's'} (${added} in total across the classes).`);
      setPickSubjects(new Set()); setCustomSubjects('');
    }
    const { setup } = await refresh();
    if (!setup.steps.subjects) throw new Error('Pick at least one subject, or press "Skip for now".');
    });
    if (ok) setStep(4);
  };

  const enter = () => run(async () => { await apiCall('/api/admin/setup/done', { method: 'PUT' }); navigate('/admin/dashboard', { replace: true }); });
  const skipAll = () => { if (window.confirm('Skip the guide? You can add everything later from the menu (Classes, Subjects, School details).')) enter(); };

  if (!ready) return <div className="sw-page"><div className="spinner spinner-dark" /></div>;

  const shownLogo = logoSrc(schoolLogo);
  const preview = logo || (fresh ? null : shownLogo);

  return (
    <div className="sw-page">
      <div className="sw-card">
        <header className="sw-head">
          <div className="sw-brand">
            {preview ? <img src={preview} alt="" /> : <span className="sw-brand-empty" aria-hidden="true">🏫</span>}
            <div>
              <strong>{name.trim() || 'Set up your school'}</strong>
              <span>Step {step + 1} of {STEPS.length}: {STEPS[step]}</span>
            </div>
          </div>
          {step < 4 && <button type="button" className="sw-skip" onClick={skipAll}>Skip the guide</button>}
        </header>
        <ol className="sw-steps" aria-label="Progress">
          {STEPS.map((s, i) => <li key={s} className={i < step ? 'sw-done' : i === step ? 'sw-now' : ''} aria-current={i === step ? 'step' : undefined}><span>{i < step ? '✓' : i + 1}</span>{s}</li>)}
        </ol>

        {error && <div className="alert alert-error" role="alert">{error}</div>}

        {/* 1 — logo and name */}
        {step === 0 && (
          <section className="sw-body">
            <h1>Welcome! Let's set up your school.</h1>
            <p className="sw-lead">First, your school's logo and name. They appear on report cards, the login page, messages to parents and the app.</p>
            <div className="sw-logo">
              {logo ? <img src={logo} alt="Your logo" /> : <div className="sw-logo-empty">🏫<span>No logo yet</span></div>}
              <div>
                <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()}>🖼️ {logo ? 'Change logo' : 'Upload your school logo'}</button>
                {logo && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLogo(null)}>Remove</button>}
                <small>PNG or JPG. It is made smaller automatically. You can add it later.</small>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={pickLogo} hidden />
              </div>
            </div>
            <SchoolColorPicker value={color} onChange={setColor} />
            <label className="sw-field"><span>School name *</span>
              <input className="form-input" value={name} autoFocus maxLength={80} placeholder="e.g. Sunrise English Medium School"
                onChange={(e) => { setName(e.target.value); if (!shortTouched) setShortName(e.target.value.replace(/\s*(English Medium|High|Public)\s*/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 30)); }} />
            </label>
            <label className="sw-field"><span>Short name</span>
              <input className="form-input" value={shortName} maxLength={30} placeholder="e.g. Sunrise School" onChange={(e) => { setShortName(e.target.value); setShortTouched(true); }} />
              <small>Used in the menu and the app. We made a suggestion from your school name.</small>
            </label>
            <div className="sw-actions"><span /><button className="btn btn-primary" disabled={busy} onClick={nextFromLogoName}>{busy ? <span className="spinner" /> : 'Next →'}</button></div>
          </section>
        )}

        {/* 2 — address, phones, year */}
        {step === 1 && (
          <section className="sw-body">
            <h1>Where is your school?</h1>
            <p className="sw-lead">This is printed on every report card and shown to parents.</p>
            <label className="sw-field"><span>Full address</span>
              <textarea className="form-input" rows={2} value={address} maxLength={200} placeholder="Street, town, district, state – PIN" onChange={(e) => setAddress(e.target.value)} /></label>
            <label className="sw-field"><span>Town / state</span>
              <input className="form-input" value={place} maxLength={80} placeholder="e.g. Guntur, Andhra Pradesh" onChange={(e) => setPlace(e.target.value)} /></label>
            <label className="sw-field"><span>Phone numbers</span>
              <input className="form-input" value={phones} placeholder="98765 43210, 98765 00000" onChange={(e) => setPhones(e.target.value)} />
              <small>Separate with commas (up to 4).</small></label>
            <label className="sw-field"><span>Academic year</span>
              <input className="form-input" value={year} maxLength={12} placeholder="2026-27" onChange={(e) => setYear(e.target.value)} /></label>
            <div className="sw-actions"><button className="btn btn-ghost" onClick={() => setStep(0)}>← Back</button><button className="btn btn-primary" disabled={busy} onClick={nextFromContact}>{busy ? <span className="spinner" /> : 'Next →'}</button></div>
          </section>
        )}

        {/* 3 — classes */}
        {step === 2 && (
          <section className="sw-body">
            <h1>Which classes does your school have?</h1>
            <p className="sw-lead">Tick the classes, or type your own names below. You can add or rename them later.</p>
            <div className="sw-chips">
              {PRESET_CLASSES.map((c) => {
                const exists = classes.some((x) => x.name.toLowerCase() === c.toLowerCase());
                return (
                  <button type="button" key={c} disabled={exists} aria-pressed={exists || pickClasses.has(c)}
                    className={`sw-chip ${exists || pickClasses.has(c) ? 'sw-chip-on' : ''}`} onClick={() => toggle(setPickClasses, c)}>
                    {exists || pickClasses.has(c) ? '✓ ' : ''}{c}
                  </button>
                );
              })}
            </div>
            {pickClasses.size > 0 && (
              <div className="sw-secs">
                <strong>Does any class have sections?</strong>
                <small>Leave a class empty if it has no sections. Just type how many sections it has: 2 makes A and B, 3 makes A, B and C. You can also type your own names, like A, B or Red, Blue.</small>
                <div className="sw-secs-all">
                  <input className="form-input" value={allSections} placeholder="Same for all, e.g. 2" onChange={(e) => setAllSections(e.target.value)} aria-label="Sections for all ticked classes" />
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!allSections.trim()}
                    onClick={() => setSectionsBy(Object.fromEntries(PRESET_CLASSES.filter((c) => pickClasses.has(c)).map((c) => [c, allSections])))}>Use for all</button>
                </div>
                {PRESET_CLASSES.filter((c) => pickClasses.has(c)).map((c) => {
                  const secs = sectionList(sectionsBy[c]);
                  return (
                    <div className="sw-sec-row" key={c}>
                      <span className="sw-sec-name">{c}</span>
                      <input className="form-input" value={sectionsBy[c] || ''} placeholder="No sections (or how many, e.g. 2)" aria-label={`Sections of ${c}`}
                        onChange={(e) => setSectionsBy((m) => ({ ...m, [c]: e.target.value }))} />
                      <span className="sw-sec-result">{secs.length ? secs.map((x) => withSection(c, x)).join(', ') : c}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <label className="sw-field"><span>Other classes (optional)</span>
              <input className="form-input" value={customClasses} placeholder="e.g. Class 1A, Class 1B, Pre-KG" onChange={(e) => setCustomClasses(e.target.value)} />
              <small>Separate with commas.</small></label>
            {classes.length > 0 && (
              <div className="sw-have">
                <strong>Already in your school ({classes.length})</strong>
                <small>Made a mistake? Use ✎ to rename a class or ✕ to delete it.</small>
                <div className="sw-have-list">
                  {classes.map((c) => (
                    <span className="sw-have-chip" key={c.id}>{c.name}
                      <button type="button" onClick={() => renameClass(c)} aria-label={`Rename ${c.name}`} title="Rename">✎</button>
                      <button type="button" onClick={() => removeClass(c)} aria-label={`Delete ${c.name}`} title="Delete">✕</button>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="sw-actions"><button className="btn btn-ghost" onClick={() => setStep(1)}>← Back</button><button className="btn btn-primary" disabled={busy} onClick={nextFromClasses}>{busy ? <span className="spinner" /> : 'Next →'}</button></div>
          </section>
        )}

        {/* 4 — subjects */}
        {step === 3 && (
          <section className="sw-body">
            <h1>Which subjects do you teach?</h1>
            <p className="sw-lead">Pick the subjects, then the classes that have them. Add the rest later in <strong>Subjects</strong> (you can also split a subject into Reading / Writing / Dictation there).</p>
            {made && <div className="alert alert-success" role="status">✓ {made}</div>}
            <div className="sw-chips">
              {PRESET_SUBJECTS.map((s) => (
                <button type="button" key={s} aria-pressed={pickSubjects.has(s)} className={`sw-chip ${pickSubjects.has(s) ? 'sw-chip-on' : ''}`} onClick={() => toggle(setPickSubjects, s)}>
                  {pickSubjects.has(s) ? '✓ ' : ''}{s}
                </button>
              ))}
            </div>
            <label className="sw-field"><span>Other subjects (optional)</span>
              <input className="form-input" value={customSubjects} placeholder="e.g. Sanskrit, Moral Science" onChange={(e) => setCustomSubjects(e.target.value)} /></label>
            <div className="sw-field"><span>For which classes?</span><small style={{ display: "block", color: "#64748b", marginBottom: 6 }}>Green classes get these subjects. Un-ticking a class does not delete it, it only skips it for now.</small>
              <div className="sw-chips sw-chips-sm">
                <button type="button" className="sw-link" onClick={() => setSubjectClassIds(new Set(classes.map((c) => c.id)))}>All</button>
                <button type="button" className="sw-link" onClick={() => setSubjectClassIds(new Set())}>None</button>
                {classes.map((c) => (
                  <button type="button" key={c.id} aria-pressed={subjectClassIds.has(c.id)} className={`sw-chip sw-chip-sm ${subjectClassIds.has(c.id) ? 'sw-chip-on' : ''}`} onClick={() => toggle(setSubjectClassIds, c.id)}>{c.name}</button>
                ))}
              </div>
              <small>Tip: add the common subjects for all classes now. For a subject only some classes have (say Telugu), come back and run this step again for just those classes.</small>
            </div>
            <div className="sw-actions">
              <button className="btn btn-ghost" onClick={() => setStep(2)}>← Back</button>
              <span className="sw-right">
                <button className="btn btn-ghost" disabled={busy} onClick={() => setStep(4)}>Skip for now</button>
                <button className="btn btn-primary" disabled={busy} onClick={nextFromSubjects}>{busy ? <span className="spinner" /> : 'Next →'}</button>
              </span>
            </div>
          </section>
        )}

        {/* 5 — done */}
        {step === 4 && (
          <section className="sw-body">
            <h1>🎉 {name.trim() || SCHOOL.name} is ready</h1>
            <p className="sw-lead">The basics are in. Here is what is left, in a good order. Each one opens in the app, and you can do them any time.</p>
            <ul className="sw-todo">
              <li className={stats.teachers ? 'sw-todo-done' : ''}><span>{stats.teachers ? '✓' : '1'}</span><div><strong>Add your teachers</strong><small>Class teachers and subject teachers, with the subjects they teach.</small></div></li>
              <li className={stats.students ? 'sw-todo-done' : ''}><span>{stats.students ? '✓' : '2'}</span><div><strong>Add your students</strong><small>Type them in, or upload a list from Excel / CSV.</small></div></li>
              <li><span>3</span><div><strong>Check the grading</strong><small>Your grades, marks and pass mark.</small></div></li>
              <li><span>4</span><div><strong>Create your first exam</strong><small>Then teachers enter marks and you publish results.</small></div></li>
              <li><span>5</span><div><strong>Connect parents to the Student App</strong><small>Parents install the Android app, type your school address, and sign in with the code you give them (Admin → Student App).</small></div></li>
            </ul>
            <div className="sw-app">
              <div><strong>📱 Student App address for parents</strong><div className="sw-app-addr">{window.location.host}</div></div>
              <button type="button" className="btn btn-ghost" onClick={() => navigator.clipboard?.writeText(window.location.host)}>Copy</button>
            </div>
            <p className="sw-note">{classes.length} classes · {subjectCount} subjects added.</p>
            <div className="sw-actions"><button className="btn btn-ghost" onClick={() => setStep(3)}>← Back</button><button className="btn btn-primary" disabled={busy} onClick={enter}>{busy ? <span className="spinner" /> : 'Enter the app →'}</button></div>
          </section>
        )}
      </div>
    </div>
  );
}
