import { useState, useRef } from 'react';
import { useApi } from '../../hooks/useApi';
import './SetupWizard.css';
import SchoolColorPicker from '../../components/SchoolColorPicker';
import { SCHOOL, applySchool, colorFromImage, applyBrand, logoSrc } from '../../utils/school';
import { readLogo } from '../../utils/logoImage';
import schoolLogo from '../../assets/school-logo.png';
import './admin.css';
import './SchoolDetails.css';

/*
 * Admin → School details. The school's own name, address, phones, academic year and logo, written
 * once here and used everywhere: report cards, progress sheets, login page, results website,
 * parent messages, the app download page and the AI assistant.
 */

export default function SchoolDetailsPage() {
  const { apiCall } = useApi();
  const fileRef = useRef(null);
  const [form, setForm] = useState({
    name: SCHOOL.name, shortName: SCHOOL.shortName, place: SCHOOL.place, address: SCHOOL.address,
    phones: SCHOOL.phones.join(', '), academicYear: SCHOOL.academicYear,
  });
  const [logo, setLogo] = useState(SCHOOL.logo);
  const [color, setColor] = useState(SCHOOL.color || '');   // uploaded logo, or null = the built-in one
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setSaved(false); };

  const pickLogo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { const url = await readLogo(file); setLogo(url); setError(''); setSaved(false); const c = await colorFromImage(url); if (c) { setColor(c); applyBrand(c); } }
    catch (err) { setError(err.message); }
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const data = await apiCall('/api/admin/school', { method: 'PUT', body: { ...form, logo, color } });
      applySchool(data);
      setSaved(true);
      // Reload so every page, menu and report shows the new details
      setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="admin-page sd-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">🏫 School details</h1>
          <p className="page-sub">Your school's name, address, phone numbers and logo. They appear on report cards, the login page, the results website, messages to parents and the app.</p>
        </div>
      </div>

      <form className="sd-card" onSubmit={save}>
        <div className="sd-logo">
          <img src={logo || logoSrc(schoolLogo)} alt="School logo" />
          <div className="sd-logo-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>🖼️ {logo ? 'Change logo' : 'Upload your logo'}</button>
            {logo && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setLogo(null); setSaved(false); }}>Remove logo</button>}
            <p>PNG or JPG, square or round works best. It is shrunk automatically.</p>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={pickLogo} hidden />
          </div>
        </div>
        <SchoolColorPicker value={color} onChange={(c) => { setColor(c); setSaved(false); }} />

        <div className="sd-grid">
          <label className="sd-field sd-wide">
            <span>School name</span>
            <input className="form-input" value={form.name} onChange={set('name')} maxLength={80} required placeholder="e.g. Sunrise English Medium School" />
            <small>Printed at the top of every report card.</small>
          </label>
          <label className="sd-field">
            <span>Short name</span>
            <input className="form-input" value={form.shortName} onChange={set('shortName')} maxLength={30} placeholder="e.g. Sunrise School" />
            <small>Used in menus and the app.</small>
          </label>
          <label className="sd-field">
            <span>Academic year</span>
            <input className="form-input" value={form.academicYear} onChange={set('academicYear')} maxLength={12} required placeholder="2026-27" />
            <small>Like 2026-27. Change it each year.</small>
          </label>
          <label className="sd-field sd-wide">
            <span>Town / state</span>
            <input className="form-input" value={form.place} onChange={set('place')} maxLength={80} placeholder="e.g. Guntur, Andhra Pradesh" />
          </label>
          <label className="sd-field sd-wide">
            <span>Full address</span>
            <textarea className="form-input" rows={2} value={form.address} onChange={set('address')} maxLength={200} placeholder="Street, town, district, state – PIN" />
          </label>
          <label className="sd-field sd-wide">
            <span>Phone numbers</span>
            <input className="form-input" value={form.phones} onChange={set('phones')} placeholder="94413 05445, 81436 07640" />
            <small>Separate with commas (up to 4). Printed on report cards and shown to parents.</small>
          </label>
        </div>

        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {saved && <div className="alert alert-success" role="status">✓ Saved. Refreshing…</div>}

        <div className="sd-actions">
          <button className="btn btn-primary" disabled={saving}>{saving ? <span className="spinner" /> : 'Save school details'}</button>
        </div>
      </form>

      <div className="sd-preview" aria-label="How the report card heading will look">
        <p className="sd-preview-label">How it looks on a report card</p>
        <div className="sd-rc">
          <img src={logoSrc(schoolLogo)} alt="" />
          <div>
            <strong>{(form.name || '').toUpperCase()}</strong>
            <span>{form.address}</span>
            <span>Ph: {form.phones.split(',').map((p) => p.trim()).filter(Boolean).join('  ·  ')}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
