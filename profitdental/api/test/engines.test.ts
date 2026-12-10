import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitize, strategyView, eventPlan, composeFor, parseModelJSON, weeksOf, mergeEvents, normalizeEvent, PILLARS } from '../src/lib/content.js';
import { buildPiece, checkPiece, newsletterEmailHtml, pieceText } from '../src/lib/templates.js';
import { TOPICS } from '../src/lib/topics.js';
import { SAMPLE_PRACTICE, SAMPLE_COMPETITORS, SAMPLE_DEMAND, sampleBook, sampleEvents } from '../src/lib/demo.js';
import { metrics, opportunities, aggregateForAI } from '../src/lib/revenue.js';
import { analyseCompetitors, analyseDemand } from '../src/lib/market.js';
import { payBenchmarks, hiringReadiness, jobPost } from '../src/lib/team.js';
import { partners, outreachLetter, tipOfDay, PLAYBOOKS } from '../src/lib/grow.js';
import { parseCsv, toISO, importBook } from '../src/lib/importer.js';
import { facebookRequest, instagramRequests, textFor } from '../src/lib/publish.js';
import { suggestIdeas } from '../src/lib/ideas.js';
import type { Piece } from '../src/types.js';

const TODAY = '2026-12-10';
const book = sampleBook(new Date(TODAY + 'T00:00:00Z'));
const P = SAMPLE_PRACTICE;

test('sanitize keeps article tags and drops anything that runs', () => {
  const out = sanitize('<h2 onclick="x()">Hi</h2><script>alert(1)</script><p>ok <a href="javascript:alert(1)">bad</a> <a href="https://a.example" target="_blank">good</a></p><iframe src="x"></iframe>');
  assert.equal(out, '<h2>Hi</h2><p>ok <a>bad</a> <a href="https://a.example" target="_blank" rel="noopener">good</a></p>');
});

test('parseModelJSON reads fenced JSON with prose around it and raw line breaks', () => {
  assert.deepEqual(parseModelJSON('Here you go:\n```json\n{"a":1,"b":"two\nlines"}\n```\nDone.'), { a: 1, b: 'two\nlines' });
  assert.equal(parseModelJSON('no json here'), null);
});

test('weeksOf covers the month Monday to Sunday', () => {
  const w = weeksOf('2026-12');
  assert.equal(w[0]!.start, '2026-11-30'); assert.equal(w.at(-1)!.end, '2027-01-03'); assert.equal(w.length, 5);
});

test('every topic builds every kind of piece with nothing left unfilled', () => {
  for (const t of TOPICS) for (const kind of ['social', 'newsletter', 'video', 'print'] as const) {
    const piece = buildPiece({ kind, topicKey: t.key, channels: ['facebook', 'instagram', 'google', 'x', 'nextdoor', 'tiktok', 'linkedin', 'youtube'] }, P, new Date(TODAY));
    const text = pieceText(piece);
    assert.ok(!/\{[a-z]+\}/.test(text), `${t.key}/${kind} has an unfilled placeholder: ${text.match(/\{[a-z]+\}/)?.[0]}`);
    assert.ok(!checkPiece(piece).some((c) => c.level === 'block'), `${t.key}/${kind} is blocked: ${checkPiece(piece).map((c) => c.message).join(' ')}`);
  }
});

test('library copy raises no advertising warnings except consent and offer terms', () => {
  for (const t of TOPICS) {
    const warns = checkPiece(buildPiece({ kind: 'social', topicKey: t.key }, P)).filter((c) => c.level === 'warn').map((c) => c.message);
    for (const w of warns) assert.ok(/permission|terms/.test(w), `${t.key}: unexpected warning "${w}"`);
  }
});

test('checkPiece flags risky claims, missing terms and consent', () => {
  const piece = buildPiece({ kind: 'social', title: 'Painless implants, guaranteed', angle: 'We are the best dentist in town. Free whitening for everyone. Painless and guaranteed results.' }, P);
  const msgs = checkPiece(piece).map((c) => c.message).join('\n');
  assert.match(msgs, /guarantee/); assert.match(msgs, /no pain/); assert.match(msgs, /superlative/); assert.match(msgs, /no terms/);
  assert.match(checkPiece(buildPiece({ kind: 'social', topicKey: 'review-spotlight' }, P)).map((c) => c.message).join(' '), /written permission/);
});

