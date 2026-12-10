import { useEffect, useState, type ReactNode } from 'react';

export function PageHeader({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="h-page">{title}</h1>{sub && <p className="mt-1 max-w-2xl text-base text-slate-600">{sub}</p>}</div>
      {right}
    </header>
  );
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) { return <section className={`card p-5 ${className}`}>{children}</section>; }
export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-sm font-semibold text-slate-500">{label}</div>
      <div className="mt-1 text-3xl font-bold tabular-nums text-slate-900">{value}</div>
      {hint && <div className="mt-1 text-sm text-slate-500">{hint}</div>}
    </div>
  );
}
const TONES = { green: 'bg-emerald-100 text-emerald-800', amber: 'bg-amber-100 text-amber-800', red: 'bg-rose-100 text-rose-800', blue: 'bg-sky-100 text-sky-800', gray: 'bg-stone-100 text-slate-600', teal: 'bg-brand-100 text-brand-800' } as const;
export function Pill({ tone = 'gray', children }: { tone?: keyof typeof TONES; children: ReactNode }) { return <span className={`pill ${TONES[tone]}`}>{children}</span>; }
export function SampleNote({ children }: { children: ReactNode }) { return <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{children}</div>; }
export function Spinner({ label = 'Loading…' }: { label?: string }) { return <div className="flex items-center gap-3 py-10 text-slate-500"><span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />{label}</div>; }
export function ErrorNote({ error }: { error: string }) { return <div role="alert" className="my-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>; }

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`card my-4 w-full ${wide ? 'max-w-6xl' : 'max-w-2xl'} shadow-pop`}>
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <h2 className="h-section">{title}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">Close</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
/** copies text and says so for a moment */
export function CopyButton({ text, label = 'Copy', className = 'btn btn-ghost btn-sm' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return <button className={className} onClick={async () => { try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); } setDone(true); setTimeout(() => setDone(false), 1600); }}>{done ? 'Copied ✓' : label}</button>;
}
/** load something when the page opens; reload() fetches it again */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState(''); const [n, setN] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { let live = true; fn().then((d) => { if (live) { setData(d); setError(''); } }).catch((e: Error) => { if (live) setError(e.message); }); return () => { live = false; }; }, [...deps, n]);
  return { data, error, reload: () => setN((x) => x + 1), setData };
}
/** a button that runs an AI action, and explains itself when no model is connected */
export function AiButton({ available, reason, onClick, busy, children }: { available: boolean; reason?: string; onClick: () => void; busy?: boolean; children: ReactNode }) {
  return <button className="btn btn-ghost" disabled={!available || busy} title={available ? 'Uses live AI research' : reason || 'Connect an AI model in Settings to use this'} onClick={onClick}>{busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" /> : <span aria-hidden>✨</span>}{children}</button>;
}
