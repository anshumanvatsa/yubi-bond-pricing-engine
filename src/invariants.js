import { analyse, cleanFromYield, dirtyFromYield, yieldFromClean } from './bond.js';
import { exactDirtyOnCoupon } from './reference.js';
import { mulberry32 } from './numerics.js';
import { createBatch, priceBatch } from './fast.js';
import { generateBook } from './bench.js';
import { BASIS_NAMES } from './daycount.js';
import { daysFromCivil } from './dates.js';

/** Self-checks that run in the browser and the test suite alike. Each returns a measured error. */
export function runInvariants() {
  const out = [];
  const add = (id, title, detail, measure, tol, fmt = (x) => x.toExponential(1)) =>
    out.push({ id, title, detail, measure, tol, pass: measure <= tol, shown: tol === 0 ? fmt(measure) : `${fmt(measure)} ≤ ${fmt(tol)}` });

  // 1. published reference value
  add('excel', 'Matches the published spreadsheet PRICE example',
    'Settle 2008-02-15, mature 2017-11-15, 5.75% semi-annual, yield 6.5%, 30/360: 94.63436162',
    Math.abs(cleanFromYield({ settle: '2008-02-15', maturity: '2017-11-15', coupon: 0.0575, freq: 2, basis: '30/360' }, 0.065) - 94.63436162), 5e-9);

  // 2. par
  let par = 0;
  for (const basis of ['30/360', '30E/360', 'ACT/ACT']) {
    par = Math.max(par, Math.abs(cleanFromYield({ settle: '2025-06-15', maturity: '2035-06-15', coupon: 0.07, freq: 2, basis }, 0.07) - 100));
  }
  add('par', 'Par bond prices at exactly 100', 'Coupon equals yield, settlement on a coupon date, three day-counts', par, 1e-10);

  // 3. round trip
  const rnd = mulberry32(42);
  let rt = 0;
  for (let k = 0; k < 400; k++) {
    const settle = daysFromCivil(2022, 1, 1) + Math.floor(rnd() * 2000);
    const b = { settle, maturity: settle + 30 + Math.floor(rnd() * 10000), coupon: Math.round(rnd() * 1000) / 10000, freq: [1, 2, 4, 12][k % 4], basis: BASIS_NAMES[k % 5] };
    const y = -0.005 + rnd() * 0.18;
    rt = Math.max(rt, Math.abs(yieldFromClean(b, cleanFromYield(b, y)) - y));
  }
  add('roundtrip', 'Yield → price → yield round-trips', '400 seeded random bonds, all day-counts, yields from −0.5% to 17.5%', rt, 1e-11);

  // 4. monotone
  const m = { settle: '2025-03-12', maturity: '2035-02-15', coupon: 0.071, freq: 2 };
  let viol = 0, prev = Infinity;
  for (let y = -0.02; y <= 0.3; y += 0.001) { const p = cleanFromYield(m, y); if (!(p < prev)) viol++; prev = p; }
  add('monotone', 'Price strictly decreases as yield rises', '321 yield points from −2% to 30%', viol, 0, (x) => `${x} violations`);

  // 5. cash flows sum
  let resid = 0;
  for (let k = 0; k < 200; k++) {
    const settle = daysFromCivil(2023, 1, 1) + Math.floor(rnd() * 1500);
    const b = { settle, maturity: settle + 60 + Math.floor(rnd() * 9000), coupon: rnd() * 0.1, freq: [1, 2, 4, 12][k % 4], basis: BASIS_NAMES[k % 5] };
    const a = analyse(b, { yield: 0.01 + rnd() * 0.12 });
    resid = Math.max(resid, Math.abs(a.dirty - dirtyFromYield(b, a.yield)));
  }
  add('sum', 'Σ discounted cash flows = closed-form price', '200 bonds: audit table total vs O(1) formula', resid, 1e-10);

  // 6. exact arithmetic
  let ex = 0;
  for (let k = 0; k < 60; k++) {
    const f = [1, 2, 4][k % 3], yrs = 1 + (k % 25);
    const coupon = Math.round(rnd() * 1000) / 10000, y = Math.round(rnd() * 1400) / 10000;
    const b = { settle: '2025-06-15', maturity: `${2025 + yrs}-06-15`, coupon, freq: f };
    ex = Math.max(ex, Math.abs(dirtyFromYield(b, y) - exactDirtyOnCoupon({ coupon, freq: f, redemption: 100, yield: y, n: yrs * f })));
  }
  add('exact', 'Agrees with 50-digit BigInt arithmetic', '60 bonds priced on a coupon date vs exact fixed-point reference', ex, 1e-10);

  // 7. risk vs bump
  const rb = { settle: '2025-03-12', maturity: '2035-02-15', coupon: 0.071, freq: 2 };
  const y = 0.0725, h = 1e-5;
  const a = analyse(rb, { yield: y });
  const P = (yy) => dirtyFromYield(rb, yy);
  const d = Math.abs(a.modified + (P(y + h) - P(y - h)) / (2 * h * P(y)));
  add('duration', 'Analytic duration matches a bumped reprice', 'Modified duration vs central difference at ±0.1 bp', d, 1e-7);

  // 8. batch parity
  const n = 3000, book = generateBook(n, 5), cl = new Float64Array(n), di = new Float64Array(n);
  priceBatch(book, cl, di);
  let bp = 0;
  for (let k = 0; k < n; k++) {
    const r = analyse({ settle: book.settle[k], maturity: book.maturity[k], coupon: book.coupon[k], freq: book.freq[k], basis: book.basis[k] }, { yield: book.yield[k] });
    bp = Math.max(bp, Math.abs(r.dirty - di[k]));
  }
  add('batch', 'O(1) batch pricer equals the cash-flow pricer', '3,000 random bonds, all day-counts', bp, 1e-9);
  void createBatch;
  return out;
}