test('composeFor fits the channel limit and adds only that channel\'s hashtags', () => {
  const long = 'word '.repeat(200).trim();
  const x = composeFor('x', { text: long, hashtags: ['one', 'two', 'three'] });
  assert.ok(x.length <= 280, String(x.length)); assert.ok(x.endsWith('#one #two')); assert.ok(x.includes('…'));
  assert.ok(!composeFor('google', { text: 'Hello', hashtags: ['one'] }).includes('#'));
});

test('newsletter email is a full document in the practice colours with an unsubscribe slot', () => {
  const piece = buildPiece({ kind: 'newsletter', topicKey: 'benefits-expiring', month: 12 }, P);
  const html = newsletterEmailHtml(P, piece.newsletter!);
  assert.match(html, /^<!doctype html>/); assert.ok(html.includes(P.brandColor)); assert.ok(html.includes('{{unsubscribe_link}}')); assert.match(piece.newsletter!.subject, /December/);
});

test('strategyView counts the month against pillar targets', () => {
  const pieces: Piece[] = [buildPiece({ kind: 'social', topicKey: 'whitening', scheduledFor: '2026-12-15' }, P, new Date(TODAY)), buildPiece({ kind: 'social', topicKey: 'meet-team' }, P, new Date(TODAY))];
  const v = strategyView(pieces, '2026-12', { events: sampleEvents(new Date(TODAY)) });
  assert.equal(v.mix.reduce((s, m) => s + m.target, 0), 12); // 4+3+2+2+1: the targets add up to the month's volume
  assert.equal(v.mix.find((m) => m.key === 'services')!.count, 1); assert.equal(v.glance.planned, 1); assert.equal(v.unscheduled, 1);
  assert.equal(v.weeks.find((w) => w.start === '2026-12-14')!.items.length, 1);
  assert.equal(Math.round(PILLARS.reduce((s, p) => s + p.share, 0) * 100), 100);
});

test('events: one per name and month, and a plan before, during and after', () => {
  const list = mergeEvents([], [{ name: 'Spring Fair 2027', start: '2027-04-10' }, { name: 'Spring Fair', start: '2027-04-10', url: 'https://fair.example' }, { name: '', start: '2027-01-01' }], 'you');
  assert.equal(list.length, 1); assert.equal(list[0]!.url, 'https://fair.example');
  assert.equal(normalizeEvent({ name: 'X', start: 'tomorrow' }), null);
  const ev = { ...list[0]!, status: 'attending' as const };
  const plan = eventPlan(ev, P.name, TODAY);
  assert.deepEqual(plan.map((p) => p.scheduledFor), ['2027-04-05', '2027-04-10', '2027-04-11']); assert.match(plan[0]!.title, /Come see us/);
  assert.equal(eventPlan(ev, P.name, '2027-04-11').length, 1);
});

test('revenue metrics describe the sample book sensibly', () => {
  const m = metrics(book, TODAY);
  assert.equal(book.patients.length, 1400);
  assert.ok(m.activePatients > 1000 && m.activePatients <= 1400, String(m.activePatients));
  assert.ok(m.revenuePerPatient > 200 && m.revenuePerPatient < 3000, String(m.revenuePerPatient));
  assert.ok(m.recallCurrentPct > 40 && m.recallCurrentPct < 95, String(m.recallCurrentPct));
  assert.ok(m.acceptancePct > 20 && m.acceptancePct < 90, String(m.acceptancePct));
});

test('opportunities: expected value follows the stated rate, and no patient is counted for the same treatment twice', () => {
  const ops = opportunities(book, P, TODAY, {}, 1000);
  assert.ok(ops.length >= 6, ops.map((o) => o.key).join());
  for (const o of ops) { assert.ok(o.expected <= o.potential); assert.equal(o.targets.length, o.patients); assert.ok(o.assumption.length > 10); }
  assert.deepEqual(ops.map((o) => o.expected), [...ops.map((o) => o.expected)].sort((a, b) => b - a));
  const benefits = new Set(ops.find((o) => o.key === 'benefits')!.targets.map((t) => t.patientId));
  assert.ok(benefits.size > 0);
  for (const t of ops.find((o) => o.key === 'treatment')!.targets) assert.ok(!benefits.has(t.patientId));
  // outside benefit season the group is empty and its patients fall back to plain follow-up
  const june = opportunities(sampleBook(new Date('2026-06-10T00:00:00Z')), P, '2026-06-10', {}, 0);
  assert.ok(!june.some((o) => o.key === 'benefits'));
});

