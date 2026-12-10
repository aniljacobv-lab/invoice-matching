// One piece of marketing, opened for editing: its words on the left, what a patient will see on the
// right, then the checks, the approval, and where it goes.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../App';
import { api, ApiError, shortDate, type PieceC, type ChannelKey, type PublishResult, type PrintFormat } from '../lib/api';
import { Modal, Pill, CopyButton, ErrorNote } from '../components/ui';
import { drawSocialCard, drawVideoFrame, sceneAt, recordVideo, recordingFormat, download, fileName, printHtml, printPiece, PRINT_SIZE, VIDEO_W, VIDEO_H } from '../lib/graphics';

type Set = (p: PieceC) => void;
const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="mb-3 block"><span className="label">{label}{hint && <span className="ml-2 font-normal text-slate-400">{hint}</span>}</span>{children}</label>;
const STAGE: Record<string, { label: string; tone: 'gray' | 'amber' | 'green' | 'teal' }> = { idea: { label: 'Idea', tone: 'gray' }, draft: { label: 'Draft', tone: 'amber' }, ready: { label: 'Approved', tone: 'teal' }, posted: { label: 'Published', tone: 'green' } };
export const StagePill = ({ stage }: { stage: string }) => <Pill tone={STAGE[stage]?.tone ?? 'gray'}>{STAGE[stage]?.label ?? stage}</Pill>;

