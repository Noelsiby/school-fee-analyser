// Colours and spacing shared by every screen (same navy + gold as the school portal).
export const C = {
  navy: '#1e3a8a',
  navyLight: '#eef2ff',
  gold: '#d4a017',
  ink: '#0f172a',
  muted: '#64748b',
  faint: '#94a3b8',
  line: '#e2e8f0',
  bg: '#f4f6fb',
  card: '#ffffff',
  green: '#16a34a',
  greenBg: '#dcfce7',
  red: '#dc2626',
  redBg: '#fee2e2',
  amber: '#d97706',
  amberBg: '#fef3c7',
  blue: '#2563eb',
  blueBg: '#dbeafe',
};

/** Badge colours for a grade: A green, B/C blue, D amber, fail red. */
export function gradeColors(grade) {
  if (!grade) return { fg: C.muted, bg: C.line };
  if (grade.startsWith('A')) return { fg: '#166534', bg: C.greenBg };
  if (grade.startsWith('B') || grade.startsWith('C')) return { fg: '#1e40af', bg: C.blueBg };
  if (grade === 'D') return { fg: '#92400e', bg: C.amberBg };
  return { fg: '#991b1b', bg: C.redBg };
}

// Each school has its own main colour (set on its website). Screens read C.navy when they draw,
// and the app re-draws when the colour changes (see Root in app/_layout.js).
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
const STANDARD = { navy: C.navy, navyLight: C.navyLight };
export function setBrand(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) { C.navy = STANDARD.navy; C.navyLight = STANDARD.navyLight; return; }
  let c = hex2rgb(hex);
  for (let i = 0; i < 12 && lum(c) > 0.2; i++) c = c.map((v) => v * 0.88); // dark enough for white text
  C.navy = rgb2hex(c);
  C.navyLight = rgb2hex(c.map((v) => v + (255 - v) * 0.92));
}
