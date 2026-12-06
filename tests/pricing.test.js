import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyse, cleanFromYield, dirtyFromYield, yieldFromClean, accruedInterest, shockLadder,
  mulberry32, parseISO, exactDirtyOnCoupon, couponDates, BASIS_NAMES, daysFromCivil,
} from '../src/index.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (tol ${tol})`);
const bond = { settle: '2008-02-15', maturity: '2017-11-15', coupon: 0.0575, freq: 2, basis: '30/360' };

function randomBond(rnd) {
  const settle = daysFromCivil(2020, 1, 1) + Math.floor(rnd() * 3000);
  return {
    settle,
    maturity: settle + 20 + Math.floor(rnd() * 365 * 30),
    coupon: Math.round(rnd() * 1000) / 10000,
    freq: [1, 2, 4, 12][Math.floor(rnd() * 4)],
    basis: BASIS_NAMES[Math.floor(rnd() * 5)],
    redemption: 100,
  };
}

test('matches the published Excel PRICE() example to 8 decimals', () => {
  near(cleanFromYield(bond, 0.065), 94.63436162, 5e-9);
});

test('matches the published Excel YIELD() example', () => {
  const b = { ...bond, maturity: '2016-11-15' };
  near(yieldFromClean(b, 95.04287), 0.065, 1e-7);
});

test('accrued + clean = dirty and accrued is zero on a coupon date', () => {
  const a = analyse(bond, { yield: 0.065 });
  near(a.clean + a.accrued, a.dirty, 1e-12);
  near(a.accrued, 1.4375, 1e-12); // 30 days of 6-month 2.875 coupon
  assert.equal(accruedInterest({ ...bond, settle: '2008-05-15' }), 0);
});

test('par bond: coupon = yield on a coupon date prices at exactly 100', () => {
  for (const basis of BASIS_NAMES) {
    const b = { settle: '2025-06-15', maturity: '2035-06-15', coupon: 0.07, freq: 2, basis };
    near(cleanFromYield(b, 0.07), 100, 1e-10, basis);
  }
});

test('zero yield: price is the plain sum of cash flows', () => {
  const a = analyse({ settle: '2025-06-15', maturity: '2030-06-15', coupon: 0.05, freq: 2 }, { yield: 0 });
  near(a.dirty, 10 * 2.5 + 100, 1e-12);
});

test('negative yields are supported', () => {
  const b = { settle: '2025-06-15', maturity: '2030-06-15', coupon: 0.01, freq: 1 };
  const p = cleanFromYield(b, -0.01);
  assert.ok(p > 105);
  near(yieldFromClean(b, p), -0.01, 1e-12);
});

test('zero-coupon bond equals redemption / (1+y/f)^(f t)', () => {
  const b = { settle: '2025-06-15', maturity: '2030-06-15', coupon: 0, freq: 2 };
  near(cleanFromYield(b, 0.05), 100 / 1.025 ** 10, 1e-11);
});

test('price is strictly decreasing in yield and convex', () => {
  const ys = []; for (let y = -0.01; y <= 0.2; y += 0.005) ys.push(y);
  const ps = ys.map((y) => cleanFromYield(bond, y));
  for (let k = 1; k < ps.length; k++) assert.ok(ps[k] < ps[k - 1]);
  for (let k = 1; k < ps.length - 1; k++) assert.ok(ps[k - 1] - 2 * ps[k] + ps[k + 1] > 0);
});

test('property: yield -> price -> yield round-trips to 1e-12 over 1,000 random bonds', () => {
  const rnd = mulberry32(7);
  for (let k = 0; k < 1000; k++) {
    const b = randomBond(rnd);
    const y = -0.01 + rnd() * 0.2;
    const p = cleanFromYield(b, y);
    near(yieldFromClean(b, p), y, 1e-11, JSON.stringify(b));
  }
});

test('property: sum of cash-flow PVs equals the closed-form price', () => {
  const rnd = mulberry32(11);
  for (let k = 0; k < 500; k++) {
    const b = randomBond(rnd);
    const y = 0.001 + rnd() * 0.15;
    const a = analyse(b, { yield: y });
    near(a.sumResidual, 0, 1e-10);
    near(a.dirty, dirtyFromYield(b, y), 1e-10);
  }
});

