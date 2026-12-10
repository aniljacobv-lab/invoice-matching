// JSON text a Spanner JSON column always accepts. Ported from the P360 platform
// (functions/spanner-json.js), where it was written after production runs were refused.
//
// Spanner refuses a JSON number that does not come back from its own number printer as it went in
// ("Input number: X cannot round-trip through string representation"), and one refused number
// refuses the whole batch it is written in. Its printer is not the one JavaScript has: it is
// Grisu2, which writes the shortest form of a double for about 999 numbers in 1000 and a longer
// form for the rest. For that one in a thousand the two forms differ and the number is refused.
// No count of digits is safe: 29/350 written to 15 digits (0.0828571428571429) is such a number.
//
// So every number that is not whole is checked against that printer here before it is written:
// `spannerDigits` is a port of it, and a number whose two forms differ is written in Spanner's
// form. Both forms name the same double, so what is read back is what was written.

/* ── Grisu2, as Spanner's printer runs it (64-bit integers: BigInt) ─────────── */
const ALPHA = -60, POW_MIN = -300, POW_STEP = 8, POW_MAX = 324;
const HALF = 1n << 63n, HIDDEN = 1n << 52n, FRACTION = HIDDEN - 1n;
const bitsOf = (n: bigint) => n.toString(2).length;
/* 10^k for k = -300, -292 … 324 as f × 2^e with f of exactly 64 bits, rounded to nearest */
export const POWERS = (() => {
  const out: { f: bigint; e: number; k: number }[] = [];
  for (let k = POW_MIN; k <= POW_MAX; k += POW_STEP) {
    let num = k >= 0 ? 10n ** BigInt(k) : 1n, e = 0; const den = k >= 0 ? 1n : 10n ** BigInt(-k);
    const grow = bitsOf(den) + 66 - bitsOf(num); if (grow > 0) { num <<= BigInt(grow); e -= grow; }   // room for 64 bits and more of quotient
    const q = num / den; const cut = bitsOf(q) - 64;                                                 // cut ≥ 1 by the room made above
    let f = (q + (1n << BigInt(cut - 1))) >> BigInt(cut); e += cut;
    if (bitsOf(f) > 64) { f >>= 1n; e += 1; }
    out.push({ f, e, k });
  }
  return out;
})();
const view = new DataView(new ArrayBuffer(8));
const mul = (a: bigint, b: bigint) => (a * b + HALF) >> 64n;   // the upper 64 bits of the product, rounded (ties up)

/* the digits Spanner writes for a positive finite double, and the power of ten they are multiplied by:
   0.0828571428571429 → { digits: "8285714285714289", exp: -17 } (JavaScript writes one digit fewer) */
export function spannerDigits(x: number): { digits: string; exp: number } {
  view.setFloat64(0, x); const bits = view.getBigUint64(0);
  const E = Number(bits >> 52n), F = bits & FRACTION;
  const vf = E === 0 ? F : F + HIDDEN, ve = E === 0 ? -1074 : E - 1075;
  const closer = F === 0n && E > 1;                         // a power of two: the double below it is nearer than the one above
  let pf = 2n * vf + 1n, pe = ve - 1;                       // the upper edge of what rounds to x …
  let mf = closer ? 4n * vf - 1n : 2n * vf - 1n; const me = closer ? ve - 2 : ve - 1;   // … and the lower
  const up = E === 0 ? 64 - bitsOf(pf) : 10; pf <<= BigInt(up); pe -= up;
  mf <<= BigInt(me - pe);
  const vup = E === 0 ? 64 - bitsOf(vf) : 11; const wf0 = vf << BigInt(vup);
  /* the cached power of ten that brings the product's exponent into [-60, -32] */
  const f = ALPHA - pe - 1; const k = Math.trunc((f * 78913) / 262144) + (f > 0 ? 1 : 0);
  const c = POWERS[Math.trunc((-POW_MIN + k + (POW_STEP - 1)) / POW_STEP)]!;
  const w = mul(wf0, c.f), high = mul(pf, c.f) - 1n, low = mul(mf, c.f) + 1n;
  const shift = BigInt(-(pe + c.e + 64)); const one = 1n << shift, mask = one - 1n;
  const exp = -c.k; let delta = high - low, dist = high - w;
  let p1 = Number(high >> shift), p2 = high & mask;
  const digits: number[] = [];
  /* a digit too high is lowered while that brings the number nearer x and keeps it inside the edges */
  const settle = (rest: bigint, tenK: bigint) => { let r = rest; while (r < dist && delta - r >= tenK && (r + tenK < dist || dist - r > r + tenK - dist)) { digits[digits.length - 1]!--; r += tenK; } };
  let n = p1 >= 1e9 ? 10 : p1 >= 1e8 ? 9 : p1 >= 1e7 ? 8 : p1 >= 1e6 ? 7 : p1 >= 1e5 ? 6 : p1 >= 1e4 ? 5 : p1 >= 1000 ? 4 : p1 >= 100 ? 3 : p1 >= 10 ? 2 : 1;
  let pow10 = 10 ** (n - 1);
  while (n > 0) {                                           // the whole part of the upper edge, a digit at a time
    const d = Math.floor(p1 / pow10); p1 -= d * pow10; digits.push(d); n--;
    const rest = (BigInt(p1) << shift) + p2;
    if (rest <= delta) { settle(rest, BigInt(pow10) << shift); return { digits: digits.join(''), exp: exp + n }; }
    pow10 /= 10;
  }
  for (let m = 1; ; m++) {                                  // then its fraction
    p2 *= 10n; digits.push(Number(p2 >> shift)); p2 &= mask; delta *= 10n; dist *= 10n;
    if (p2 <= delta) { settle(p2, one); return { digits: digits.join(''), exp: exp - m }; }
  }
}

