// Sign-in, the way the Centauri agent of the P360 platform does it: Firebase Authentication with a Google
// account in the browser, and every request checked on the server. The browser is never trusted.
//
//   mode       off     no sign-in: a laptop, or a deployment something else guards (PROFITDENTAL_AUTH=off)
//              firebase  PROFITDENTAL_AUTH=firebase, or FIREBASE_PROJECT_ID with PROFITDENTAL_ALLOWED_EMAILS
//              locked  on Cloud Run with neither: the API answers 503 until one is chosen. An app that holds
//                      patient lists does not open to the internet by default.
//   who        only Google accounts with a verified email that is on PROFITDENTAL_ALLOWED_EMAILS
//              (addresses, or @domain for everyone at a domain). An empty list admits nobody.
//              Any other sign-in provider is refused, as on the platform (functions/sign-in-policy.js).
//   session    the browser posts its Firebase ID token to /api/session; it is checked and kept as the
//              __session cookie (HttpOnly, Secure). That is the one cookie Firebase Hosting passes through
//              to Cloud Run. An "Authorization: Bearer" header works too. Tokens last an hour and the
//              browser renews them.
//
// A token is verified here without a Google library: RS256 against Google's published certificates,
// then issuer, audience, expiry, provider, verified email, and the allow list.
import { createPublicKey, createVerify } from 'node:crypto';

type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;
export interface User { uid: string; email: string; name: string }
export interface AuthPublic { mode: 'off' | 'firebase' | 'locked'; reason: string | null; firebase: { apiKey: string; authDomain: string; projectId: string } | null }
export interface Auth { mode: AuthPublic['mode']; describe(): AuthPublic; verify(token: string): Promise<User>; allowed(email: string): boolean }
export class AuthError extends Error { constructor(message: string, readonly status = 401) { super(message); } }

const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const b64 = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const SKEW_S = 60;

export function createAuth({ env = process.env, fetchFn = fetch, now = () => Date.now() }: { env?: Env; fetchFn?: Fetch; now?: () => number } = {}): Auth {
  const projectId = (env.FIREBASE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || '').trim();
  const list = (env.PROFITDENTAL_ALLOWED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const asked = (env.PROFITDENTAL_AUTH || '').trim().toLowerCase();
  const mode: Auth['mode'] = asked === 'off' ? 'off' : asked === 'firebase' || (env.FIREBASE_PROJECT_ID && list.length) ? 'firebase' : env.K_SERVICE ? 'locked' : 'off';
  const reason = mode === 'locked' ? 'Sign-in is not set up for this deployment. Set PROFITDENTAL_AUTH=firebase with FIREBASE_PROJECT_ID, FIREBASE_WEB_API_KEY and PROFITDENTAL_ALLOWED_EMAILS (see DEPLOY.md).'
    : mode === 'firebase' && !projectId ? 'Sign-in is switched on but FIREBASE_PROJECT_ID is not set.' : mode === 'firebase' && !list.length ? 'Sign-in is switched on but PROFITDENTAL_ALLOWED_EMAILS is empty, so nobody is admitted.' : null;
  const allowed = (email: string) => { const e = email.trim().toLowerCase(); const at = e.lastIndexOf('@'); return at > 0 && (list.includes(e) || list.includes(e.slice(at))); };

  /* Google's signing certificates, kept for as long as Google says they are good */
  let certs: { at: number; ttl: number; byKid: Record<string, string> } | null = null;
  async function certFor(kid: string): Promise<string> {
    if (!certs || now() - certs.at > certs.ttl || !certs.byKid[kid]) {
      const res = await fetchFn(CERTS_URL); if (!res.ok) throw new AuthError('Could not fetch the sign-in certificates. Try again.', 503);
      const age = /max-age=(\d+)/.exec(res.headers.get('cache-control') || ''); certs = { at: now(), ttl: Math.min(Number(age?.[1] ?? 3600), 24 * 3600) * 1000, byKid: (await res.json()) as Record<string, string> };
    }
    const pem = certs.byKid[kid]; if (!pem) throw new AuthError('This sign-in token was not signed by Google.'); return pem;
  }
  const good = new Map<string, { user: User; exp: number }>();   // tokens already checked, until they expire

  async function verify(token: string): Promise<User> {
    if (mode !== 'firebase' || !projectId) throw new AuthError(reason || 'Sign-in is not switched on.', 503);
    const hit = good.get(token); if (hit) { if (hit.exp * 1000 > now()) return hit.user; good.delete(token); }
    const parts = token.split('.'); if (parts.length !== 3) throw new AuthError('That is not a sign-in token.');
    let head: { alg?: string; kid?: string }, c: Record<string, unknown>;
    try { head = JSON.parse(b64(parts[0]!).toString('utf8')); c = JSON.parse(b64(parts[1]!).toString('utf8')); } catch { throw new AuthError('That is not a sign-in token.'); }
    if (head.alg !== 'RS256' || !head.kid) throw new AuthError('That is not a sign-in token.');
    const key = createPublicKey(await certFor(head.kid));   // Google publishes certificates; a certificate in PEM is read for its public key
    if (!createVerify('RSA-SHA256').update(parts[0] + '.' + parts[1]).verify(key, b64(parts[2]!))) throw new AuthError('This sign-in token was not signed by Google.');
    const t = Math.floor(now() / 1000); const fb = (c.firebase ?? {}) as { sign_in_provider?: string };
    if (c.aud !== projectId || c.iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError('This sign-in is for a different app.');
    if (typeof c.exp !== 'number' || c.exp <= t) throw new AuthError('Your sign-in has expired. Sign in again.');
    if (typeof c.iat !== 'number' || c.iat > t + SKEW_S || typeof c.sub !== 'string' || !c.sub) throw new AuthError('That is not a sign-in token.');
    if (fb.sign_in_provider !== 'google.com') throw new AuthError('Sign in with your Google account. Other sign-in methods are not accepted.', 403);
    const email = typeof c.email === 'string' ? c.email.toLowerCase() : '';
    if (!email || c.email_verified !== true) throw new AuthError('Your Google account has no verified email address.', 403);
    if (!allowed(email)) throw new AuthError(`${email} is not on this practice's list. Ask the practice owner to add it.`, 403);
    const user = { uid: c.sub, email, name: typeof c.name === 'string' ? c.name : email };
    if (good.size > 500) good.clear(); good.set(token, { user, exp: c.exp }); return user;
  }
  return { mode, allowed, verify,
    describe: () => ({ mode, reason, firebase: mode === 'firebase' && projectId ? { apiKey: env.FIREBASE_WEB_API_KEY || '', authDomain: env.FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`, projectId } : null }) };
}
/** the token a request carries: the Authorization header, else the __session cookie */
export function tokenOf(headers: Record<string, string | string[] | undefined>): string | null {
  const h = String(headers.authorization ?? ''); if (/^Bearer\s+\S/i.test(h)) return h.replace(/^Bearer\s+/i, '').trim();
  const m = /(?:^|;\s*)__session=([^;]+)/.exec(String(headers.cookie ?? '')); return m ? decodeURIComponent(m[1]!) : null;
}
export const sessionCookie = (token: string | null, secure: boolean) => `__session=${token ? encodeURIComponent(token) : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? 3600 : 0}${secure ? '; Secure' : ''}`;