/* ── social post ─────────────────────────────────────────────────────────── */
function SocialEditor({ piece, set, ctx, canvas }: { piece: PieceC; set: Set; ctx: Ctx; canvas: React.RefObject<HTMLCanvasElement> }) {
  const s = piece.social!; const keys = Object.keys(s.variants) as ChannelKey[];
  const [tab, setTab] = useState<ChannelKey>(keys[0] ?? 'facebook');
  const cur = keys.includes(tab) ? tab : keys[0]!; const v = s.variants[cur] ?? { text: '', hashtags: [] };
  const info = ctx.catalog.channels.find((c) => c.key === cur)!; const others = ctx.catalog.channels.filter((c) => !keys.includes(c.key) && c.key !== 'youtube');
  const upd = (patch: Partial<typeof v>) => set({ ...piece, social: { ...s, variants: { ...s.variants, [cur]: { ...v, ...patch } } } });
  useEffect(() => { if (canvas.current) drawSocialCard(canvas.current, ctx.practice, s.imageHeadline, s.imageSub); }, [s.imageHeadline, s.imageSub, ctx.practice, canvas]);
  const tags = v.hashtags.slice(0, info.hashtags); const used = v.text.length + (tags.length ? tags.join(' ').length + tags.length + 2 : 0);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Channel">
          {keys.map((k) => <button key={k} role="tab" aria-selected={k === cur} className={`btn btn-sm ${k === cur ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab(k)}>{ctx.catalog.channels.find((c) => c.key === k)?.label}</button>)}
          {others.length > 0 && <select className="input !min-h-[32px] !w-auto !py-0 text-sm" value="" aria-label="Add another channel" onChange={(e) => { const k = e.target.value as ChannelKey; if (!k) return; set({ ...piece, social: { ...s, variants: { ...s.variants, [k]: { text: v.text.slice(0, ctx.catalog.channels.find((c) => c.key === k)!.limit), hashtags: v.hashtags } } } }); setTab(k); }}>
            <option value="">+ Add a channel</option>{others.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select>}
        </div>
        <Field label={`What the ${info.label} post says`} hint={`${used} of ${info.limit} characters`}>
          <textarea className={`input min-h-[220px] ${used > info.limit ? '!border-rose-400' : ''}`} value={v.text} onChange={(e) => upd({ text: e.target.value })} />
        </Field>
        {info.hashtags > 0 ? <Field label="Hashtags" hint={`${info.label} shows the first ${info.hashtags}`}><input className="input" value={v.hashtags.join(' ')} onChange={(e) => upd({ hashtags: e.target.value.split(/[\s,]+/).map((h) => h.replace(/^#/, '')).filter(Boolean) })} /></Field> : <p className="muted mb-3">{info.label} does not use hashtags.</p>}
        {keys.length > 1 && <button className="btn btn-ghost btn-sm" onClick={() => { const { [cur]: _gone, ...rest } = s.variants; set({ ...piece, social: { ...s, variants: rest } }); setTab(Object.keys(rest)[0] as ChannelKey); }}>Remove the {info.label} version</button>}
      </div>
      <div>
        <div className="label">The picture that goes with it</div>
        <canvas ref={canvas} className="mb-3 w-full max-w-sm rounded-xl border border-stone-200" aria-label="Preview of the post graphic" />
        <Field label="Headline on the picture"><input className="input" value={s.imageHeadline} onChange={(e) => set({ ...piece, social: { ...s, imageHeadline: e.target.value } })} /></Field>
        <Field label="Smaller line under it"><input className="input" value={s.imageSub} onChange={(e) => set({ ...piece, social: { ...s, imageSub: e.target.value } })} /></Field>
        <button className="btn btn-ghost btn-sm" onClick={() => canvas.current?.toBlob((b) => b && download(b, fileName(piece.title, 'png')), 'image/png')}>Download the picture</button>
      </div>
    </div>
  );
}

/* ── newsletter ──────────────────────────────────────────────────────────── */
function NewsletterEditor({ piece, set, saved }: { piece: PieceC; set: Set; saved: number }) {
  const n = piece.newsletter!; const first = useRef(n.html);   // the editable area is filled once; typing must not reset it
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <Field label="Subject line" hint={`${n.subject.length} characters · under 60 reads best`}><input className="input" value={n.subject} onChange={(e) => set({ ...piece, newsletter: { ...n, subject: e.target.value } })} /></Field>
        <Field label="Preview line" hint="shown beside the subject in the inbox"><input className="input" value={n.preheader} onChange={(e) => set({ ...piece, newsletter: { ...n, preheader: e.target.value } })} /></Field>
        <div className="label">The newsletter <span className="ml-2 font-normal text-slate-400">click in and type to change it</span></div>
        <div className="newsletter-body input max-h-[460px] min-h-[300px] overflow-y-auto !p-4" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Newsletter text"
          onInput={(e) => set({ ...piece, newsletter: { ...n, html: (e.target as HTMLDivElement).innerHTML } })} dangerouslySetInnerHTML={{ __html: first.current }} />
      </div>
      <div>
        <div className="label">How it arrives in the inbox <span className="ml-2 font-normal text-slate-400">updates when you save</span></div>
        <iframe key={saved} title="Newsletter preview" src={`/api/content/${piece.id}/email.html`} className="h-[560px] w-full rounded-xl border border-stone-200 bg-white" sandbox="" />
      </div>
    </div>
  );
}

/* ── short video ─────────────────────────────────────────────────────────── */
function VideoEditor({ piece, set, ctx }: { piece: PieceC; set: Set; ctx: Ctx }) {
  const v = piece.video!; const canvas = useRef<HTMLCanvasElement>(null);
  const [sel, setSel] = useState(0); const [playing, setPlaying] = useState(false); const [rec, setRec] = useState<number | null>(null); const [err, setErr] = useState('');
  const total = v.scenes.reduce((s, x) => s + Math.max(1, x.seconds), 0); const fmt = recordingFormat();
  useEffect(() => {   // a still of the chosen scene while nothing is playing
    if (playing || rec !== null) return; const c = canvas.current; const sc = v.scenes[Math.min(sel, v.scenes.length - 1)]; if (!c || !sc) return;
    c.width = VIDEO_W; c.height = VIDEO_H; drawVideoFrame(c.getContext('2d')!, ctx.practice, sc, 0.5, (sel + 1) / v.scenes.length, sel >= v.scenes.length - 1);
  }, [v, sel, playing, rec, ctx.practice]);
  useEffect(() => {
    if (!playing) return; const c = canvas.current; if (!c) return; const g = c.getContext('2d')!; let raf = 0; const start = performance.now();
    const frame = (now: number) => { const sec = (now - start) / 1000; if (sec >= total) { setPlaying(false); return; } const at = sceneAt(v.scenes, sec); drawVideoFrame(g, ctx.practice, v.scenes[at.index]!, at.t, at.progress, at.index === v.scenes.length - 1); raf = requestAnimationFrame(frame); };
    raf = requestAnimationFrame(frame); return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const scene = (i: number, patch: Partial<(typeof v.scenes)[number]>) => set({ ...piece, video: { ...v, scenes: v.scenes.map((x, k) => (k === i ? { ...x, ...patch } : x)) } });
  const record = async () => { setErr(''); setPlaying(false); setRec(0); try { const r = await recordVideo(canvas.current!, ctx.practice, v.scenes, setRec); download(r.blob, fileName(piece.title, r.ext)); } catch (e) { setErr((e as Error).message); } finally { setRec(null); } };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div>
        <p className="muted mb-3">{v.scenes.length} slides · {total} seconds · upright, for Reels, TikTok and Shorts. The video shows the words on screen and has no sound: read the script aloud or add music in the app you post with.</p>
        {v.scenes.map((sc, i) => (
          <div key={i} className={`mb-3 rounded-xl border p-3 ${i === sel ? 'border-brand-600 bg-brand-50/40' : 'border-stone-200'}`} onFocus={() => setSel(i)} onClick={() => setSel(i)}>
            <div className="mb-2 flex items-center justify-between text-sm font-semibold text-slate-500"><span>Slide {i + 1}</span>
              <span className="flex items-center gap-2"><label className="flex items-center gap-1 font-normal">seconds <input type="number" min={1} max={10} className="input !min-h-[30px] !w-16 !py-0" value={sc.seconds} onChange={(e) => scene(i, { seconds: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} /></label>
                {v.scenes.length > 2 && <button className="text-rose-600 underline" onClick={(e) => { e.stopPropagation(); set({ ...piece, video: { ...v, scenes: v.scenes.filter((_, k) => k !== i) } }); setSel(0); }}>remove</button>}</span></div>
            <input className="input mb-2 font-semibold" aria-label={`Slide ${i + 1} words`} value={sc.text} onChange={(e) => scene(i, { text: e.target.value })} />
            <input className="input mb-2" aria-label={`Slide ${i + 1} smaller line`} placeholder="Smaller line (optional)" value={sc.sub} onChange={(e) => scene(i, { sub: e.target.value })} />
            <input className="input text-sm" aria-label={`Slide ${i + 1} script`} placeholder="What to say out loud (optional)" value={sc.voiceover} onChange={(e) => scene(i, { voiceover: e.target.value })} />
          </div>
        ))}
        {v.scenes.length < 8 && <button className="btn btn-ghost btn-sm mb-4" onClick={() => set({ ...piece, video: { ...v, scenes: [...v.scenes.slice(0, -1), { seconds: 3, text: 'New slide', sub: '', voiceover: '' }, v.scenes[v.scenes.length - 1]!] } })}>+ Add a slide</button>}
        <Field label="Caption to post with the video"><textarea className="input min-h-[90px]" value={v.caption} onChange={(e) => set({ ...piece, video: { ...v, caption: e.target.value } })} /></Field>
        <Field label="Hashtags"><input className="input" value={v.hashtags.join(' ')} onChange={(e) => set({ ...piece, video: { ...v, hashtags: e.target.value.split(/[\s,]+/).map((h) => h.replace(/^#/, '')).filter(Boolean) } })} /></Field>
      </div>
      <div>
        <canvas ref={canvas} className="w-full rounded-2xl border border-stone-200" aria-label="Video preview" />
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-ghost btn-sm" disabled={rec !== null} onClick={() => setPlaying((p) => !p)}>{playing ? '■ Stop' : '▶ Play'}</button>
          <button className="btn btn-primary btn-sm" disabled={rec !== null || !fmt} onClick={() => void record()}>{rec !== null ? `Recording… ${Math.round(rec * 100)}%` : `Download video${fmt ? ` (.${fmt.ext})` : ''}`}</button>
        </div>
        <p className="muted mt-2">{fmt ? `Recording plays the video once (${total} seconds), then saves the file to your computer.` : 'This browser cannot record video. Use Chrome, Edge or Safari.'}</p>
        {err && <ErrorNote error={err} />}
      </div>
    </div>
  );
}

/* ── print ───────────────────────────────────────────────────────────────── */
export function PrintPreview({ ctx, print, width = 420 }: { ctx: Ctx; print: NonNullable<PieceC['print']>; width?: number }) {
  const s = PRINT_SIZE[print.format]; const w = s.w * 96, h = s.h * 96; const scale = Math.min(width / w, 520 / h);
  return <div className="overflow-hidden rounded-xl border border-stone-300 bg-white shadow-card" style={{ width: w * scale, height: h * scale }}><iframe title="Print preview" srcDoc={printHtml(ctx.practice, print)} sandbox="" style={{ width: w, height: h, border: 0, transform: `scale(${scale})`, transformOrigin: 'top left' }} /></div>;
}
function PrintEditor({ piece, set, ctx }: { piece: PieceC; set: Set; ctx: Ctx }) {
  const p = piece.print!; const up = (patch: Partial<typeof p>) => set({ ...piece, print: { ...p, ...patch } }); const f = ctx.catalog.printFormats.find((x) => x.key === p.format);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <Field label="What it is" hint={f ? `${f.size} · ${f.use}` : ''}><select className="input" value={p.format} onChange={(e) => up({ format: e.target.value as PrintFormat })}>{ctx.catalog.printFormats.map((x) => <option key={x.key} value={x.key}>{x.label} ({x.size})</option>)}</select></Field>
        <Field label="Headline"><input className="input" value={p.headline} onChange={(e) => up({ headline: e.target.value })} /></Field>
        <Field label="Line under the headline"><textarea className="input min-h-[70px]" value={p.sub} onChange={(e) => up({ sub: e.target.value })} /></Field>
        <Field label="Points" hint="one per line"><textarea className="input min-h-[100px]" value={p.bullets.join('\n')} onChange={(e) => up({ bullets: e.target.value.split('\n') })} onBlur={() => up({ bullets: p.bullets.map((b) => b.trim()).filter(Boolean) })} /></Field>
        <Field label="Offer" hint="leave empty for none"><input className="input" value={p.offer} onChange={(e) => up({ offer: e.target.value })} /></Field>
        <Field label="How to book"><input className="input" value={p.cta} onChange={(e) => up({ cta: e.target.value })} /></Field>
        <Field label="Small print" hint="offer terms and expiry go here"><textarea className="input min-h-[60px] text-sm" value={p.finePrint} onChange={(e) => up({ finePrint: e.target.value })} /></Field>
      </div>
      <div>
        <div className="label">How it prints <span className="ml-2 font-normal text-slate-400">exact size: {f?.size}</span></div>
        <PrintPreview ctx={ctx} print={p} />
        <div className="mt-3 flex flex-wrap gap-2"><button className="btn btn-ghost btn-sm" onClick={() => printPiece(printHtml(ctx.practice, p))}>Print, or save as PDF for a print shop</button></div>
        <p className="muted mt-2">In the print window choose "Save as PDF" and turn margins off. The page is already the finished size.</p>
      </div>
    </div>
  );
}

/* ── where it goes ───────────────────────────────────────────────────────── */
function PublishPanel({ piece, ctx, onPiece }: { piece: PieceC; ctx: Ctx; onPiece: (p: PieceC) => void }) {
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [manual, setManual] = useState<Record<string, Extract<PublishResult, { mode: 'manual' }>>>({});
  const done = (ch: string) => piece.published.find((x) => x.channel === ch);
  const go = async (ch: string, markDone = false) => { setBusy(ch); setErr(''); try { const r = await api.publish(piece.id, ch, markDone); onPiece(r.piece); if (!markDone && r.result.mode === 'manual' && 'text' in r.result) setManual((m) => ({ ...m, [ch]: r.result as Extract<PublishResult, { mode: 'manual' }> })); else setManual((m) => { const { [ch]: _x, ...rest } = m; return rest; }); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); } };
  const row = (ch: string, label: string, children: ReactNode) => <li key={ch} className="rounded-xl border border-stone-200 p-3"><div className="flex flex-wrap items-center gap-3"><span className="min-w-[150px] font-semibold">{label}</span>{done(ch) ? <Pill tone="green">Done {shortDate(done(ch)!.at)}{done(ch)!.mode === 'direct' ? ' · posted for you' : ''}</Pill> : null}<span className="ml-auto flex flex-wrap gap-2">{children}</span></div>
    {manual[ch] && <div className="mt-3 rounded-lg bg-stone-50 p-3 text-sm"><p className="mb-2 text-slate-600">{manual[ch]!.note}</p><pre className="mb-2 max-h-40 overflow-auto whitespace-pre-wrap font-sans text-slate-800">{manual[ch]!.text}</pre>
      <div className="flex flex-wrap gap-2"><CopyButton text={manual[ch]!.text} label="1. Copy the text" className="btn btn-primary btn-sm" /><a className="btn btn-ghost btn-sm" href={manual[ch]!.compose} target="_blank" rel="noreferrer">2. Open {label}</a><button className="btn btn-ghost btn-sm" disabled={busy === ch} onClick={() => void go(ch, true)}>3. I have posted it</button></div></div>}</li>;
  let rows: ReactNode[];
  if (piece.kind === 'newsletter') rows = [row('email', 'Email to your patients', <>
    <a className="btn btn-ghost btn-sm" href={`/api/content/${piece.id}/email.html`} download={fileName(piece.title, 'html')}>Download the email</a>
    <button className="btn btn-ghost btn-sm" onClick={async () => { const html = await (await fetch(`/api/content/${piece.id}/email.html`)).text(); await navigator.clipboard.writeText(html); }}>Copy the HTML</button>
    <button className="btn btn-primary btn-sm" disabled={busy === 'email'} onClick={() => void go('email')}>Mark as sent</button></>)];
  else if (piece.kind === 'print') rows = [row('print', 'Print', <><button className="btn btn-ghost btn-sm" onClick={() => printPiece(printHtml(ctx.practice, piece.print!))}>Print or save PDF</button><button className="btn btn-primary btn-sm" disabled={busy === 'print'} onClick={() => void go('print')}>Mark as printed</button></>)];
  else {
    const chans = piece.kind === 'video' ? (['instagram', 'tiktok', 'facebook', 'youtube'] as ChannelKey[]) : (Object.keys(piece.social?.variants ?? {}) as ChannelKey[]);
    rows = chans.map((ch) => { const st = ctx.status.channels.find((c) => c.key === ch); const direct = !!st?.connected && piece.kind !== 'video';
      return row(ch, st?.label ?? ch, <button className={`btn btn-sm ${direct ? 'btn-primary' : 'btn-ghost'}`} disabled={busy === ch} onClick={() => void go(ch)}>{busy === ch ? 'Working…' : direct ? (done(ch) ? 'Post again' : 'Post now') : 'Copy and post'}</button>); });
  }
  return <div><h3 className="h-section mb-1">Publish</h3>
    <p className="muted mb-3">{piece.kind === 'newsletter' ? 'Download the email and send it from the email tool you already use (Mailchimp, Constant Contact, your patient system). The unsubscribe link is filled in by that tool.' : piece.kind === 'print' ? 'Print in the office or send the PDF to a print shop or a mailing service.' : piece.kind === 'video' ? 'Download the video above, then upload it with this caption.' : 'Connected channels post with one click. The others: copy, open, paste.'}</p>
    {err && <ErrorNote error={err} />}<ul className="space-y-2">{rows}</ul></div>;
}

/* ── the editor ──────────────────────────────────────────────────────────── */
export default function PieceEditor({ ctx, initial, note, onClose }: { ctx: Ctx; initial: PieceC; note?: string; onClose: () => void }) {
  const [piece, setPiece] = useState(initial); const [dirty, setDirty] = useState(false); const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [ack, setAck] = useState(false); const [saved, setSaved] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const set: Set = (p) => { setPiece(p); setDirty(true); };
  const blocks = piece.checks.filter((c) => c.level === 'block'), warns = piece.checks.filter((c) => c.level === 'warn');
  /** saves the words and, for a social post, the picture a channel will fetch */
  const save = async (): Promise<PieceC | null> => {
    setBusy('save'); setErr('');
    try {
      let mediaUrl: string | undefined;
      if (piece.kind === 'social' && canvas.current) mediaUrl = (await api.uploadMedia(canvas.current.toDataURL('image/png'))).url;
      const p = await api.savePiece(piece.id, { title: piece.title, pillar: piece.pillar, scheduledFor: piece.scheduledFor ?? null, ...(piece.social ? { social: piece.social } : {}), ...(piece.newsletter ? { newsletter: piece.newsletter } : {}), ...(piece.video ? { video: piece.video } : {}), ...(piece.print ? { print: piece.print } : {}), ...(mediaUrl ? { mediaUrl } : {}) });
      setPiece(p); setDirty(false); setSaved((n) => n + 1); return p;
    } catch (e) { setErr((e as Error).message); return null; } finally { setBusy(''); }
  };
  const approve = async () => {
    const p = dirty || piece.stage === 'draft' ? await save() : piece; if (!p) return;
    setBusy('approve');
    try { setPiece(await api.approve(p.id, ack)); setAck(false); }
    catch (e) { if (e instanceof ApiError && Array.isArray(e.body.checks)) setPiece({ ...p, checks: e.body.checks as PieceC['checks'] }); setErr((e as Error).message); }
    finally { setBusy(''); }
  };
  const close = () => { if (!dirty || window.confirm('Close without saving your changes?')) onClose(); };
  const remove = async () => { if (!window.confirm('Delete this piece? This cannot be undone.')) return; await api.deletePiece(piece.id); onClose(); };

  return (
    <Modal title={`${ctx.catalog.kinds[piece.kind]}: ${piece.title}`} onClose={close} wide>
      {note && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{note}</div>}
      <div className="mb-5 grid gap-3 sm:grid-cols-[1fr_200px_180px_auto] sm:items-end">
        <Field label="Name (only you see this)"><input className="input" value={piece.title} onChange={(e) => set({ ...piece, title: e.target.value })} /></Field>
        <Field label="Type of message"><select className="input" value={piece.pillar} onChange={(e) => set({ ...piece, pillar: e.target.value })}>{ctx.catalog.pillars.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></Field>
        <Field label="Planned for"><input type="date" className="input" value={piece.scheduledFor ?? ''} onChange={(e) => set({ ...piece, scheduledFor: e.target.value || undefined })} /></Field>
        <div className="mb-3 flex items-center gap-2"><StagePill stage={piece.stage} />{piece.by === 'ai' && <Pill tone="blue">✨ AI draft</Pill>}</div>
      </div>

      {piece.kind === 'social' && <SocialEditor piece={piece} set={set} ctx={ctx} canvas={canvas} />}
      {piece.kind === 'newsletter' && <NewsletterEditor piece={piece} set={set} saved={saved} />}
      {piece.kind === 'video' && <VideoEditor piece={piece} set={set} ctx={ctx} />}
      {piece.kind === 'print' && <PrintEditor piece={piece} set={set} ctx={ctx} />}

      <div className="mt-6 rounded-xl border border-stone-200 bg-stone-50 p-4">
        <h3 className="h-section mb-2">Before it goes out</h3>
        {piece.checks.length === 0 ? <p className="text-sm text-emerald-700">✓ No problems found. Still read it once yourself: you are the one who signs off.</p> : (
          <ul className="space-y-2 text-sm">{piece.checks.map((c, i) => <li key={i} className={`rounded-lg px-3 py-2 ${c.level === 'block' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900'}`}><strong>{c.level === 'block' ? 'Must fix: ' : 'Please check: '}</strong>{c.message}</li>)}</ul>)}
        {dirty && <p className="muted mt-2">The checks run again when you save.</p>}
        {warns.length > 0 && blocks.length === 0 && piece.stage === 'draft' && <label className="mt-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-teal-700" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I have read these notes and the piece is right as it is.</label>}
      </div>
      {err && <ErrorNote error={err} />}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn btn-ghost" disabled={!!busy || !dirty} onClick={() => void save()}>{busy === 'save' ? 'Saving…' : dirty ? 'Save' : 'Saved ✓'}</button>
        {piece.stage === 'draft' || piece.stage === 'idea' ? <button className="btn btn-primary" disabled={!!busy || blocks.length > 0 || (warns.length > 0 && !ack && !dirty)} onClick={() => void approve()}>{busy === 'approve' ? 'Approving…' : 'Approve it'}</button> : null}
        <button className="ml-auto text-sm text-rose-600 underline" onClick={() => void remove()}>Delete</button>
      </div>
      {(piece.stage === 'ready' || piece.stage === 'posted') && !dirty && <div className="mt-6 border-t border-stone-200 pt-5"><PublishPanel piece={piece} ctx={ctx} onPiece={setPiece} /></div>}
      {(piece.stage === 'ready' || piece.stage === 'posted') && dirty && <p className="muted mt-4">You changed an approved piece. Save it, then approve it again before publishing.</p>}
    </Modal>
  );
}
