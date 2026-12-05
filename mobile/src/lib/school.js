// The school this app belongs to: its name, logo and phones.
// Each school has its own app build (see app.config.js). The first values come from that build; the
// app then asks the school's own server for the latest, so a change in the website's
// "School details" page shows here too, without a new app.
import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import { getServer } from './api';
import { setBrand } from './theme';
import { getItem, setItem } from './storage';

const built = Constants.expoConfig?.extra?.school || {};
const FALLBACK = { name: built.name || 'Your School', shortName: built.shortName || built.name || 'Your School', place: built.place || '', phones: [], logo: null, color: '' };
const KEY = 'schoolProfile';

let current = FALLBACK;
const listeners = new Set();
const publish = (next) => { setBrand(next.color); current = next; listeners.forEach((fn) => fn(current)); };

/** Call once when the app starts. Never throws: with no connection the app keeps what it has. */
export async function loadSchoolProfile() {
  if (!getServer()) { publish(FALLBACK); return; }
  try {
    const saved = await getItem(KEY);
    if (saved) publish({ ...FALLBACK, ...JSON.parse(saved) });
  } catch { /* nothing saved yet */ }
  try {
    const res = await fetch(`${getServer()}/api/public/school`);
    if (!res.ok) return;
    const d = await res.json();
    publish({ ...FALLBACK, ...d, logo: d.logo || null });
    // The logo picture is too big for the phone's secure storage, so only the text is kept
    const { logo, ...text } = d;
    await setItem(KEY, JSON.stringify(text)).catch(() => {});
  } catch { /* offline: keep the saved or built-in details */ }
}

export function useSchool() {
  const [school, setSchool] = useState(current);
  useEffect(() => { listeners.add(setSchool); setSchool(current); return () => { listeners.delete(setSchool); }; }, []);
  return school;
}
