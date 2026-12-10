// Google sign-in, the way the Centauri agent does it: Firebase Authentication in the browser, checked again
// on the server for every request. The Firebase library is fetched only when sign-in is switched on.
import { api, type Session, type User } from './api';

type Cfg = NonNullable<Session['firebase']>;
type Loaded = { auth: import('firebase/auth').Auth; mod: typeof import('firebase/auth') };
let loaded: Promise<Loaded> | null = null;
const load = (cfg: Cfg) => (loaded ??= (async () => {
  const [{ initializeApp }, mod] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  return { auth: mod.getAuth(initializeApp({ apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId })), mod };
})());

/** open the Google window, then hand the server the token it issues */
export async function signIn(cfg: Cfg): Promise<User> {
  const { auth, mod } = await load(cfg); const provider = new mod.GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await mod.signInWithPopup(auth, provider);
  try { return (await api.openSession(await cred.user.getIdToken())).user; } catch (e) { await mod.signOut(auth).catch(() => undefined); throw e; }
}
/** a fresh token for someone already signed in on this browser; false when nobody is */
export async function renew(cfg: Cfg): Promise<User | null> {
  const { auth } = await load(cfg); await auth.authStateReady(); if (!auth.currentUser) return null;
  return (await api.openSession(await auth.currentUser.getIdToken(true))).user;
}
export async function signOut(cfg: Cfg | null): Promise<void> {
  if (cfg) { const { auth, mod } = await load(cfg); await mod.signOut(auth).catch(() => undefined); }
  await api.closeSession().catch(() => undefined);
}
/** the words for a sign-in that did not go through */
export function signInError(e: unknown): string {
  const code = (e as { code?: string }).code ?? ''; const msg = (e as Error).message ?? String(e);
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'The Google window was closed before sign-in finished.';
  if (code === 'auth/popup-blocked') return 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';
  if (code === 'auth/unauthorized-domain') return 'This web address is not yet allowed to sign in. In the Firebase console, add it under Authentication, Settings, Authorized domains.';
  if (code === 'auth/operation-not-allowed') return 'Google sign-in is not switched on for this project. In the Firebase console, enable Google under Authentication, Sign-in method.';
  if (code === 'auth/invalid-api-key' || code === 'auth/api-key-not-valid.-please-pass-a-valid-api-key.') return 'The sign-in key for this deployment is wrong. Check FIREBASE_WEB_API_KEY.';
  return msg;
}
