// The school's own details (name, address, phones, logo, academic year).
// The admin sets them in Admin → School details; the server sends them before the app starts
// (see loadSchool in main.jsx). These are the fallback if the server can't be reached.
export const SCHOOL = {
  name: 'Matha English Medium School',
  shortName: 'Matha School',
  place: 'Kaikalur, Andhra Pradesh',
  address: 'Bypass Road, Kaikalur, Eluru District, Andhra Pradesh – 521333',
  phones: ['94413 05445', '81436 07640'],
  academicYear: '2026-27',
  logo: null, // data URL of the uploaded logo, or null to use the logo built into the app
  color: '', // the school's main colour (#rrggbb); '' = the standard blue
  unconfigured: false, // true for a brand-new school that has not been through the setup guide yet
};

/** Put the school's saved details into SCHOOL (the same object, so every page sees them). */
// ── School colour: one main colour; the darker and lighter shades are worked out from it ──
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
/** Make any colour dark enough for white text and buttons (a pale logo colour is darkened). */
export function brandSafe(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '#1e3a8a';
  let c = hex2rgb(hex);
  for (let i = 0; i < 12 && lum(c) > 0.2; i++) c = mix(c, [0, 0, 0], 0.12);
  return rgb2hex(c);
}
/** The school's main colour for printed papers (the standard blue when none is chosen). */
export const pdfBrand = () => (SCHOOL.color ? brandSafe(SCHOOL.color) : '#1e3a8a');
export function applyBrand(color) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) { ['--brand', '--brand-dark', '--brand-light', '--brand-soft'].forEach((k) => root.removeProperty(k)); return; }
  const c = hex2rgb(brandSafe(color));
  root.setProperty('--brand', rgb2hex(c));
  root.setProperty('--brand-dark', rgb2hex(mix(c, [0, 0, 0], 0.35)));
  root.setProperty('--brand-light', rgb2hex(mix(c, [255, 255, 255], 0.2)));
  root.setProperty('--brand-soft', rgb2hex(mix(c, [255, 255, 255], 0.92)));
}

/** The most "colourful" colour in a picture (ignores white, grey and black), as #rrggbb, or null. */
export function colorFromImage(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const n = 48, c = document.createElement('canvas'); c.width = c.height = n;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, n, n);
      const px = g.getImageData(0, 0, n, n).data, bins = {};
      for (let i = 0; i < px.length; i += 4) {
        const [r, gg, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
        if (a < 200) continue;
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
        if (mx - mn < 40 || mx < 40) continue; // grey, white or black
        const k = [r, gg, b].map((v) => Math.round(v / 32)).join(',');
        bins[k] = (bins[k] || 0) + 1;
      }
      const best = Object.entries(bins).sort((x, y) => y[1] - x[1])[0];
      resolve(best ? brandSafe(rgb2hex(best[0].split(',').map((v) => v * 32 + 16))) : null);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function applySchool(data) {
  if (!data || typeof data !== 'object') return SCHOOL;
  for (const key of Object.keys(SCHOOL)) if (key in data && data[key] !== undefined) SCHOOL[key] = data[key];
  applyBrand(SCHOOL.color);
  if (typeof document !== 'undefined') document.title = `${SCHOOL.shortName} Exam Manager`;
  return SCHOOL;
}

/** Read the details from the server; wait at most a few seconds so a slow start never blocks the app. */
export async function loadSchool() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch('/api/public/school', { signal: ctl.signal });
    clearTimeout(timer);
    if (res.ok) applySchool(await res.json());
  } catch { /* keep the fallback */ }
  return SCHOOL;
}

/** The school's logo: the uploaded one, else the picture built into the app. */
// The crest bundled with the app belongs to Matha. Any other school without its own logo gets a
// neutral picture instead, never Matha's crest.
const NEUTRAL_LOGO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#e8eefb"/><text x="50" y="66" font-size="52" text-anchor="middle">🏫</text></svg>');
// PDF pictures cannot be SVG, so printed papers get an empty (transparent) picture instead.
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
export const logoSrc = (builtIn, forPdf = false) => SCHOOL.logo || (/matha/i.test(SCHOOL.name) ? builtIn : forPdf ? BLANK_PNG : NEUTRAL_LOGO);

/** "2015-06-15T00:00:00.000Z" → "15-06-2015" (blank if missing). */
export function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d)) return '';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getUTCFullYear()}`;
}

/** Whole years between a date of birth and today (blank if missing). */
export function ageFrom(dateOfBirth) {
  if (!dateOfBirth) return '';
  const dob = new Date(dateOfBirth);
  if (isNaN(dob)) return '';
  const now = new Date();
  let age = now.getFullYear() - dob.getUTCFullYear();
  const beforeBirthday = now.getMonth() < dob.getUTCMonth()
    || (now.getMonth() === dob.getUTCMonth() && now.getDate() < dob.getUTCDate());
  if (beforeBirthday) age--;
  return age >= 0 ? `${age} yrs` : '';
}