/* ── what is written ─────────────────────────────────────────────────────── */
/* up to three decimals, below a million million: the two printers never part. Most of what a practice holds — fees,
   ratings, counts — is this, and needs no 64-bit arithmetic */
const plain = (a: number) => a < 1e12 && Math.round(a * 1000) / 1000 === a;
/* the digits JavaScript writes for a positive double, and their power of ten */
const jsDigits = (a: number) => { const s = a.toExponential(); const at = s.indexOf('e'); const digits = s.slice(0, at).replace('.', ''); return { digits, exp: Number(s.slice(at + 1)) - (digits.length - 1) }; };
const trimmed = (g: { digits: string; exp: number }) => { let d = g.digits, e = g.exp; while (d.length > 1 && d.charCodeAt(d.length - 1) === 48) { d = d.slice(0, -1); e++; } return { digits: d, exp: e }; };
/* digits × 10^exp as a JSON number, laid out as JavaScript lays a number out */
const laidOut = ({ digits, exp }: { digits: string; exp: number }) => {
  const n = digits.length, point = n + exp;                 // where the decimal point falls, counted from the first digit
  if (point > 21 || point < -6) return `${digits[0]}${n > 1 ? '.' + digits.slice(1) : ''}e${point - 1 >= 0 ? '+' : ''}${point - 1}`;
  if (exp >= 0) return digits + '0'.repeat(exp);
  return point > 0 ? `${digits.slice(0, point)}.${digits.slice(point)}` : `0.${'0'.repeat(-point)}${digits}`;
};
/** Spanner's own text for a finite double when it is not the text JavaScript writes, else null */
export function spannerText(x: number): string | null {
  const a = Math.abs(x); if (a === 0 || plain(a)) return null;
  const g = trimmed(spannerDigits(a)), js = jsDigits(a);
  return g.digits === js.digits && g.exp === js.exp ? null : (x < 0 ? '-' : '') + laidOut(g);
}
export const printsAlike = (x: number) => spannerText(x) === null;

/* a number is whole to Spanner's JSON parser while it fits 64 bits; past that it is read as a double, like a fraction */
const WHOLE_MAX = 2 ** 64;
const SEEN_MAX = 200000; const seen = new Map<number, number | string>();
/** a number as a Spanner JSON column takes it. Whole numbers, and what is not a finite number, as they are. A number
    with a fraction to 15 significant digits, which drops a floating-point artefact such as 452.4211999999998 — as a
    number when JavaScript and Spanner write it alike, and as Spanner's text for it (a string) when they do not. */
export function spannerNumber(x: number): number | string {
  if (typeof x !== 'number' || !Number.isFinite(x)) return x;
  const a = Math.abs(x);
  if (Number.isInteger(x) ? a < WHOLE_MAX : plain(a)) return x;
  const known = seen.get(x); if (known !== undefined) return known;
  const r = Number(x.toPrecision(15)); const y = Number.isFinite(r) ? r : x;
  const out = Number.isInteger(y) && Math.abs(y) < WHOLE_MAX ? y : (spannerText(y) ?? y);
  if (seen.size >= SEEN_MAX) seen.clear(); seen.set(x, out);
  return out;
}
/* a number written in Spanner's text travels through JSON.stringify as a marked string and is unquoted after it */
const MARK = '\u0000spanner-number:';
const MARKED = /"\\u0000spanner-number:([-+.0-9e]+)"/g;
/** a value as JSON text for a Spanner JSON column (undefined: null) */
export function json(v: unknown): string | null {
  if (v === undefined) return null;
  let marked = false;
  const text = JSON.stringify(v, (_k, x) => { if (typeof x !== 'number') return x; const y = spannerNumber(x); if (typeof y !== 'string') return y; marked = true; return MARK + y; });
  return marked ? text.replace(MARKED, '$1') : text;
}
