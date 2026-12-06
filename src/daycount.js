import { civilPacked, unpackY, unpackM, unpackD, daysInMonth } from './dates.js';

/** Supported day-count conventions. The numeric code is used by the batch fast path. */
export const BASES = Object.freeze({
  '30/360': 0, //     30/360 US (NASD bond basis), Excel basis 0
  '30E/360': 1, //    30E/360 (Eurobond basis), Excel basis 4
  'ACT/360': 2,
  'ACT/365F': 3,
  'ACT/ACT': 4, //    ACT/ACT ICMA (period based)
});
export const BASIS_NAMES = Object.freeze(Object.keys(BASES));

export function basisCode(name) {
  if (typeof name === 'number' && name >= 0 && name <= 4) return name;
  const c = BASES[name];
  if (c === undefined) throw new RangeError(`Unknown day-count "${name}". Use one of ${BASIS_NAMES.join(', ')}`);
  return c;
}

function isLastOfFeb(y, m, d) {
  return m === 2 && d === daysInMonth(y, 2);
}

/** 30/360 US with the February end-of-month rules of the NASD convention. */
export function days30360US(a, b) {
  const pa = civilPacked(a), pb = civilPacked(b);
  const y1 = unpackY(pa), m1 = unpackM(pa); let d1 = unpackD(pa);
  const y2 = unpackY(pb), m2 = unpackM(pb); let d2 = unpackD(pb);
  const lastFeb1 = isLastOfFeb(y1, m1, d1);
  const lastFeb2 = isLastOfFeb(y2, m2, d2);
  if (lastFeb1 && lastFeb2) d2 = 30;
  if (lastFeb1) d1 = 30;
  if (d2 === 31 && d1 >= 30) d2 = 30;
  if (d1 === 31) d1 = 30;
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1);
}

export function days30E360(a, b) {
  const pa = civilPacked(a), pb = civilPacked(b);
  const d1 = Math.min(unpackD(pa), 30), d2 = Math.min(unpackD(pb), 30);
  return (unpackY(pb) - unpackY(pa)) * 360 + (unpackM(pb) - unpackM(pa)) * 30 + (d2 - d1);
}

/** Day count between two day numbers under convention code `code`. */
export function dayCount(code, a, b) {
  return code === 0 ? days30360US(a, b) : code === 1 ? days30E360(a, b) : b - a;
}

/**
 * Accrual metrics inside a coupon period (prev <= settle < next), per Excel PRICE/ISMA practice:
 *   A days accrued, E accrual period length, DSC days to next coupon, W period length for the exponent.
 */
export function periodMetrics(code, freq, prev, next, settle) {
  let A, E, DSC, W;
  switch (code) {
    case 0:
      E = 360 / freq; A = days30360US(prev, settle); DSC = E - A; W = E; break;
    case 1:
      E = 360 / freq; A = days30E360(prev, settle); DSC = E - A; W = E; break;
    case 2:
      E = 360 / freq; A = settle - prev; DSC = next - settle; W = next - prev; break;
    case 3:
      E = 365 / freq; A = settle - prev; DSC = next - settle; W = next - prev; break;
    default:
      E = next - prev; A = settle - prev; DSC = next - settle; W = E;
  }
  // E scales accrued interest; W scales the discount exponent. They differ only for ACT/360 and
  // ACT/365F, where using the fixed-year E for both would price a coupon-date bond off par.
  return { A, E, DSC, W };
}

/** Year fraction between two dates (used by the curve pricer; bond periods use periodMetrics). */
export function yearFraction(code, a, b) {
  switch (code) {
    case 0: return days30360US(a, b) / 360;
    case 1: return days30E360(a, b) / 360;
    case 2: return (b - a) / 360;
    default: return (b - a) / 365;
  }
}
