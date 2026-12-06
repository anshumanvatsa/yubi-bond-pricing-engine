import { normalize, couponDates, accruedInterest } from './bond.js';
import { Sum, brent } from './numerics.js';

/**
 * Zero curve: sorted [{ t (years), r (continuously compounded) }]. Linear in rate, flat beyond the ends.
 */
export function makeCurve(points) {
  const pts = points.map((p) => ({ t: Number(p.t), r: Number(p.r) }));
  if (pts.length === 0 || pts.some((p) => !(p.t > 0) || !Number.isFinite(p.r))) {
    throw new RangeError('Curve needs points with tenor > 0 and a numeric rate');
  }
  pts.sort((a, b) => a.t - b.t);
  for (let k = 1; k < pts.length; k++) if (pts[k].t === pts[k - 1].t) throw new RangeError('Duplicate tenor in curve');
  return Object.freeze(pts);
}

export function zeroRate(curve, t) {
  if (t <= curve[0].t) return curve[0].r;
  const last = curve[curve.length - 1];
  if (t >= last.t) return last.r;
  let k = 1;
  while (curve[k].t < t) k++;
  const a = curve[k - 1], b = curve[k];
  return a.r + ((b.r - a.r) * (t - a.t)) / (b.t - a.t);
}

export function discountFactor(curve, t, spread = 0) {
  return Math.exp(-(zeroRate(curve, t) + spread) * t);
}

/** Price from a discount curve plus a constant continuously-compounded z-spread. */
export function priceFromCurve(input, curve, spread = 0) {
  const b = normalize(input);
  const dates = couponDates(b.settle, b.maturity, b.freq, b.eom);
  const C = (100 * b.coupon) / b.freq;
  const rows = [];
  const dirty = new Sum();
  dates.forEach((d, idx) => {
    const t = (d - b.settle) / 365;
    const principal = idx === dates.length - 1 ? b.redemption : 0;
    const df = discountFactor(curve, t, spread);
    const pv = (C + principal) * df;
    dirty.add(pv);
    rows.push({ date: d, t, total: C + principal, zero: zeroRate(curve, t) + spread, df, pv });
  });
  const accrued = accruedInterest(b);
  return { dirty: dirty.value, clean: dirty.value - accrued, accrued, rows };
}

/** Solve the constant spread that reprices the bond to a market clean price. */
export function zSpread(input, curve, cleanPrice) {
  if (!(cleanPrice > 0)) throw new RangeError('Price must be positive');
  const g = (s) => priceFromCurve(input, curve, s).clean - cleanPrice;
  let lo = -0.2, hi = 0.5;
  if (g(lo) < 0 || g(hi) > 0) {
    hi = 5;
    if (g(lo) < 0 || g(hi) > 0) throw new RangeError('No z-spread reprices the bond to that price');
  }
  return brent(g, lo, hi).root;
}
