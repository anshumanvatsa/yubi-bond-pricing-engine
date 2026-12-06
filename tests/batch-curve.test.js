import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBatch, priceBatch, generateBook, runBenchmark, analyse, makeCurve, priceFromCurve, zSpread,
  zeroRate, discountFactor, parseISO,
} from '../src/index.js';

test('batch fast path agrees with the cash-flow reference to 1e-9 on 20,000 bonds', () => {
  const n = 20000;
  const book = generateBook(n, 99);
  const clean = new Float64Array(n), dirty = new Float64Array(n);
  priceBatch(book, clean, dirty);
  let worst = 0;
  for (let k = 0; k < n; k++) {
    const a = analyse({
      settle: book.settle[k], maturity: book.maturity[k], coupon: book.coupon[k], freq: book.freq[k],
      basis: book.basis[k], redemption: book.redemption[k],
    }, { yield: book.yield[k] });
    worst = Math.max(worst, Math.abs(a.dirty - dirty[k]), Math.abs(a.clean - clean[k]));
  }
  assert.ok(worst < 1e-9, `worst diff ${worst}`);
});

test('batch is deterministic: identical bytes on repeated runs', () => {
  const r = runBenchmark(20000);
  assert.equal(r.hashA, r.hashB);
  assert.ok(r.deterministic);
  assert.ok(r.maxAbsDiff < 1e-9);
  assert.ok(r.perSecond > 50000);
});

test('batch handles a single bond and empty book', () => {
  const b = createBatch(0);
  priceBatch(b, new Float64Array(0), new Float64Array(0));
  const one = createBatch(1);
  one.settle[0] = parseISO('2025-06-15'); one.maturity[0] = parseISO('2030-06-15');
  one.coupon[0] = 0.05; one.redemption[0] = 100; one.freq[0] = 2; one.basis[0] = 0; one.yield[0] = 0.05;
  const c = new Float64Array(1), d = new Float64Array(1);
  priceBatch(one, c, d);
  assert.ok(Math.abs(c[0] - 100) < 1e-10);
});

const curve = makeCurve([{ t: 0.5, r: 0.04 }, { t: 2, r: 0.045 }, { t: 5, r: 0.05 }, { t: 10, r: 0.055 }]);
const bond = { settle: '2025-06-15', maturity: '2030-06-15', coupon: 0.05, freq: 2, basis: '30/360' };

test('curve interpolation is linear in rate and flat at the ends', () => {
  assert.equal(zeroRate(curve, 0.1), 0.04);
  assert.equal(zeroRate(curve, 20), 0.055);
  assert.ok(Math.abs(zeroRate(curve, 3.5) - 0.0475) < 1e-12);
  assert.ok(Math.abs(discountFactor(curve, 5) - Math.exp(-0.25)) < 1e-12);
});

test('flat curve: price equals sum of exp(-r t) cash flows', () => {
  const flat = makeCurve([{ t: 1, r: 0.03 }]);
  const p = priceFromCurve(bond, flat);
  const manual = p.rows.reduce((s, r) => s + r.total * Math.exp(-0.03 * r.t), 0);
  assert.ok(Math.abs(p.dirty - manual) < 1e-12);
});

test('z-spread round trip and monotonicity', () => {
  const base = priceFromCurve(bond, curve, 0.0123).clean;
  assert.ok(Math.abs(zSpread(bond, curve, base) - 0.0123) < 1e-12);
  assert.ok(priceFromCurve(bond, curve, 0.01).clean > priceFromCurve(bond, curve, 0.02).clean);
  assert.ok(Math.abs(zSpread(bond, curve, priceFromCurve(bond, curve, 0).clean)) < 1e-12);
});

test('bad curves are rejected', () => {
  assert.throws(() => makeCurve([]), RangeError);
  assert.throws(() => makeCurve([{ t: 0, r: 0.01 }]), RangeError);
  assert.throws(() => makeCurve([{ t: 1, r: 0.01 }, { t: 1, r: 0.02 }]), /Duplicate/);
});
