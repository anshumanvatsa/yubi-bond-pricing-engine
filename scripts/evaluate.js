// Price a JSON array of bonds: node scripts/evaluate.js <file.json> [--csv]
// Each item: { id, settle, maturity, coupon, freq, basis, redemption?, yield | price }
import { readFileSync } from 'node:fs';
import { analyse } from '../src/index.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) { console.error('usage: node scripts/evaluate.js <bonds.json> [--csv]'); process.exit(2); }
const csv = args.includes('--csv');
const items = JSON.parse(readFileSync(file, 'utf8'));
const rows = items.map((b) => {
  try {
    const a = analyse(b, b.price != null ? { price: b.price } : { yield: b.yield });
    return { id: b.id, ok: true, clean: a.clean, accrued: a.accrued, dirty: a.dirty, yield: a.yield, macaulay: a.macaulay, modified: a.modified, convexity: a.convexity, dv01: a.dv01 };
  } catch (e) {
    return { id: b.id, ok: false, error: e.message };
  }
});
if (csv) {
  console.log('id,clean,accrued,dirty,yield,macaulay,modified,convexity,dv01');
  for (const r of rows) console.log(r.ok ? [r.id, r.clean, r.accrued, r.dirty, r.yield, r.macaulay, r.modified, r.convexity, r.dv01].join(',') : `${r.id},ERROR,${r.error}`);
} else {
  const f = (x, d) => x.toFixed(d).padStart(d + 6);
  console.log('id'.padEnd(18) + ' clean'.padStart(11) + ' accrued'.padStart(11) + ' dirty'.padStart(11) + ' yield%'.padStart(11) + ' modDur'.padStart(9) + ' convex'.padStart(9) + '  DV01/100');
  for (const r of rows) {
    console.log(r.ok
      ? r.id.padEnd(18) + f(r.clean, 6) + f(r.accrued, 6) + f(r.dirty, 6) + f(r.yield * 100, 6) + f(r.modified, 4) + f(r.convexity, 2) + f(r.dv01, 5)
      : `${r.id.padEnd(18)} ERROR ${r.error}`);
  }
}
