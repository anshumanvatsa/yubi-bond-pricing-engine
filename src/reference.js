// Arbitrary-precision reference pricer (BigInt fixed point, 50 decimal digits).
// Only valid for settlement on a coupon date (integer number of periods). Used to prove the
// float engine is within 1e-10 of exact arithmetic, and shown live in the Proof tab.
const SCALE = 10n ** 50n;

function toFixed(x) {
  const s = x.toFixed(18); // decimal text, exact for inputs with <= 18 digits
  const neg = s.startsWith('-');
  const [ip, fp = ''] = (neg ? s.slice(1) : s).split('.');
  const v = BigInt(ip) * SCALE + BigInt((fp + '0'.repeat(50)).slice(0, 50));
  return neg ? -v : v;
}

/** Exact dirty price at a coupon date: sum C/(1+y/f)^k + R/(1+y/f)^n, rounded back to a double. */
export function exactDirtyOnCoupon({ coupon, freq, redemption, yield: y, n }) {
  const one = SCALE;
  const i = toFixed(y) / BigInt(freq);
  const v = (one * one) / (one + i);
  const C = (toFixed(coupon) * 100n) / BigInt(freq);
  let pw = one, total = 0n;
  for (let k = 1; k <= n; k++) {
    pw = (pw * v) / one;
    total += (C * pw) / one;
  }
  total += (toFixed(redemption) * pw) / one;
  const whole = total / SCALE, frac = total % SCALE;
  return Number(whole) + Number(frac) / 1e50;
}
