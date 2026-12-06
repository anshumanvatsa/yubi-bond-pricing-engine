import { civilPacked, unpackY, unpackM, unpackD, daysInMonth, daysFromCivil, parseISO, formatISO } from './dates.js';
import { basisCode, periodMetrics, BASIS_NAMES } from './daycount.js';
import { Sum, brent } from './numerics.js';

/**
 * Bond term sheet normalisation and validation. All rates are decimals (0.065 = 6.5%).
 * Price quotes are per 100 of face. Dates are ISO strings or integer day numbers.
 */
export function normalize(input) {
  const o = input || {};
  const settle = parseISO(o.settle);
  const maturity = parseISO(o.maturity);
  const freq = Number(o.freq ?? 2);
  const coupon = Number(o.coupon ?? 0);
  const redemption = Number(o.redemption ?? 100);
  const face = Number(o.face ?? 100);
  if (![1, 2, 3, 4, 6, 12].includes(freq)) throw new RangeError('Frequency must be 1, 2, 3, 4, 6 or 12 coupons a year');
  if (!Number.isFinite(coupon) || coupon < 0 || coupon > 1) throw new RangeError('Coupon must be between 0% and 100%');
  if (!Number.isFinite(redemption) || redemption <= 0) throw new RangeError('Redemption must be positive');
  if (!Number.isFinite(face) || face <= 0) throw new RangeError('Face amount must be positive');
  if (settle >= maturity) throw new RangeError('Settlement must fall before maturity');
  const basis = basisCode(o.basis ?? '30/360');
  const eom = o.eom !== false;
  return Object.freeze({ settle, maturity, freq, coupon, redemption, face, basis, eom });
}

/**
 * Closed-form coupon structure: n coupons remain after settlement, prev <= settle < next.
 * Coupon dates are generated backward from maturity so month-end rules are exact.
 */
export function structure(settle, maturity, freq, eom = true) {
  const step = 12 / freq;
  const pm = civilPacked(maturity);
  const my = unpackY(pm), mm = unpackM(pm), md = unpackD(pm);
  const matIsEom = eom && md === daysInMonth(my, mm);
  const base = my * 12 + (mm - 1);
  const dateAt = (j) => {
    const t = base - j * step;
    const y = Math.floor(t / 12), m = t - y * 12 + 1;
    const dim = daysInMonth(y, m);
    return daysFromCivil(y, m, matIsEom ? dim : Math.min(md, dim));
  };
  const ps = civilPacked(settle);
  const months = (my - unpackY(ps)) * 12 + (mm - unpackM(ps));
  let j = Math.floor(months / step);
  while (dateAt(j) > settle) j++;
  while (j > 0 && dateAt(j - 1) <= settle) j--;
  return { n: j, prev: dateAt(j), next: dateAt(j - 1), dateAt };
}

/** Dates of the remaining coupon payments, ascending, last one is maturity. */
export function couponDates(settle, maturity, freq, eom = true) {
  const s = structure(settle, maturity, freq, eom);
  const out = new Array(s.n);
  for (let k = 0; k < s.n; k++) out[k] = s.dateAt(s.n - 1 - k);
  return out;
}

function context(b) {
  const s = structure(b.settle, b.maturity, b.freq, b.eom);
  const { A, E, DSC, W } = periodMetrics(b.basis, b.freq, s.prev, s.next, b.settle);
  const C = (100 * b.coupon) / b.freq;
  return { n: s.n, prev: s.prev, next: s.next, A, E, DSC, w: DSC / W, C, R: b.redemption, f: b.freq, accrued: (C * A) / E };
}

export function accruedInterest(input) {
  return context(normalize(input)).accrued;
}

function dirtyAt(x, y) {
  const { n, w, C, R, f } = x;
  const i = y / f;
  if (!(i > -1)) throw new RangeError('Yield is below the lowest valid level for this frequency');
  if (n === 1) return (R + C) / (1 + w * i);
  const lg = Math.log1p(i);
  const vn = Math.exp(-n * lg);
  const an = i === 0 ? n : -Math.expm1(-n * lg) / i;
  return Math.exp((1 - w) * lg) * (C * an + R * vn);
}

export function dirtyFromYield(input, y) {
  return dirtyAt(context(normalize(input)), y);
}

export function cleanFromYield(input, y) {
  const x = context(normalize(input));
  return dirtyAt(x, y) - x.accrued;
}

export function yieldFromClean(input, cleanPrice) {
  return solveYield(context(normalize(input)), cleanPrice).y;
}