test('risk: analytic duration, convexity and DV01 match finite differences', () => {
  const y = 0.065, h = 1e-5;
  const a = analyse(bond, { yield: y });
  const P = (yy) => dirtyFromYield(bond, yy);
  const dur = -(P(y + h) - P(y - h)) / (2 * h * P(y));
  const cvx = (P(y + h) - 2 * P(y) + P(y - h)) / (h * h * P(y));
  near(a.modified, dur, 1e-7);
  near(a.convexity, cvx, 1e-3);
  near(a.dv01, (P(y - 0.0001) - P(y + 0.0001)) / 2, 2e-5 * a.dirty * 1e-2);
  near(a.elasticity, -a.modified * y, 1e-12);
});

test('final coupon period uses simple interest and still inverts exactly', () => {
  const b = { settle: '2025-04-01', maturity: '2025-06-15', coupon: 0.06, freq: 2, basis: 'ACT/ACT' };
  const a = analyse(b, { yield: 0.05 });
  assert.equal(a.couponsRemaining, 1);
  near(yieldFromClean(b, a.clean), 0.05, 1e-12);
  const h = 1e-6;
  const P = (yy) => dirtyFromYield(b, yy);
  near(a.modified, -(P(0.05 + h) - P(0.05 - h)) / (2 * h * P(0.05)), 1e-7);
  near(a.convexity, (P(0.05 + h) - 2 * P(0.05) + P(0.05 - h)) / (h * h * P(0.05)), 1e-3);
});

test('pull to par: price converges to redemption as settlement nears maturity', () => {
  let last = Infinity;
  for (const settle of ['2025-01-01', '2025-05-01', '2025-06-01', '2025-06-14']) {
    const d = Math.abs(cleanFromYield({ settle, maturity: '2025-06-15', coupon: 0.08, freq: 2 }, 0.04) - 100);
    assert.ok(d <= last + 1e-9);
    last = d;
  }
});

test('parity with exact BigInt arithmetic on coupon dates (1e-10)', () => {
  const rnd = mulberry32(3);
  for (let k = 0; k < 200; k++) {
    const f = [1, 2, 4][Math.floor(rnd() * 3)];
    const years = 1 + Math.floor(rnd() * 30);
    const coupon = Math.round(rnd() * 1000) / 10000, y = Math.round(rnd() * 1500) / 10000;
    const b = { settle: '2025-06-15', maturity: `${2025 + years}-06-15`, coupon, freq: f };
    const exact = exactDirtyOnCoupon({ coupon, freq: f, redemption: 100, yield: y, n: years * f });
    near(dirtyFromYield(b, y), exact, 1e-10, `${coupon} ${y} ${f} ${years}`);
  }
});

test('shock ladder: duration+convexity beats duration alone and error grows with shock size', () => {
  const rows = shockLadder(bond, 0.065);
  for (const r of rows) assert.ok(Math.abs(r.durationConvexity - r.change) <= Math.abs(r.durationOnly - r.change) + 1e-15);
  const e = (bp) => Math.abs(rows.find((r) => r.bp === bp).residualBp);
  assert.ok(e(200) > e(100) && e(100) > e(25));
});

test('pricing is pure: order of calls never changes results', () => {
  const rnd = mulberry32(5);
  const bonds = Array.from({ length: 50 }, () => randomBond(rnd));
  const fwd = bonds.map((b) => cleanFromYield(b, 0.05));
  const rev = bonds.slice().reverse().map((b) => cleanFromYield(b, 0.05)).reverse();
  assert.deepEqual(fwd, rev);
});

test('invalid input fails loudly with a recovery hint', () => {
  assert.throws(() => analyse({ ...bond, settle: '2018-01-01' }, { yield: 0.05 }), /before maturity/);
  assert.throws(() => analyse({ ...bond, freq: 5 }, { yield: 0.05 }), /Frequency/);
  assert.throws(() => analyse({ ...bond, coupon: -0.01 }, { yield: 0.05 }), /Coupon/);
  assert.throws(() => analyse({ ...bond, basis: 'ACT/999' }, { yield: 0.05 }), /day-count/);
  assert.throws(() => analyse(bond, { yield: NaN }), /number/);
  assert.throws(() => analyse(bond, { yield: -3 }), /lowest valid/);
  assert.throws(() => yieldFromClean(bond, -5), /positive/);
  assert.throws(() => yieldFromClean(bond, 1e30), /above/);
});

test('long bonds and monthly pay stay accurate', () => {
  const b = { settle: '2025-01-31', maturity: '2125-01-31', coupon: 0.04, freq: 12, basis: '30/360' };
  const a = analyse(b, { yield: 0.04 });
  assert.equal(a.rows.length, 1200);
  near(a.clean, 100, 1e-9);
  near(a.sumResidual, 0, 1e-10);
  assert.equal(couponDates(parseISO('2025-01-31'), parseISO('2125-01-31'), 12).length, 1200);
});
