// Publishing. Facebook Pages and Instagram are posted to directly through Meta's Graph API once
// the practice's page credentials are set. Every other channel is "copy and open": the text is
// fitted to the channel and the dentist pastes it in, because those networks either have no
// posting API for small businesses or require an app review this product cannot do for them.
//
// The request builders are pure so they can be tested without a network.
import type { ChannelKey, Piece } from '../types.js';
import { CHANNELS, channelByKey, composeFor } from './content.js';

export interface ChannelStatus { key: ChannelKey; label: string; mode: 'direct' | 'manual'; connected: boolean; note: string; compose: string }
const env = () => ({ version: process.env.META_GRAPH_VERSION || 'v24.0', pageId: process.env.META_PAGE_ID || '', token: process.env.META_PAGE_TOKEN || '', igUser: process.env.META_IG_USER_ID || '', publicBase: (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '') });

export function channelStatuses(): ChannelStatus[] {
  const e = env();
  return CHANNELS.map((c): ChannelStatus => {
    if (c.key === 'facebook') return { key: c.key, label: c.label, mode: 'direct', compose: c.compose, connected: !!(e.pageId && e.token), note: e.pageId && e.token ? 'Posts go straight to your Facebook Page.' : 'Add META_PAGE_ID and META_PAGE_TOKEN to post directly. Until then: copy and paste.' };
    if (c.key === 'instagram') { const ok = !!(e.igUser && e.token && e.publicBase); return { key: c.key, label: c.label, mode: 'direct', compose: c.compose, connected: ok, note: ok ? 'Image posts go straight to your Instagram business account.' : 'Add META_IG_USER_ID, META_PAGE_TOKEN and PUBLIC_BASE_URL to post directly. Until then: copy and paste.' }; }
    return { key: c.key, label: c.label, mode: 'manual', compose: c.compose, connected: false, note: 'Copy the text, then paste it into ' + c.label + '.' };
  });
}

export interface GraphRequest { url: string; params: Record<string, string> }
/** a Page post: a photo with a caption when there is an image, plain text otherwise */
export function facebookRequest(e: { version: string; pageId: string; token: string }, text: string, imageUrl?: string): GraphRequest {
  const base = `https://graph.facebook.com/${e.version}/${e.pageId}`;
  return imageUrl ? { url: `${base}/photos`, params: { url: imageUrl, caption: text, access_token: e.token } } : { url: `${base}/feed`, params: { message: text, access_token: e.token } };
}
/** Instagram publishes in two steps: create a media container from a public image URL, then publish it */
export function instagramRequests(e: { version: string; igUser: string; token: string }, caption: string, imageUrl: string): { container: GraphRequest; publish: (creationId: string) => GraphRequest } {
  const base = `https://graph.facebook.com/${e.version}/${e.igUser}`;
  return { container: { url: `${base}/media`, params: { image_url: imageUrl, caption, access_token: e.token } }, publish: (creationId) => ({ url: `${base}/media_publish`, params: { creation_id: creationId, access_token: e.token } }) };
}
async function graph(req: GraphRequest): Promise<{ id?: string; post_id?: string }> {
  const res = await fetch(req.url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(req.params) });
  const body = (await res.json().catch(() => ({}))) as { id?: string; post_id?: string; error?: { message?: string } };
  if (!res.ok || body.error) throw new Error(body.error?.message || `Meta returned HTTP ${res.status}`);
  return body;
}

export type PublishResult = { mode: 'direct'; ref: string } | { mode: 'manual'; text: string; compose: string; note: string };
/** the text a channel gets for this piece: its own variant, or the video caption */
export function textFor(piece: Piece, channel: ChannelKey): string | null {
  const v = piece.social?.variants[channel];
  if (v) return composeFor(channel, v);
  if (piece.video) return composeFor(channel, { text: piece.video.caption, hashtags: piece.video.hashtags });
  return null;
}
export async function publish(piece: Piece, channel: ChannelKey): Promise<PublishResult> {
  const info = channelByKey(channel); if (!info) throw new Error('Unknown channel: ' + channel);
  const text = textFor(piece, channel); if (!text) throw new Error(`This piece has no ${info.label} version. Add one in the editor first.`);
  const e = env(); const status = channelStatuses().find((s) => s.key === channel)!;
  const image = piece.mediaUrl && e.publicBase ? e.publicBase + piece.mediaUrl : undefined;
  const manual = (note: string): PublishResult => ({ mode: 'manual', text, compose: info.compose, note });
  if (piece.kind === 'video') return manual(`Download the video, then upload it to ${info.label} and paste this caption.`);
  if (!status.connected) return manual(status.note);
  if (channel === 'facebook') { const r = await graph(facebookRequest(e, text, image)); return { mode: 'direct', ref: r.post_id || r.id || '' }; }
  if (channel === 'instagram') {
    if (!image) return manual('Instagram needs an image. Save the graphic for this post first, then publish.');
    const reqs = instagramRequests(e, text, image); const c = await graph(reqs.container);
    if (!c.id) throw new Error('Instagram did not return a media id.');
    const r = await graph(reqs.publish(c.id)); return { mode: 'direct', ref: r.id || '' };
  }
  return manual(status.note);
}
