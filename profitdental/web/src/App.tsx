import { useCallback, useEffect, useState } from 'react';
import { api, sessionHooks, type Status, type Catalog, type Practice, type Session } from './lib/api';
import { signIn, signOut, renew, signInError } from './lib/session';
import { Spinner, ErrorNote } from './components/ui';
import TodayPage from './pages/TodayPage';
import AgentsPage from './pages/AgentsPage';
import PlanPage from './pages/PlanPage';
import FloorPage from './pages/FloorPage';
import StudioPage from './pages/StudioPage';
import PatientsPage from './pages/PatientsPage';
import CompetitorsPage from './pages/CompetitorsPage';
import DemandPage from './pages/DemandPage';
import GrowPage from './pages/GrowPage';
import TeamPage from './pages/TeamPage';
import SettingsPage from './pages/SettingsPage';

export type PageKey = 'today' | 'agents' | 'plan' | 'floor' | 'create' | 'patients' | 'competitors' | 'demand' | 'grow' | 'team' | 'settings';
export interface Ctx { status: Status; catalog: Catalog; practice: Practice; go: (page: PageKey, param?: string) => void; param: string; refresh: () => Promise<void> }

const NAV: { key: PageKey; label: string; icon: string; hint: string }[] = [
  { key: 'today', label: 'Today', icon: '☀️', hint: 'What to do this week' },
  { key: 'agents', label: 'Your agents', icon: '🏛️', hint: 'Decisions waiting for you' },
  { key: 'plan', label: 'Profit plan', icon: '🧭', hint: 'Where your next hour goes' },
  { key: 'floor', label: 'Practice map', icon: '🗺️', hint: 'Rooms, supplies, forecast' },
  { key: 'create', label: 'Create', icon: '✏️', hint: 'Posts, videos, newsletters, print' },
  { key: 'patients', label: 'Patients', icon: '💬', hint: 'Who to contact, and why' },
  { key: 'competitors', label: 'Competitors', icon: '🔭', hint: 'How you compare nearby' },
  { key: 'demand', label: 'What patients want', icon: '📈', hint: 'Services to focus on' },
  { key: 'grow', label: 'Grow', icon: '🌱', hint: 'Mailers, events, partners' },
  { key: 'team', label: 'Team & pay', icon: '🧑‍⚕️', hint: 'Hiring and what to pay' },
  { key: 'settings', label: 'Settings', icon: '⚙️', hint: 'Your practice and connections' },
];
const read = (): { page: PageKey; param: string } => { const [p, ...rest] = window.location.hash.replace(/^#\/?/, '').split('/'); return { page: NAV.some((n) => n.key === p) ? (p as PageKey) : 'today', param: rest.join('/') }; };

/** the door: nothing behind it is asked for until the server says who is signed in */
function SignIn({ session, onUser }: { session: Session; onUser: () => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const go = async () => { if (!session.firebase) return; setBusy(true); setError(''); try { await signIn(session.firebase); onUser(); } catch (e) { setError(signInError(e)); } finally { setBusy(false); } };
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-3xl text-white" aria-hidden>🦷</div>
        <h1 className="h-page">ProfitDental</h1>
        {session.mode === 'locked' ? <><p className="mt-3 text-base text-slate-600">This deployment is locked until sign-in is set up, so a practice's patient lists are never open to the internet.</p><ErrorNote error={session.reason ?? 'Sign-in is not set up.'} /></>
          : <><p className="mt-3 text-base text-slate-600">Sign in with the Google account your practice has put on its list.</p>
            {session.reason && <ErrorNote error={session.reason} />}{error && <ErrorNote error={error} />}
            <button className="btn btn-primary mt-5 w-full justify-center" disabled={busy || !session.firebase?.apiKey} onClick={() => void go()}>{busy ? 'Waiting for Google…' : 'Sign in with Google'}</button>
            {!session.firebase?.apiKey && <p className="mt-3 text-sm text-slate-500">The sign-in key is missing: set <code className="text-xs">FIREBASE_WEB_API_KEY</code> on the server.</p>}</>}
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null); const [sessionError, setSessionError] = useState('');
  const openDoor = useCallback(async () => {
    try {
      let s = await api.session();
      /* someone who signed in on this browser before is let straight back in with a fresh token */
      if (s.mode === 'firebase' && !s.user && s.firebase?.apiKey) { const user = await renew(s.firebase).catch(() => null); if (user) s = { ...s, user }; }
      sessionHooks(s.mode === 'firebase' && s.firebase ? { renew: async () => !!(await renew(s.firebase!)), signedOut: () => setSession((cur) => (cur ? { ...cur, user: null } : cur)) } : { renew: null, signedOut: null });
      setSession(s); setSessionError('');
    } catch (e) { setSessionError((e as Error).message); }
  }, []);
  useEffect(() => { void openDoor(); }, [openDoor]);
  if (sessionError && !session) return <div className="mx-auto max-w-xl p-10"><h1 className="h-page mb-3">ProfitDental</h1><ErrorNote error={`The app could not reach its server. ${sessionError}`} /><button className="btn btn-primary" onClick={() => void openDoor()}>Try again</button></div>;
  if (!session) return <div className="p-10"><Spinner label="Opening ProfitDental…" /></div>;
  if (session.mode === 'locked' || (session.mode === 'firebase' && !session.user)) return <SignIn session={session} onUser={() => void openDoor()} />;
  return <Shell session={session} onSignOut={async () => { await signOut(session.firebase); setSession({ ...session, user: null }); }} />;
}

function Shell({ session, onSignOut }: { session: Session; onSignOut: () => Promise<void> }) {
  const [route, setRoute] = useState(read);
  const [base, setBase] = useState<{ status: Status; catalog: Catalog; practice: Practice } | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => { try { const [status, catalog, practice] = await Promise.all([api.status(), api.catalog(), api.practice()]); setBase({ status, catalog, practice }); setError(''); } catch (e) { setError((e as Error).message); } }, []);
  useEffect(() => { void refresh(); const h = () => setRoute(read()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, [refresh]);
  const go = useCallback((page: PageKey, param = '') => { window.location.hash = `/${page}${param ? '/' + param : ''}`; window.scrollTo(0, 0); }, []);

  if (error && !base) return <div className="mx-auto max-w-xl p-10"><h1 className="h-page mb-3">ProfitDental</h1><ErrorNote error={`The app could not reach its server. ${error}`} /><button className="btn btn-primary" onClick={() => void refresh()}>Try again</button></div>;
  if (!base) return <div className="p-10"><Spinner label="Opening ProfitDental…" /></div>;
  const ctx: Ctx = { ...base, go, param: route.param, refresh };
  const Page = { today: TodayPage, agents: AgentsPage, plan: PlanPage, floor: FloorPage, create: StudioPage, patients: PatientsPage, competitors: CompetitorsPage, demand: DemandPage, grow: GrowPage, team: TeamPage, settings: SettingsPage }[route.page];

  return (
    <div className="min-h-full lg:flex">
      <aside className="border-b border-stone-200 bg-white lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-3 px-5 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-700 text-xl text-white" aria-hidden>🦷</div>
          <div><div className="font-display text-xl font-bold leading-none text-slate-900">ProfitDental</div><div className="mt-1 text-xs text-slate-500">{base.practice.name}</div></div>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:block lg:space-y-1 lg:overflow-visible">
          {NAV.map((n) => (
            <a key={n.key} href={`#/${n.key}`} aria-current={route.page === n.key ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-semibold transition ${route.page === n.key ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-stone-100'}`}>
              <span aria-hidden className="text-lg">{n.icon}</span>
              <span className="whitespace-nowrap">{n.label}<span className="hidden text-xs font-normal text-slate-400 lg:block">{n.hint}</span></span>
            </a>
          ))}
        </nav>
        <div className="hidden px-5 py-4 text-xs text-slate-400 lg:absolute lg:bottom-0 lg:block">
          {session.user && <div className="mb-2 text-slate-500"><span className="block max-w-[13rem] truncate" title={session.user.email}>{session.user.name}</span><button className="underline" onClick={() => void onSignOut()}>Sign out</button></div>}
          {base.status.ai.available ? <>✨ AI writing and research are on</> : <>AI is off · <a className="underline" href="#/settings">how to switch it on</a></>}
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8"><Page ctx={ctx} /></main>
    </div>
  );
}
