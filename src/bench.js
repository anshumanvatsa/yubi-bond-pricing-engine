import { createBatch, priceBatch } from './fast.js';
import { analyse, dirtyFromYield } from './bond.js';
import { mulberry32 } from './numerics.js';
import { formatISO } from './dates.js';
import { daysFromCivil } from './dates.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Number(process.hrtime.bigint()) / 1e6);

/** Seeded synthetic book of bonds. Same seed, same book, same results on any machine. */
export function generateBook(n, seed = 20250101) {
  const rnd = mulberry32(seed);
  const b = createBatch(n);
  const settle0 = daysFromCivil(2025, 1, 15);
  const freqs = [1, 2, 2, 2, 4, 12];
  for (let k = 0; k < n; k++) {
    const settle = settle0 + Math.floor(rnd() * 730);
    b.settle[k] = settle;
    b.maturity[k] = settle + 30 + Math.floor(rnd() * 365 * 30);
    b.coupon[k] = Math.round(rnd() * 1200) / 10000;
    b.redemption[k] = 100;
    b.freq[k] = freqs[Math.floor(rnd() * freqs.length)];
    b.basis[k] = Math.floor(rnd() * 5);
    b.yield[k] = 0.005 + rnd() * 0.14;
  }
  return b;
}

function fnv(clean, dirty) {
  let h = 0x811c9dc5;
  for (let k = 0; k < clean.length; k++) {
    for (const v of [clean[k], dirty[k]]) {
      const q = Math.round(v * 1e9) | 0;
      h ^= q & 0xff; h = Math.imul(h, 16777619);
      h ^= (q >>> 8) & 0xff; h = Math.imul(h, 16777619);
      h ^= (q >>> 16) & 0xff; h = Math.imul(h, 16777619);
      h ^= (q >>> 24) & 0xff; h = Math.imul(h, 16777619);
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const asBond = (b, k) => ({
  settle: b.settle[k], maturity: b.maturity[k], coupon: b.coupon[k], freq: b.freq[k],
  basis: b.basis[k], redemption: b.redemption[k],
});

/** Full benchmark: throughput, latency percentiles, determinism and parity vs the reference pricer. */
export function runBenchmark(n = 100000, { slice = Math.max(2000, Math.floor(n / 100)) } = {}) {
  const book = generateBook(n);
  const clean = new Float64Array(n), dirty = new Float64Array(n);
  priceBatch(book, clean, dirty); // warm-up for the JIT
  const t0 = now();
  priceBatch(book, clean, dirty);
  const total = now() - t0;
  const hashA = fnv(clean, dirty);

  // per-slice latency distribution
  const lat = [];
  const view = createBatch(slice);
  const c2 = new Float64Array(slice), d2 = new Float64Array(slice);
  for (let s = 0; s + slice <= n; s += slice) {
    for (const key of ['settle', 'maturity', 'coupon', 'redemption', 'freq', 'basis', 'yield']) {
      view[key].set(book[key].subarray(s, s + slice));
    }
    const a = now();
    priceBatch(view, c2, d2);
    lat.push(((now() - a) * 1000) / slice); // microseconds per bond
  }
  lat.sort((x, y) => x - y);
  const pct = (p) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];

  const clean2 = new Float64Array(n), dirty2 = new Float64Array(n);
  priceBatch(book, clean2, dirty2);
  const hashB = fnv(clean2, dirty2);

  // parity and speed-up against the cash-flow-list reference pricer
  const m = Math.min(n, 4000);
  let maxDiff = 0;
  const r0 = now();
  const refDirty = new Float64Array(m);
  for (let k = 0; k < m; k++) refDirty[k] = analyse(asBond(book, k), { yield: book.yield[k] }).dirty;
  const refMs = now() - r0;
  for (let k = 0; k < m; k++) maxDiff = Math.max(maxDiff, Math.abs(refDirty[k] - dirty[k]));
  const f0 = now();
  const small = createBatch(m);
  for (const key of Object.keys(small)) if (key !== 'n') small[key].set(book[key].subarray(0, m));
  const cs = new Float64Array(m), ds = new Float64Array(m);
  priceBatch(small, cs, ds);
  const fastMs = Math.max(now() - f0, 1e-6);

  return {
    n, slice, totalMs: total, perSecond: (n / total) * 1000,
    p50us: pct(0.5), p99us: pct(0.99), maxus: lat[lat.length - 1],
    hashA, hashB, deterministic: hashA === hashB,
    parityBonds: m, maxAbsDiff: maxDiff,
    referencePerSecond: (m / refMs) * 1000, speedup: refMs / fastMs,
    latencies: lat,
  };
}

export { formatISO, dirtyFromYield };
