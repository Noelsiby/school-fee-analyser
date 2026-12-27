/**
 * school.js — the school's own details (name, address, phones, logo, academic year).
 * The admin sets them once in Admin → School details; every report, page and message uses them.
 * Matha's details are the defaults, so an existing school keeps working with nothing saved.
 */
const KEY = 'school_profile';

const DEFAULTS = {
  name: 'Matha English Medium School',
  shortName: 'Matha School',
  place: 'Kaikalur, Andhra Pradesh',
  address: 'Bypass Road, Kaikalur, Eluru District, Andhra Pradesh – 521333',
  phones: ['94413 05445', '81436 07640'],
  academicYear: '2026-27',
  logo: null, // data URL of an uploaded logo; null = the logo built into the app
  color: '', // the school's main colour as #rrggbb; '' = the standard blue
  unconfigured: false, // true for a brand-new school that has not been through the setup guide yet
};

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Clean what the admin typed. Throws a readable message when something is not usable. */
function clean(input, old = DEFAULTS) {
  const out = { ...old };
  if ('name' in input) { out.name = text(input.name, 80); if (!out.name) throw new Error('Please enter the school name.'); }
  if ('shortName' in input) out.shortName = text(input.shortName, 30) || out.name.slice(0, 30);
  if ('place' in input) out.place = text(input.place, 80);
  if ('address' in input) out.address = text(input.address, 200);
  if ('phones' in input) {
    const list = Array.isArray(input.phones) ? input.phones : String(input.phones || '').split(/[,\n]/);
    out.phones = list.map((p) => text(p, 20)).filter(Boolean).slice(0, 4);
  }
  if ('academicYear' in input) {
    out.academicYear = text(input.academicYear, 12);
    if (!/^\d{4}-\d{2,4}$/.test(out.academicYear)) throw new Error('Academic year looks like 2026-27.');
  }
  if ('logo' in input) {
    if (input.logo === null || input.logo === '') out.logo = null;
    else {
      const logo = String(input.logo);
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)) throw new Error('The logo must be a PNG, JPG or WEBP picture.');
      if (logo.length > 600_000) throw new Error('The logo picture is too big (keep it under about 400 KB).');
      out.logo = logo;
    }
  }
  if ('color' in input) {
    const c = String(input.color || '').trim().toLowerCase();
    if (c && !/^#[0-9a-f]{6}$/.test(c)) throw new Error('The colour must look like #1e3a8a.');
    out.color = c;
  }
  delete out.unconfigured; // any save means the school has now set its own details
  out.unconfigured = false;
  return out;
}

/** Neutral details for a brand-new school, so it never shows another school's name. */
function blankSchool() {
  const d = new Date();
  const start = d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1;
  return { name: 'Your School', shortName: 'Your School', place: '', address: '', phones: [], academicYear: `${start}-${String((start + 1) % 100).padStart(2, '0')}`, logo: null, color: '', unconfigured: true };
}

async function getSchool(prisma) {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
    // A brand-new site (no profile, no users) is neutral, never Matha's
    if (!row && (await prisma.user.count()) === 0) return blankSchool();
    return { ...DEFAULTS, ...(row?.value && typeof row.value === 'object' ? row.value : {}) };
  } catch (e) {
    console.error('[school] could not load school details, using defaults:', e.message);
    return { ...DEFAULTS };
  }
}

async function saveSchool(prisma, input) {
  const value = clean(input, await getSchool(prisma));
  await prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  return value;
}

module.exports = { DEFAULTS, getSchool, saveSchool, clean, blankSchool };
