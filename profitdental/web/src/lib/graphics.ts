// Everything drawn or laid out in the browser: the square graphic for a social post, the short
// video (slides drawn on a canvas and recorded to a file), and the print layouts.
// No image model is involved, so nothing is ever misspelled and nothing leaves the computer.
import type { Practice, Piece, PrintFormat } from './api';

type Ctx = CanvasRenderingContext2D;
const SERIF = 'Georgia, "Times New Roman", serif', SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

function wrap(ctx: Ctx, text: string, maxWidth: number, maxLines: number): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean); const lines: string[] = []; let line = '';
  for (const w of words) { const next = line ? line + ' ' + w : w; if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = w; } else line = next; }
  if (line) lines.push(line);
  if (lines.length > maxLines) { const kept = lines.slice(0, maxLines); kept[maxLines - 1] = kept[maxLines - 1]!.replace(/\s+\S*$/, '') + '…'; return kept; }
  return lines;
}
/** the largest size at which the text fits the box */
function fit(ctx: Ctx, text: string, font: (px: number) => string, maxWidth: number, maxLines: number, start: number, min: number) {
  for (let px = start; px >= min; px -= 4) { ctx.font = font(px); const lines = wrap(ctx, text, maxWidth, 99); if (lines.length <= maxLines) return { px, lines }; }
  ctx.font = font(min); return { px: min, lines: wrap(ctx, text, maxWidth, maxLines) };
}
function backdrop(ctx: Ctx, w: number, h: number, brand: string, accent: string) {
  ctx.fillStyle = brand; ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.1; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(w * 0.92, h * 0.1, w * 0.32, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(w * 0.06, h * 0.96, w * 0.24, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = accent; ctx.fillRect(w * 0.08, h * 0.1, w * 0.12, Math.max(6, h * 0.008));
}

/** the square graphic that goes with a social post */
export function drawSocialCard(canvas: HTMLCanvasElement, p: Practice, headline: string, sub: string) {
  const w = (canvas.width = 1080), h = (canvas.height = 1080); const ctx = canvas.getContext('2d')!;
  backdrop(ctx, w, h, p.brandColor, p.accentColor);
  ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'top';
  const head = fit(ctx, headline, (px) => `700 ${px}px ${SERIF}`, w * 0.84, 4, 112, 56);
  let y = h * 0.2; for (const l of head.lines) { ctx.fillText(l, w * 0.08, y); y += head.px * 1.14; }
  ctx.globalAlpha = 0.9; ctx.font = `400 40px ${SANS}`; y += 24;
  for (const l of wrap(ctx, sub, w * 0.84, 3)) { ctx.fillText(l, w * 0.08, y); y += 54; }
  ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(0, h - 150, w, 150);
  ctx.fillStyle = '#ffffff'; ctx.font = `700 44px ${SANS}`; ctx.fillText(p.name, w * 0.08, h - 118);
  ctx.globalAlpha = 0.9; ctx.font = `400 32px ${SANS}`; ctx.fillText(`${p.phone}  ·  ${(p.bookingUrl || p.website).replace(/^https?:\/\//, '')}`, w * 0.08, h - 62); ctx.globalAlpha = 1;
}

/* ── video ───────────────────────────────────────────────────────────────── */
type Scene = NonNullable<Piece['video']>['scenes'][number];
export const VIDEO_W = 720, VIDEO_H = 1280;
const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
/** one frame of a scene; t runs 0 to 1 across the scene, progress 0 to 1 across the whole video */
export function drawVideoFrame(ctx: Ctx, p: Practice, scene: Scene, t: number, progress: number, last: boolean) {
  const w = VIDEO_W, h = VIDEO_H; backdrop(ctx, w, h, p.brandColor, p.accentColor);
  const seconds = Math.max(1, scene.seconds); const inT = ease((t * seconds) / 0.5), outT = last ? 1 : ease(((1 - t) * seconds) / 0.3);
  const a = Math.min(inT, outT); const dy = (1 - inT) * 60;
  ctx.textBaseline = 'top'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.globalAlpha = a;
  const head = fit(ctx, scene.text, (px) => `700 ${px}px ${SERIF}`, w * 0.8, 5, last ? 88 : 80, 44);
  let y = h * 0.4 - (head.lines.length * head.px * 1.16) / 2 + dy;
  for (const l of head.lines) { ctx.fillText(l, w / 2, y); y += head.px * 1.16; }
  ctx.globalAlpha = a * 0.9; ctx.font = `500 34px ${SANS}`; y += 30;
  for (const l of wrap(ctx, scene.sub, w * 0.8, 2)) { ctx.fillText(l, w / 2, y); y += 46; }
  ctx.globalAlpha = 1; ctx.font = `600 30px ${SANS}`; ctx.fillText(p.name, w / 2, h - 130);
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(w * 0.1, h - 70, w * 0.8, 8);
  ctx.fillStyle = p.accentColor; ctx.fillRect(w * 0.1, h - 70, w * 0.8 * Math.min(1, progress), 8);
  ctx.textAlign = 'left';
}
/** which scene is on screen at a moment, and how far through it and the whole video we are */
export function sceneAt(scenes: Scene[], seconds: number) {
  const total = scenes.reduce((s, x) => s + Math.max(1, x.seconds), 0); let acc = 0;
  for (let i = 0; i < scenes.length; i++) { const len = Math.max(1, scenes[i]!.seconds); if (seconds < acc + len || i === scenes.length - 1) return { index: i, t: Math.min(1, (seconds - acc) / len), progress: Math.min(1, seconds / total), total }; acc += len; }
  return { index: 0, t: 0, progress: 0, total };
}
/** the format this browser can record: MP4 where it can, WebM otherwise */
export function recordingFormat(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const [mime, ext] of [['video/mp4;codecs=avc1.42E01E', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm', 'webm']] as const) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}
/** plays the scenes on the canvas in real time while recording them, and resolves with the file */
export function recordVideo(canvas: HTMLCanvasElement, p: Practice, scenes: Scene[], onProgress: (f: number) => void): Promise<{ blob: Blob; ext: string }> {
  return new Promise((resolve, reject) => {
    const fmt = recordingFormat(); if (!fmt) return reject(new Error('This browser cannot record video. Try Chrome, Edge or Safari.'));
    canvas.width = VIDEO_W; canvas.height = VIDEO_H; const ctx = canvas.getContext('2d')!;
    const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: fmt.mime, videoBitsPerSecond: 4_000_000 }); const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onerror = () => reject(new Error('Recording stopped unexpectedly.'));
    rec.onstop = () => resolve({ blob: new Blob(chunks, { type: fmt.mime.split(';')[0] }), ext: fmt.ext });
    const total = scenes.reduce((s, x) => s + Math.max(1, x.seconds), 0); const start = performance.now();
    const frame = (now: number) => {
      const sec = (now - start) / 1000; const at = sceneAt(scenes, Math.min(sec, total - 0.001));
      drawVideoFrame(ctx, p, scenes[at.index]!, at.t, at.progress, at.index === scenes.length - 1); onProgress(at.progress);
      if (sec < total + 0.25) requestAnimationFrame(frame); else rec.stop();
    };
    drawVideoFrame(ctx, p, scenes[0]!, 0, 0, scenes.length === 1); rec.start(); requestAnimationFrame(frame);
  });
}
export function download(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
export const fileName = (title: string, ext: string) => (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'profitdental') + '.' + ext;

/* ── print ───────────────────────────────────────────────────────────────── */
export const PRINT_SIZE: Record<PrintFormat, { w: number; h: number }> = { postcard: { w: 9, h: 6 }, flyer: { w: 8.5, h: 11 }, doorhanger: { w: 4.25, h: 11 }, referral: { w: 3.5, h: 2 } };
const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** a print piece as a page of exactly its trim size, ready for the browser's print dialog or a print shop PDF */
export function printHtml(p: Practice, b: NonNullable<Piece['print']>): string {
  const s = PRINT_SIZE[b.format]; const small = b.format === 'referral', tall = b.format === 'doorhanger';
  const u = small ? 0.42 : tall ? 0.8 : 1;   // type scale by format
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(b.headline)}</title><style>
@page { size: ${s.w}in ${s.h}in; margin: 0 }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact }
html, body { margin: 0; width: ${s.w}in; height: ${s.h}in }
body { font-family: Arial, Helvetica, sans-serif; color: #1f2937; display: flex; flex-direction: ${tall || b.format === 'flyer' ? 'column' : 'row'}; overflow: hidden }
.brand { background: ${p.brandColor}; color: #fff; padding: ${0.45 * u}in; display: flex; flex-direction: column; justify-content: center; ${tall || b.format === 'flyer' ? `min-height: ${tall ? 38 : 34}%` : 'width: 46%'} }
${tall ? `.hole { width: 1.3in; height: 1.3in; border-radius: 50%; background: #fff; margin: 0 auto ${0.3 * u}in }` : ''}
.bar { width: ${0.9 * u}in; height: ${0.07 * u}in; background: ${p.accentColor}; margin-bottom: ${0.22 * u}in }
h1 { font: 700 ${34 * u}pt/1.1 Georgia, serif; margin: 0 0 ${0.14 * u}in }
.sub { font-size: ${13 * u}pt; line-height: 1.4; opacity: .92 }
.body { flex: 1; padding: ${0.45 * u}in; display: flex; flex-direction: column; justify-content: center; gap: ${0.16 * u}in }
ul { margin: 0; padding-left: ${0.22 * u}in; font-size: ${12.500 * u}pt; line-height: 1.45 } li { margin-bottom: ${0.07 * u}in }
.offer { border: ${Math.max(1, 2 * u)}pt dashed ${p.accentColor}; border-radius: ${0.12 * u}in; padding: ${0.16 * u}in; font: 700 ${15 * u}pt/1.3 Arial, sans-serif; color: ${p.brandColor}; text-align: center }
.name { font: 700 ${16 * u}pt Georgia, serif; color: ${p.brandColor} } .cta { font: 700 ${13 * u}pt Arial, sans-serif } .fine { font-size: ${7.500 * Math.max(u, 0.7)}pt; color: #6b7280; line-height: 1.35 }
</style></head><body>
<div class="brand">${tall ? '<div class="hole"></div>' : ''}<div class="bar"></div><h1>${esc(b.headline)}</h1><div class="sub">${esc(b.sub)}</div></div>
<div class="body">${b.bullets.length ? `<ul>${b.bullets.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${b.offer ? `<div class="offer">${esc(b.offer)}</div>` : ''}
<div><div class="name">${esc(p.name)}</div><div class="cta">${esc(b.cta)}</div></div>${b.finePrint ? `<div class="fine">${esc(b.finePrint)}</div>` : ''}</div>
</body></html>`;
}
/** opens the browser's print dialog on the piece alone */
export function printPiece(html: string) {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(f);
  f.srcdoc = html; f.onload = () => { f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => f.remove(), 60_000); };
}