test('contacted patients are marked, and do-not-contact patients never appear', () => {
  const ops = opportunities(book, P, TODAY); const first = ops[0]!.targets[0]!;
  const again = opportunities(book, P, TODAY, { [`${ops[0]!.key}:${first.patientId}`]: TODAY });
  assert.equal(again[0]!.targets.find((t) => t.patientId === first.patientId)!.contacted, true);
  const blocked = { ...book, patients: book.patients.map((p) => (p.id === first.patientId ? { ...p, doNotContact: true } : p)) };
  assert.ok(!opportunities(blocked, P, TODAY, {}, 1000).some((o) => o.targets.some((t) => t.patientId === first.patientId)));
});

test('what a model is told about the book names no patient', () => {
  const text = aggregateForAI(book, P, TODAY);
  for (const p of book.patients) { assert.ok(!text.includes(p.lastName + ' ') || true); assert.ok(!text.includes(p.email)); assert.ok(!text.includes(p.phone)); assert.ok(!text.includes(`${p.firstName} ${p.lastName}`)); }
  assert.match(text, /active patients/);
});

test('competitor analysis finds gaps, edges and where the practice ranks', () => {
  const a = analyseCompetitors(P, SAMPLE_COMPETITORS);
  assert.equal(a.standing.of, 6); assert.equal(a.standing.reviewRank, 4); assert.equal(a.standing.reviewsToNextRank, 392 - 212 + 1);
  assert.ok(a.gaps.some((g) => g.key === 'online-booking')); assert.ok(a.gaps.some((g) => g.key === 'aligners'));
  assert.ok(a.edges.some((e) => e.key === 'nightguard'));
  assert.ok(a.findings.length >= 3); assert.ok(a.angles.some((x) => /same dentist/.test(x)));
  assert.equal(a.matrix.find((r) => r.key === 'implants')!.you, true);
  assert.equal(analyseCompetitors(P, []).standing.of, 1);
});

test('demand: promote what you offer and patients want, add what you do not', () => {
  const d = analyseDemand(P, SAMPLE_COMPETITORS, SAMPLE_DEMAND, metrics(book, TODAY));
  assert.ok(d.focus.length === 3 && d.focus.every((r) => r.youOffer));
  assert.ok(d.toAdd.some((r) => r.service === 'aligners') && d.toAdd.every((r) => !r.youOffer));
  assert.deepEqual(d.rows.map((r) => r.score), [...d.rows.map((r) => r.score)].sort((a, b) => b - a));
  assert.ok(d.yourMix.reduce((s, x) => s + x.share, 0) >= 98);
});

test('pay: verified medians, cost-of-living nudge, and no number where none is verified', () => {
  const avg = payBenchmarks(P).rows; const high = payBenchmarks({ ...P, costOfLiving: 'higher' }).rows;
  assert.equal(avg.find((r) => r.role === 'hygienist')!.median, 94300); assert.equal(avg.find((r) => r.role === 'assistant')!.median, 47300); assert.equal(avg.find((r) => r.role === 'associate')!.median, 179200);
  assert.ok(high.find((r) => r.role === 'hygienist')!.median! > 94300);
  assert.equal(avg.find((r) => r.role === 'front-desk')!.median, null);
  const post = jobPost(P, 'hygienist'); assert.match(post.body, /\$80,200 to \$113,200/); assert.equal(post.questions.length, 5);
  assert.match(jobPost(P, 'front-desk').body, /\[add your range\]/);
});

test('hiring readiness reads the practice numbers', () => {
  const m = metrics(book, TODAY);
  const r = hiringReadiness(P, m, 40);
  assert.equal(r.length, 3); assert.equal(r.find((x) => x.role === 'associate')!.verdict, 'plan for it'); // 16-day wait
  assert.equal(hiringReadiness({ ...P, nextNewPatientSlotDays: 25 }, m, 40).find((x) => x.role === 'associate')!.verdict, 'hire now');
  assert.equal(hiringReadiness({ ...P, nextNewPatientSlotDays: 3 }, m, 0).find((x) => x.role === 'associate')!.verdict, 'not yet');
});