function solveYield(x, clean) {
  if (!Number.isFinite(clean) || clean <= 0) throw new RangeError('Price must be a positive number');
  const target = clean + x.accrued;
  if (x.n === 1) {
    // single remaining payment: simple-interest convention in the final period
    return { y: (((x.R + x.C) / target - 1) / x.w) * x.f, iterations: 0 };
  }
  const g = (y) => dirtyAt(x, y) - target;
  const lo = -0.95 * x.f;
  let hi = 0.5;
  if (g(lo) < 0) throw new RangeError('Price is above what any valid yield can produce');
  while (g(hi) > 0) {
    hi *= 2;
    if (hi > 1e4) throw new RangeError('Price is too low for a finite yield');
  }
  const r = brent(g, lo, hi);
  return { y: r.root, iterations: r.iterations };
}

/** Discounted cash-flow table at yield y, plus risk statistics computed from those rows. */
export function analyse(input, opts) {
  const b = normalize(input);
  const x = context(b);
  const mode = opts && opts.price != null ? 'price' : 'yield';
  let y, iterations = 0;
  if (mode === 'price') ({ y, iterations } = solveYield(x, opts.price));
  else y = opts.yield;
  if (!Number.isFinite(y)) throw new RangeError('Yield must be a number');
  const i = y / x.f;
  if (!(i > -1)) throw new RangeError('Yield is below the lowest valid level for this frequency');

  const dates = couponDates(b.settle, b.maturity, b.freq, b.eom);
  const rows = [];
  const dirty = new Sum(), macN = new Sum(), cvxN = new Sum();
  const exact = dirtyAt(x, y);
  for (let k = 1; k <= x.n; k++) {
    const principal = k === x.n ? x.R : 0;
    const total = x.C + principal;
    const periods = x.w + k - 1; // coupon periods from settlement to this payment
    const t = periods / x.f;
    const df = x.n === 1 ? 1 / (1 + x.w * i) : Math.exp(-periods * Math.log1p(i));
    const pv = total * df;
    dirty.add(pv);
    macN.add(t * pv);
    cvxN.add(t * (t + 1 / x.f) * pv);
    rows.push({ k, date: dates[k - 1], dateISO: formatISO(dates[k - 1]), t, coupon: x.C, principal, total, df, pv });
  }
  const dirtyPrice = dirty.value;
  const clean = dirtyPrice - x.accrued;
  const macaulay = macN.value / dirtyPrice;
  const modified = x.n === 1 ? macaulay / (1 + x.w * i) : macaulay / (1 + i);
  const convexity = x.n === 1 ? (2 * macaulay * macaulay) / ((1 + x.w * i) ** 2) : cvxN.value / ((1 + i) ** 2 * dirtyPrice);
  const dv01 = (modified * dirtyPrice * 1e-4 * b.face) / 100;
  const notionalDirty = (dirtyPrice * b.face) / 100;
  return {
    bond: b,
    mode, iterations,
    yield: y,
    clean, dirty: dirtyPrice, accrued: x.accrued,
    accruedDays: x.A, periodDays: x.E, daysToNext: x.DSC,
    prevCoupon: x.prev, nextCoupon: x.next, couponsRemaining: x.n,
    currentYield: clean > 0 ? (100 * b.coupon) / clean : NaN,
    macaulay, modified, convexity, dv01,
    elasticity: -modified * y,
    settlementAmount: notionalDirty,
    sumResidual: dirtyPrice - exact,
    rows,
  };
}

/** Approximations vs full repricing for a set of parallel yield shocks (in basis points). */
export function shockLadder(input, y, shocksBp = [-200, -100, -50, -25, -10, 10, 25, 50, 100, 200]) {
  const b = normalize(input);
  const x = context(b);
  const base = analyse(b, { yield: y });
  return shocksBp.map((bp) => {
    const dy = bp / 1e4;
    const yy = y + dy;
    const valid = yy / x.f > -1;
    const full = valid ? dirtyAt(x, yy) : NaN;
    const dur = base.dirty * (1 - base.modified * dy);
    const durCvx = base.dirty * (1 - base.modified * dy + 0.5 * base.convexity * dy * dy);
    return {
      bp, yield: yy,
      price: full - x.accrued,
      change: (full - base.dirty) / base.dirty,
      durationOnly: (dur - base.dirty) / base.dirty,
      durationConvexity: (durCvx - base.dirty) / base.dirty,
      residualBp: ((durCvx - full) / base.dirty) * 1e4,
    };
  });
}

/** Price-yield curve samples for plotting. */
export function priceYieldCurve(input, yLo, yHi, steps = 120) {
  const x = context(normalize(input));
  const pts = [];
  for (let k = 0; k <= steps; k++) {
    const y = yLo + ((yHi - yLo) * k) / steps;
    if (y / x.f > -1) pts.push({ y, clean: dirtyAt(x, y) - x.accrued });
  }
  return pts;
}

export { BASIS_NAMES };
