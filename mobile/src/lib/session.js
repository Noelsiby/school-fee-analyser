// The signed-in parent: their login token, children (brothers and sisters) and
// which child is being viewed. Kept on the phone so the app stays signed in.
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import { api, setToken, setSignedOutHandler, loadServer, getServer, setServer, builtServer } from './api';
import { getItem, setItem, removeItem } from './storage';
import { registerForPush } from './notifications';

const KEY = 'matha-session';
const SessionContext = createContext(null);

export function SessionProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(null); // { token, phone, children, childId }

  const save = useCallback(async (s) => {
    setSession(s);
    setToken(s?.token || null);
    if (s) await setItem(KEY, JSON.stringify(s)); else await removeItem(KEY);
  }, []);

  // Sign out: stop notifications to this phone first (best effort), then forget the login
  const signOut = useCallback(async () => {
    if (session?.pushToken) await api('/push-token', { method: 'DELETE', body: { token: session.pushToken } }).catch(() => {});
    await save(null);
  }, [save, session]);

  // Once signed in, register this phone for notifications (asks permission the first time)
  useEffect(() => {
    if (!session?.token) return;
    let cancelled = false;
    (async () => {
      const pushToken = await registerForPush();
      if (cancelled || !pushToken) return;
      try {
        await api('/push-token', { method: 'POST', body: { token: pushToken, platform: Platform.OS } });
        if (pushToken !== session.pushToken) await save({ ...session, pushToken });
      } catch { /* try again next time the app opens */ }
    })();
    return () => { cancelled = true; };
  }, [session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore the login when the app opens, and refresh the list of children
  useEffect(() => {
    setSignedOutHandler(() => save(null));
    (async () => {
      try {
        await loadServer();
        const raw = await getItem(KEY);
        if (raw) {
          const s = JSON.parse(raw);
          // Signed in before the app could ask for the school: keep using the school it was built for
          if (!getServer() && builtServer()) await setServer(builtServer());
          setToken(s.token);
          setSession(s);
          // Open the app at once from the saved login; refresh the list of children in the background
          // (a sleeping server can take a minute to wake, and the app must not freeze meanwhile).
          setReady(true);
          api('/me').then(async (me) => {
            const childId = me.children.some((c) => c.id === s.childId) ? s.childId : me.children[0]?.id ?? null;
            await save({ ...s, phone: me.phone, children: me.children, childId });
          }).catch(() => { /* offline or slow: keep the saved list */ });
        }
      } finally {
        setReady(true);
      }
    })();
  }, [save]);

  const signIn = useCallback(async ({ token, phone, children }) => {
    await save({ token, phone, children, childId: children.length === 1 ? children[0].id : null });
  }, [save]);

  const chooseChild = useCallback((childId) => save({ ...session, childId }), [save, session]);

  const child = session?.children?.find((c) => c.id === session.childId) || null;

  return (
    <SessionContext.Provider value={{ ready, session, child, signIn, signOut, chooseChild }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