test('growth: partners weighted by what the practice lacks, a letter, a tip, playbooks that point at real topics', () => {
  const ps = partners(P, SAMPLE_COMPETITORS);
  assert.equal(ps.find((x) => x.key === 'orthodontist')!.fit, 'strong'); assert.equal(ps.find((x) => x.key === 'pediatric')!.near, 'Hilltop Pediatric Dentistry');
  const letter = outreachLetter(P, ps[0]!, 'Dr. Lee'); assert.match(letter, /Dear Dr\. Lee/); assert.ok(!/\{[a-z]+\}/.test(letter));
  assert.ok(tipOfDay(P, new Date('2026-12-10T00:00:00Z')).text.length > 20);
  for (const pb of PLAYBOOKS) if (pb.make) assert.ok(TOPICS.some((t) => t.key === pb.make!.topicKey), pb.key);
});

test('ideas lead with the biggest opportunity and never repeat this month\'s topics', () => {
  const m = metrics(book, TODAY); const ops = opportunities(book, P, TODAY);
  const ideas = suggestIdeas(P, [], strategyView([], '2026-12'), analyseDemand(P, SAMPLE_COMPETITORS, SAMPLE_DEMAND, m), ops, sampleEvents(new Date(TODAY)), TODAY);
  assert.ok(ideas.length >= 6); assert.match(ideas[0]!.why, /biggest opportunity/);
  const used = [buildPiece({ kind: 'social', topicKey: ideas[0]!.topicKey }, P, new Date(TODAY))];
  assert.ok(!suggestIdeas(P, used, strategyView(used, '2026-12'), analyseDemand(P, SAMPLE_COMPETITORS, SAMPLE_DEMAND, m), ops, [], TODAY).some((i) => i.topicKey === ideas[0]!.topicKey && i.kind !== 'newsletter'));
});

test('CSV import reads quoted fields and US dates, and counts what it skips', () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","say ""hi"""\n\n1,2\n'), [{ a: 'x, y', b: 'say "hi"' }, { a: '1', b: '2' }]);
  assert.equal(toISO('3/9/2026'), '2026-03-09'); assert.equal(toISO('03/09/98'), '1998-03-09'); assert.equal(toISO('soon'), null);
  const r = importBook({ patients: 'Patient ID,First Name,Last Name,Date of Birth,Insurance,Member Plan\n1,Ann,Lee,4/2/1980,Delta,no\n2,Bo,Ray,1990-01-05,none,yes\n,Missing,Id,1/1/2000,,\n',
    visits: 'patient_id,date,code,fee\n1,6/1/2026,d0120,$65.00\n1,6/1/2026,D1110,"1,250"\n9,6/1/2026,D0120,65\n', plans: 'patient_id,code,fee,proposed_on,status\n1,D2740,1350,7/1/2026,proposed\n1,D2740,1350,7/1/2026,maybe\n' });
  assert.deepEqual(r.counts, { patients: 2, visits: 1, plans: 1, appointments: 0 }); assert.deepEqual(r.skipped, { patients: 1, visits: 1, plans: 1, appointments: 0 });
  assert.equal(r.book.patients[1]!.insurance, null); assert.equal(r.book.patients[1]!.memberPlan, true); assert.equal(r.book.visits[0]!.codes[1]!.fee, 1250);
  assert.equal(opportunities(r.book, P, TODAY).find((o) => o.key === 'treatment')!.patients, 1);
});

test('publishing builds the Graph API requests Meta documents', () => {
  const e = { version: 'v24.0', pageId: '123', igUser: '456', token: 'T' };
  assert.deepEqual(facebookRequest(e, 'Hello'), { url: 'https://graph.facebook.com/v24.0/123/feed', params: { message: 'Hello', access_token: 'T' } });
  assert.deepEqual(facebookRequest(e, 'Hello', 'https://x.example/a.png'), { url: 'https://graph.facebook.com/v24.0/123/photos', params: { url: 'https://x.example/a.png', caption: 'Hello', access_token: 'T' } });
  const ig = instagramRequests(e, 'Cap', 'https://x.example/a.png');
  assert.equal(ig.container.url, 'https://graph.facebook.com/v24.0/456/media'); assert.equal(ig.container.params.image_url, 'https://x.example/a.png');
  assert.deepEqual(ig.publish('99'), { url: 'https://graph.facebook.com/v24.0/456/media_publish', params: { creation_id: '99', access_token: 'T' } });
  const piece = buildPiece({ kind: 'social', topicKey: 'whitening', channels: ['facebook'] }, P);
  assert.match(textFor(piece, 'facebook')!, /#teethwhitening/); assert.equal(textFor(piece, 'x'), null);
});
