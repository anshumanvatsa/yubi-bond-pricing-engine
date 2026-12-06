import { civilPacked, unpackY, unpackM, unpackD, daysInMonth, daysFromCivil } from './dates.js';
import { days30360US, days30E360 } from './daycount.js';

/**
 * Batch pricer. Structure-of-arrays input, zero allocation per bond, O(1) per bond:
 * the discounted coupon stream is a geometric series, so no cash-flow list is built.
 * Results match the list-based reference pricer in bond.js to ~1e-12 (see tests/parity).
 */
export function createBatch(n) {
  return {
    n,
    settle: new Int32Array(n),
    maturity: new Int32Array(n),
    coupon: new Float64Array(n),
    redemption: new Float64Array(n),
    freq: new Uint8Array(n),
    basis: new Uint8Array(n),
    yield: new Float64Array(n),
  };
}

export function priceBatch(b, outClean, outDirty) {
  const n = b.n;
  for (let k = 0; k < n; k++) {
    const f = b.freq[k], step = 12 / f;
    const mat = b.maturity[k], settle = b.settle[k];
    const pm = civilPacked(mat);
    const my = unpackY(pm), mm = unpackM(pm), md = unpackD(pm);
    const matEom = md === daysInMonth(my, mm);
    const base = my * 12 + (mm - 1);
    const ps = civilPacked(settle);
    let j = Math.floor(((my - unpackY(ps)) * 12 + (mm - unpackM(ps))) / step);
    let prev = dateAt(base, j, step, matEom, md);
    while (prev > settle) { j++; prev = dateAt(base, j, step, matEom, md); }
    let next = dateAt(base, j - 1, step, matEom, md);
    while (j > 0 && next <= settle) { j--; prev = next; next = dateAt(base, j - 1, step, matEom, md); }
    const code = b.basis[k];
    let A, E, DSC, W;
    if (code === 0) { E = 360 / f; A = days30360US(prev, settle); DSC = E - A; W = E; }
    else if (code === 1) { E = 360 / f; A = days30E360(prev, settle); DSC = E - A; W = E; }
    else if (code === 2) { E = 360 / f; A = settle - prev; DSC = next - settle; W = next - prev; }
    else if (code === 3) { E = 365 / f; A = settle - prev; DSC = next - settle; W = next - prev; }
    else { E = next - prev; A = settle - prev; DSC = next - settle; W = E; }
    const w = DSC / W, C = (100 * b.coupon[k]) / f, R = b.redemption[k], i = b.yield[k] / f;
    let dirty;
    if (j === 1) dirty = (R + C) / (1 + w * i);
    else {
      const lg = Math.log1p(i);
      dirty = Math.exp((1 - w) * lg) * (C * (i === 0 ? j : -Math.expm1(-j * lg) / i) + R * Math.exp(-j * lg));
    }
    outDirty[k] = dirty;
    outClean[k] = dirty - (C * A) / E;
  }
}

function dateAt(base, j, step, matEom, md) {
  const t = base - j * step;
  const y = Math.floor(t / 12), m = t - y * 12 + 1;
  const dim = daysInMonth(y, m);
  return daysFromCivil(y, m, matEom ? dim : md < dim ? md : dim);
}
