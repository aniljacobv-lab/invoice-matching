import { useCallback, useEffect, useState } from 'react';
import { api, type Status, type Catalog, type Practice } from './lib/api';
import { Spinner, ErrorNote } from './components/ui';
import TodayPage from './pages/TodayPage';
import PlanPage from './pages/PlanPage';
import StudioPage from './pages/StudioPage';
import PatientsPage from './pages/PatientsPage';
import CompetitorsPage from './pages/CompetitorsPage';
import DemandPage from './pages/DemandPage';
import GrowPage from './pages/GrowPage';
import TeamPage from './pages/TeamPage';
import SettingsPage from './pages/SettingsPage';

export type PageKey = 'today' | 'plan' | 'create' | 'patients' | 'competitors' | 'demand' | 'grow' | 'team' | 'settings';
export interface Ctx { status: Status; catalog: Catalog; practice: Practice; go: (page: PageKey, param?: string) => void; param: string; refresh: () => Promise<void> }

const NAV: { key: PageKey; label: string; icon: string; hint: string }[] = [
  { key: 'today', label: 'Today', icon: '☀️', hint: 'What to do this week' },
  { key: 'plan', label: 'Profit plan', icon: '🧭', hint: 'Where your next hour goes' },
  { key: 'create', label: 'Create', icon: '✏️', hint: 'Posts, videos, newsletters, print' },
  { key: 'patients', label: 'Patients', icon: '💬', hint: 'Who to contact, and why' },
  { key: 'competitors', label: 'Competitors', icon: '🔭', hint: 'How you compare nearby' },
  { key: 'demand', label: 'What patients want', icon: '📈', hint: 'Services to focus on' },
  { key: 'grow', label: 'Grow', icon: '🌱', hint: 'Mailers, events, partners' },
  { key: 'team', label: 'Team & pay', icon: '🧑‍⚕️', hint: 'Hiring and what to pay' },
  { key: 'settings', label: 'Settings', icon: '⚙️', hint: 'Your practice and connections' },
];
const read = (): { page: PageKey; param: string } => { const [p, ...rest] = window.location.hash.replace(/^#\/?/, '').split('/'); return { page: NAV.some((n) => n.key === p) ? (p as PageKey) : 'today', param: rest.join('/') }; };

export default function App() {
  const [route, setRoute] = useState(read);
  const [base, setBase] = useState<{ status: Status; catalog: Catalog; practice: Practice } | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => { try { const [status, catalog, practice] = await Promise.all([api.status(), api.catalog(), api.practice()]); setBase({ status, catalog, practice }); setError(''); } catch (e) { setError((e as Error).message); } }, []);
  useEffect(() => { void refresh(); const h = () => setRoute(read()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, [refresh]);
  const go = useCallback((page: PageKey, param = '') => { window.location.hash = `/${page}${param ? '/' + param : ''}`; window.scrollTo(0, 0); }, []);

  if (error && !base) return <div className="mx-auto max-w-xl p-10"><h1 className="h-page mb-3">ProfitDental</h1><ErrorNote error={`The app could not reach its server. ${error}`} /><button className="btn btn-primary" onClick={() => void refresh()}>Try again</button></div>;
  if (!base) return <div className="p-10"><Spinner label="Opening ProfitDental…" /></div>;
  const ctx: Ctx = { ...base, go, param: route.param, refresh };
  const Page = { today: TodayPage, plan: PlanPage, create: StudioPage, patients: PatientsPage, competitors: CompetitorsPage, demand: DemandPage, grow: GrowPage, team: TeamPage, settings: SettingsPage }[route.page];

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
          {base.status.ai.available ? <>✨ AI writing and research are on</> : <>AI is off · <a className="underline" href="#/settings">how to switch it on</a></>}
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8"><Page ctx={ctx} /></main>
    </div>
  );
}
