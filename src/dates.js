// Calendar arithmetic on integer day numbers (days since 1970-01-01, proleptic Gregorian).
// No Date objects on the hot path: results are identical in every timezone and runtime.

export function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function daysInMonth(y, m) {
  return m === 2 && isLeap(y) ? 29 : DIM[m - 1];
}

export function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Returns y*512 + m*32 + d so hot loops avoid allocating arrays. */
export function civilPacked(z) {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return y * 512 + m * 32 + d;
}

export const unpackY = (p) => Math.floor(p / 512);
export const unpackM = (p) => Math.floor((p % 512) / 32);
export const unpackD = (p) => p % 32;

export function civilFromDays(z) {
  const p = civilPacked(z);
  return [unpackY(p), unpackM(p), unpackD(p)];
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseISO(s) {
  if (typeof s === 'number' && Number.isInteger(s)) return s;
  const m = ISO.exec(String(s).trim());
  if (!m) throw new RangeError(`Invalid date "${s}": use YYYY-MM-DD`);
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) {
    throw new RangeError(`Invalid calendar date "${s}"`);
  }
  return daysFromCivil(y, mo, d);
}

export function formatISO(z) {
  const [y, m, d] = civilFromDays(z);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function isEndOfMonth(z) {
  const p = civilPacked(z);
  return unpackD(p) === daysInMonth(unpackY(p), unpackM(p));
}
