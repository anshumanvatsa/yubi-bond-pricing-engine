import test from 'node:test';
import assert from 'node:assert/strict';
import { parseISO, formatISO, daysFromCivil, civilFromDays, isLeap, days30360US, days30E360, couponDates, structure } from '../src/index.js';

test('civil <-> day number round trip across 1900-2200', () => {
  for (let z = daysFromCivil(1900, 1, 1); z <= daysFromCivil(2200, 12, 31); z += 7) {
    const [y, m, d] = civilFromDays(z);
    assert.equal(daysFromCivil(y, m, d), z);
  }
  assert.equal(parseISO('1970-01-01'), 0);
  assert.equal(formatISO(parseISO('2024-02-29')), '2024-02-29');
});

test('invalid dates are rejected with a clear message', () => {
  for (const bad of ['2023-02-29', '2023-13-01', '2023-00-10', '23-01-01', 'tomorrow', '']) {
    assert.throws(() => parseISO(bad), RangeError, bad);
  }
  assert.ok(isLeap(2000) && !isLeap(1900) && isLeap(2024));
});

test('30/360 US: end-of-February rules', () => {
  const d = (s) => parseISO(s);
  assert.equal(days30360US(d('2024-01-31'), d('2024-03-31')), 60);
  assert.equal(days30360US(d('2023-02-28'), d('2023-03-31')), 30); // Feb EOM start becomes 30
  assert.equal(days30360US(d('2023-02-28'), d('2024-02-29')), 361 - 1 + 0 === 360 ? 360 : 361 - 1); // 360
  assert.equal(days30360US(d('2024-02-29'), d('2024-08-31')), 180);
  assert.equal(days30360US(d('2024-01-30'), d('2024-07-31')), 180);
  assert.equal(days30360US(d('2024-01-15'), d('2024-07-15')), 180);
});

test('30E/360 never lets day 31 survive', () => {
  assert.equal(days30E360(parseISO('2024-01-31'), parseISO('2024-03-31')), 60);
  assert.equal(days30E360(parseISO('2024-01-30'), parseISO('2024-07-31')), 180);
});

test('coupon schedule: strictly increasing, ends at maturity, respects month end', () => {
  const mat = parseISO('2030-02-28');
  const s = parseISO('2025-03-10');
  const ds = couponDates(s, mat, 2);
  assert.equal(ds.at(-1), mat);
  assert.ok(ds.every((x, k) => k === 0 || x > ds[k - 1]));
  assert.ok(ds[0] > s);
  assert.deepEqual(ds.slice(-2).map(formatISO), ['2029-08-31', '2030-02-28']); // EOM stays EOM
  const noEom = couponDates(s, mat, 2, false).slice(-2).map(formatISO);
  assert.deepEqual(noEom, ['2029-08-28', '2030-02-28']);
});

test('structure(): settle exactly on a coupon date pays that coupon out', () => {
  const st = structure(parseISO('2025-06-15'), parseISO('2030-12-15'), 2);
  assert.equal(formatISO(st.prev), '2025-06-15');
  assert.equal(formatISO(st.next), '2025-12-15');
  assert.equal(st.n, 11);
});

test('31st-day maturity steps through 30-day months', () => {
  const ds = couponDates(parseISO('2025-01-01'), parseISO('2026-07-31'), 4).map(formatISO);
  assert.deepEqual(ds, ['2025-01-31', '2025-04-30', '2025-07-31', '2025-10-31', '2026-01-31', '2026-04-30', '2026-07-31']);
});
