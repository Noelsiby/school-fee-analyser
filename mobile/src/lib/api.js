// Talks to the school's server. One app serves every school: the parent types their school's web
// address once (see choose-school.js) and it is remembered on the phone. A build can also fix the
// address (extra.apiUrl) and, with extra.chooseSchool, still ask: the built address then only
// keeps phones that were already signed in working.
import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import { getItem, setItem, removeItem } from './storage';

const extra = Constants.expoConfig?.extra || {};
const BUILT = (process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || '').replace(/\/$/, '');
export const CHOOSE_SCHOOL = !!extra.chooseSchool;
const SERVER_KEY = 'schoolServer';

let server = CHOOSE_SCHOOL ? '' : BUILT; // '' = no school chosen yet
let serverReady = !CHOOSE_SCHOOL;
const serverListeners = new Set();
const announce = () => serverListeners.forEach((fn) => fn({ server, ready: serverReady }));

export const getServer = () => server;
/** The built-in address, for phones that were signed in before the app could ask. */
export const builtServer = () => BUILT;

/** Read the remembered school address. Call once when the app starts. */
export async function loadServer() {
  if (CHOOSE_SCHOOL) {
    try { server = (await getItem(SERVER_KEY)) || ''; } catch { server = ''; }
  }
  serverReady = true;
  announce();
}
export async function setServer(url) {
  server = url.replace(/\/$/, '');
  await setItem(SERVER_KEY, server).catch(() => {});
  await removeItem('schoolProfile').catch(() => {}); // the old school's saved name
  announce();
}
export async function clearServer() {
  server = '';
  await removeItem(SERVER_KEY).catch(() => {});
  await removeItem('schoolProfile').catch(() => {});
  announce();
}
export function useServer() {
  const [state, setState] = useState({ server, ready: serverReady });
  useEffect(() => { serverListeners.add(setState); setState({ server, ready: serverReady }); return () => { serverListeners.delete(setState); }; }, []);
  return state;
}

/** "mathaschool.in", "portal.x.in" or a full address -> the addresses worth trying, best first. */
export function addressCandidates(input) {
  let v = String(input || '').trim().replace(/\s+/g, '').replace(/\/+$/, '');
  if (!v) return [];
  const hasScheme = /^https?:\/\//i.test(v);
  const host = v.replace(/^https?:\/\//i, '').split('/')[0];
  const local = /^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?$/.test(host);
  const scheme = hasScheme ? v.match(/^https?/i)[0].toLowerCase() : local ? 'http' : 'https';
  const bare = `${scheme}://${host}`;
  const out = [bare];
  if (!local && !host.startsWith('portal.') && !host.startsWith('www.')) out.push(`${scheme}://portal.${host}`);
  return out;
}

/** Ask each candidate address for the school's public details; the first that answers is the school. */
export async function findSchool(input) {
  for (const base of addressCandidates(input)) {
    try {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
      const res = await fetch(`${base}/api/public/school`, ctl ? { signal: ctl.signal } : undefined);
      if (timer) clearTimeout(timer);
      if (!res.ok) continue;
      const d = await res.json();
      if (d && typeof d.name === 'string') return { server: base, school: d };
    } catch { /* try the next address */ }
  }
  return null;
}

let token = null;
let onSignedOut = null;

export const setToken = (t) => { token = t; };
/** Called when the server says the login is no longer valid (e.g. the school reset the PIN). */
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000); // a sleeping server can be slow; never wait forever
    res = await fetch(`${server}/api/app${path}`, {
      signal: ctl.signal,
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    clearTimeout(timer);
  } catch {
    throw new Error('Could not reach the school. Please check your internet and try again.');
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && token) onSignedOut?.();
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

/** Address of a child's photo (needs the login header). */
export const photoSource = (childId) => ({
  uri: `${server}/api/app/children/${childId}/photo`,
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});
