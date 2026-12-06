import {
  analyse, shockLadder, priceYieldCurve, dirtyFromYield, formatISO, parseISO,
  makeCurve, priceFromCurve, zSpread, zeroRate, discountFactor, runBenchmark, runInvariants,
} from '/src/index.js';

const $ = (s, r = document) => r.querySelector(s);
const MINUS = '−';
const nf = (d) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const cache = {};
const fmt = (x, d = 2) => {
  if (!Number.isFinite(x)) return '–';
  const s = (cache[d] ||= nf(d)).format(Math.abs(x));
  return (x < 0 && Number(s.replace(/[,.]/g, '')) !== 0 ? MINUS : '') + s;
};
const sgn = (x, d = 2) => (x > 0 ? '+' : '') + fmt(x, d);
const pct = (x, d = 3) => fmt(x * 100, d) + '%';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BASIS_LABEL = ['30/360', '30E/360', 'ACT/360', 'ACT/365F', 'ACT/ACT'];

/* ---------- state ---------- */
const PRESETS = [
  { name: '10Y semi-annual', s: { settle: '2025-03-12', maturity: '2035-02-15', coupon: 7.1, freq: 2, basis: '30/360', mode: 'yield', quote: 7.25 } },
  { name: '5Y zero-coupon', s: { settle: '2025-03-12', maturity: '2030-03-15', coupon: 0, freq: 2, basis: '30/360', mode: 'yield', quote: 6.8 } },
  { name: '3Y monthly, month-end', s: { settle: '2025-03-12', maturity: '2028-03-31', coupon: 9.2, freq: 12, basis: 'ACT/365F', mode: 'price', quote: 101.35 } },
  { name: 'Quarterly ACT/360', s: { settle: '2025-02-27', maturity: '2031-02-28', coupon: 8.1, freq: 4, basis: 'ACT/360', mode: 'yield', quote: 7.9 } },
  { name: 'Callable', s: { settle: '2025-03-12', maturity: '2035-02-15', coupon: 7.1, freq: 2, basis: '30/360', mode: 'price', quote: 98.0, callDate: '2030-02-15', callPrice: 102 } },
  { name: 'Final coupon period', s: { settle: '2025-04-01', maturity: '2025-06-15', coupon: 6, freq: 2, basis: 'ACT/ACT', mode: 'yield', quote: 5 } },
  { name: 'Negative yield', s: { settle: '2025-03-12', maturity: '2032-03-12', coupon: 0.5, freq: 1, basis: '30E/360', mode: 'yield', quote: -0.4 } },
];
const BASE = { redemption: 100, face: 1000000, callDate: '', callPrice: 100, shock: 75 };
const state = { ...BASE, ...PRESETS[0].s, preset: 0 };
const TEXT_NUMERIC_OK = true;
const curveDefault = [
  { t: 0.25, r: 6.45 }, { t: 1, r: 6.6 }, { t: 2, r: 6.75 }, { t: 5, r: 7.0 }, { t: 10, r: 7.3 }, { t: 30, r: 7.45 },
];
let curvePts = curveDefault.map((p) => ({ ...p }));
let spreadBp = 0;
let marketPx = null;

const KEYS = ['settle', 'maturity', 'coupon', 'freq', 'basis', 'redemption', 'face', 'mode', 'quote', 'callDate', 'callPrice'];
const TEXT_KEYS = ['settle', 'maturity', 'basis', 'mode', 'callDate'];
function fromHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('maturity')) return;
  for (const k of KEYS) if (p.has(k)) state[k] = TEXT_KEYS.includes(k) ? p.get(k) : p.get(k) === '' ? '' : Number(p.get(k));
  state.preset = -1;
}
function toHash() {
  const p = new URLSearchParams();
  for (const k of KEYS) p.set(k, state[k] ?? '');
  history.replaceState(null, '', '#' + p.toString());
}

/* ---------- form ---------- */
const form = $('#sheet');
const F = (n) => form.elements[n];
function syncQuoteLabel() {
  const y = state.mode === 'yield';
  $('#quote-label').textContent = y ? 'Yield to maturity' : 'Clean price (per 100)';
  $('#quote-unit').textContent = y ? '%' : '';
}
function writeForm() {
  for (const k of KEYS) if (k !== 'mode') F(k).value = state[k] ?? '';
  form.elements.mode.forEach((r) => (r.checked = r.value === state.mode));
  syncQuoteLabel();
  document.querySelectorAll('#presets .chip').forEach((c, i) => c.setAttribute('aria-pressed', String(i === state.preset)));
}
function readForm() {
  for (const k of KEYS) {
    if (k === 'mode') continue;
    const v = F(k).value;
    state[k] = TEXT_KEYS.includes(k) ? v : v === '' ? '' : Number(v);
  }
  state.mode = form.elements.mode.value;
}
$('#presets').innerHTML = PRESETS.map((p, i) => `<button type="button" class="chip" data-i="${i}" aria-pressed="false">${esc(p.name)}</button>`).join('');
$('#presets').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  Object.assign(state, BASE, PRESETS[+b.dataset.i].s, { preset: +b.dataset.i });
  writeForm();
  update();
});
form.addEventListener('input', () => {
  readForm();
  state.preset = -1;
  document.querySelectorAll('#presets .chip').forEach((c) => c.setAttribute('aria-pressed', 'false'));
  syncQuoteLabel();
  update();
});
form.addEventListener('submit', (e) => e.preventDefault());

/* ---------- compute ---------- */
let last = null;
const bondOf = () => ({
  settle: state.settle, maturity: state.maturity, coupon: state.coupon / 100, freq: state.freq,
  basis: state.basis, redemption: state.redemption, face: state.face,
});

function compute() {
  if (state.quote === '' || state.quote == null || Number.isNaN(state.quote)) {
    throw new RangeError(state.mode === 'yield' ? 'Enter a yield to price the bond.' : 'Enter a clean price to solve the yield.');
  }
  if (state.coupon === '' || Number.isNaN(state.coupon)) throw new RangeError('Coupon is required (use 0 for a zero-coupon bond).');
  const b = bondOf();
  const a = state.mode === 'yield' ? analyse(b, { yield: state.quote / 100 }) : analyse(b, { price: state.quote });
  let call = null;
  if (state.callDate && state.callPrice > 0) {
    const cd = parseISO(state.callDate);
    if (cd > a.bond.settle && cd < a.bond.maturity) {
      try { call = analyse({ ...b, maturity: cd, redemption: state.callPrice }, { price: a.clean }); } catch { call = null; }
    }
  }
  return { a, call };
}

const prevVals = {};
function setVals(root, vals) {
  for (const [k, v] of Object.entries(vals)) {
    const el = root.querySelector(`[data-k="${k}"]`);
    if (!el) continue;
    if (el.textContent !== v) {
      el.textContent = v;
      if (prevVals[k] !== undefined) { el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); }
    }
    prevVals[k] = v;
  }
}

const ledgerEl = $('.ledger');
ledgerEl.innerHTML = `
  <div class="row lead">
    <div class="cell"><dt>Clean price</dt><dd data-k="clean"></dd></div>
    <div class="cell"><dt>Accrued</dt><dd data-k="accrued"></dd></div>
    <div class="cell"><dt>Dirty price</dt><dd data-k="dirty"></dd></div>
    <div class="cell" id="cell-yield"><dt>Yield</dt><dd data-k="yield"></dd></div>
  </div>
  <div class="row sub">
    <div class="cell"><dt>Mod. duration</dt><dd data-k="mod"></dd></div>
    <div class="cell"><dt>Macaulay</dt><dd data-k="mac"></dd></div>
    <div class="cell"><dt>Convexity</dt><dd data-k="cvx"></dd></div>
    <div class="cell"><dt>DV01</dt><dd data-k="dv01"></dd><span class="sm" data-k="dv01s"></span></div>
    <div class="cell"><dt>Elasticity</dt><dd data-k="el"></dd></div>
    <div class="cell"><dt>Current yield</dt><dd data-k="cy"></dd></div>
    <div class="cell"><dt>Cash due</dt><dd data-k="amt"></dd></div>
  </div>
  <div class="row sub" id="call-row" style="display:none">
    <div class="cell"><dt>Yield to call</dt><dd data-k="ytc"></dd></div>
    <div class="cell"><dt>Yield to worst</dt><dd data-k="ytw"></dd></div>
    <div class="cell" style="grid-column: span 5"><dt>Call terms</dt><dd data-k="callinfo" style="font-size:14px;font-weight:400"></dd></div>
  </div>
  <div class="foot" id="foot"></div>`;

function renderLedger({ a, call }) {
  setVals(ledgerEl, {
    clean: fmt(a.clean, 4), accrued: fmt(a.accrued, 4), dirty: fmt(a.dirty, 4), yield: pct(a.yield, 4),
    mod: fmt(a.modified, 4), mac: fmt(a.macaulay, 4), cvx: fmt(a.convexity, 3), dv01: fmt(a.dv01, 2),
    dv01s: `per ${fmt(a.bond.face, 0)} face`, el: fmt(a.elasticity, 4),
    cy: pct(a.currentYield, 3), amt: fmt(a.settlementAmount, 2),
  });
  $('#cell-yield').classList.toggle('solved', a.mode === 'price');
  $('#call-row').style.display = call ? '' : 'none';
  if (call) {
    const w = Math.min(a.yield, call.yield);
    setVals(ledgerEl, {
      ytc: pct(call.yield, 4), ytw: pct(w, 4) + (w === call.yield ? ' · call' : ' · maturity'),
      callinfo: `Called on ${formatISO(call.bond.maturity)} at ${fmt(call.bond.redemption, 2)}`,
    });
  }
  const bits = [
    `<span>Accrued <b>${fmt(a.accruedDays, 0)}</b> of <b>${fmt(a.periodDays, 1)}</b> days since ${formatISO(a.prevCoupon)}</span>`,
    `<span>Next coupon <b>${formatISO(a.nextCoupon)}</b></span>`,
    `<span><b>${a.couponsRemaining}</b> payment${a.couponsRemaining === 1 ? '' : 's'} remaining</span>`,
    a.mode === 'price' ? `<span>Yield solved by Brent in <b>${a.iterations}</b> iterations</span>` : '<span>Price in closed form, one evaluation</span>',
  ];
  $('#foot').innerHTML = bits.join('');
}

/* ---------- price-yield curve ---------- */
const W = 640, H = 318, M = { l: 56, r: 18, t: 14, b: 38 };
let cv = null;

function guilloche(x0, y0, x1, y1) {
  // Engraved-wave field: parallel sinusoids with a drifting phase make a quiet moire, like banknote stock.
  const lines = 26, w = x1 - x0, h = y1 - y0;
  let d = '';
  for (let k = 0; k < lines; k++) {
    let p = '';
    for (let i = 0; i <= 90; i++) {
      const u = i / 90, x = x0 + u * w;
      const y = y0 + (k / (lines - 1)) * h + Math.sin(u * 11 + k * 0.34) * h * 0.055 + Math.sin(u * 4.5 - k * 0.12) * h * 0.04;
      p += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    d += `<path class="guil" d="${p}"/>`;
  }
  return d;
}

function niceTicks(lo, hi, n) {
  const span = hi - lo, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return { ticks: out, step };
}

function renderCurve({ a }) {
  const y0 = a.yield, b = bondOf();
  const yLo = Math.max(y0 - 0.04, -0.9 * a.bond.freq), yHi = y0 + 0.04;
  const pts = priceYieldCurve(b, yLo, yHi, 160);
  const dur = (y) => a.clean + (a.dirty * -a.modified) * (y - y0);
  const cvx = (y) => a.clean + (a.dirty * -a.modified) * (y - y0) + 0.5 * a.dirty * a.convexity * (y - y0) ** 2;
  const prices = pts.map((p) => p.clean);
  let pLo = Math.min(...prices), pHi = Math.max(...prices);
  const padP = (pHi - pLo) * 0.06; pLo -= padP; pHi += padP;
  const X = (y) => M.l + ((y - yLo) / (yHi - yLo)) * (W - M.l - M.r);
  const Y = (p) => H - M.b - ((p - pLo) / (pHi - pLo)) * (H - M.t - M.b);
  cv = { yLo, yHi, y0 };
  const path = (fn, lo, hi, n = 80) => {
    let d = '';
    for (let k = 0; k <= n; k++) {
      const y = lo + ((hi - lo) * k) / n, p = fn(y);
      if (p < pLo - (pHi - pLo) || p > pHi + (pHi - pLo)) continue;
      d += (d ? 'L' : 'M') + X(y).toFixed(1) + ' ' + Y(p).toFixed(1);
    }
    return d;
  };
  const main = pts.map((p, k) => (k ? 'L' : 'M') + X(p.y).toFixed(1) + ' ' + Y(p.clean).toFixed(1)).join('');
  const xt = niceTicks(yLo * 100, yHi * 100, 8), yt = niceTicks(pLo, pHi, 5);
  const bp = state.shock, ys = y0 + bp / 1e4;
  const ysOk = ys / a.bond.freq > -1;
  const pS = ysOk ? dirtyFromYield(b, ys) - a.accrued : NaN;
  const gainPath = (() => {
    let top = '', bot = '';
    for (let k = 0; k <= 60; k++) {
      const y = yLo + ((yHi - yLo) * k) / 60;
      top += (k ? 'L' : 'M') + X(y).toFixed(1) + ' ' + Y(cvx(y)).toFixed(1);
    }
    for (let k = 60; k >= 0; k--) {
      const y = yLo + ((yHi - yLo) * k) / 60;
      bot += 'L' + X(y).toFixed(1) + ' ' + Y(dur(y)).toFixed(1);
    }
    return top + bot + 'Z';
  })();
  let g = `<defs><clipPath id="clip"><rect x="${M.l}" y="${M.t}" width="${W - M.l - M.r}" height="${H - M.t - M.b}"/></clipPath></defs>`;
  g += `<g clip-path="url(#clip)">${guilloche(M.l, M.t, W - M.r, H - M.b)}</g>`;
  g += yt.ticks.map((v) => `<line class="grid" x1="${M.l}" x2="${W - M.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${M.l - 8}" y="${Y(v) + 4}" text-anchor="end">${fmt(v, yt.step < 1 ? 2 : yt.step < 5 ? 1 : 0)}</text>`).join('');
  g += xt.ticks.map((v) => `<line class="axis" x1="${X(v / 100)}" x2="${X(v / 100)}" y1="${H - M.b}" y2="${H - M.b + 5}"/><text x="${X(v / 100)}" y="${H - M.b + 19}" text-anchor="middle">${fmt(v, xt.step < 1 ? 1 : 0)}%</text>`).join('');
  g += `<line class="axis" x1="${M.l}" x2="${W - M.r}" y1="${H - M.b}" y2="${H - M.b}"/><line class="axis" x1="${M.l}" x2="${M.l}" y1="${M.t}" y2="${H - M.b}"/>`;
  g += `<text x="${W - M.r}" y="${H - 4}" text-anchor="end">Yield to maturity</text><text x="${M.l + 6}" y="${M.t + 12}">Clean price</text>`;
  g += `<g clip-path="url(#clip)"><path class="gain" d="${gainPath}"/><path class="tan" d="${path(dur, yLo, yHi, 2)}"/><path class="cvx" d="${path(cvx, yLo, yHi, 80)}"/><path class="main" d="${main}"/></g>`;
  const gu = yLo + (yHi - yLo) * 0.06, gx = X(gu) + 70, gy = Y(dur(gu)) + 70;
  g += `<line x1="${X(gu)}" y1="${Y((cvx(gu) + dur(gu)) / 2)}" x2="${gx - 36}" y2="${gy - 5}" stroke="var(--brass)" stroke-width="1"/>`;
  g += `<text x="${gx}" y="${gy - 6}" text-anchor="middle" style="fill:var(--brass-ink);font-weight:600">convexity gain</text>`;
  g += `<circle cx="${X(y0)}" cy="${Y(a.clean)}" r="4.5" fill="var(--panel)" stroke="var(--ink)" stroke-width="2"/>`;
  g += `<text x="${X(y0) + 9}" y="${Y(a.clean) - 9}" style="fill:var(--ink);font-weight:600">${fmt(a.clean, 3)}</text>`;
  if (ysOk && bp !== 0) {
    g += `<line class="drop" x1="${X(ys)}" x2="${X(ys)}" y1="${Y(pS)}" y2="${H - M.b}"/><line class="drop" x1="${M.l}" x2="${X(ys)}" y1="${Y(pS)}" y2="${Y(pS)}"/>`;
  }
  if (ysOk) {
    g += `<g class="handle" id="handle" tabindex="0" role="slider" aria-label="Yield shock in basis points" aria-valuemin="-300" aria-valuemax="300" aria-valuenow="${bp}" aria-valuetext="${sgn(bp, 0)} basis points">
      <circle class="ring" cx="${X(ys)}" cy="${Y(pS)}" r="13" fill="transparent" stroke="transparent"/>
      <circle cx="${X(ys)}" cy="${Y(pS)}" r="7" fill="var(--vermilion)" stroke="var(--panel)" stroke-width="2.5"/></g>`;
  }
  const hadFocus = document.activeElement && document.activeElement.id === 'handle';
  $('#curve').innerHTML = g;
  if (hadFocus) $('#handle')?.focus({ preventScroll: true });
  const full = ysOk ? (pS + a.accrued - a.dirty) / a.dirty : NaN;
  const dy = bp / 1e4;
  const dOnly = -a.modified * dy;
  const dCvx = dOnly + 0.5 * a.convexity * dy * dy;
  const res = ysOk ? (dCvx - full) * 1e4 : NaN;
  $('#readout').innerHTML = `
    <div><dt>Shocked yield</dt><dd>${ysOk ? pct(ys, 3) : '–'}<br><span class="sm">${sgn(bp, 0).replace('-', MINUS)} bp</span></dd></div>
    <div><dt>Repriced clean</dt><dd>${fmt(pS, 4)}<br><span class="sm ${full < 0 ? 'neg' : full > 0 ? 'pos' : ''}">${sgn(full * 100, 3)}%</span></dd></div>
    <div><dt>Duration only</dt><dd>${sgn(dOnly * 100, 3)}%</dd></div>
    <div><dt>+ Convexity</dt><dd>${sgn(dCvx * 100, 3)}%<br><span class="sm">residual ${sgn(res, 2)} bp</span></dd></div>`;
  $('#shock').value = bp;
  $('#shock-out').textContent = sgn(bp, 0).replace('-', MINUS) + ' bp';
  cv.X = X;
}

function setShock(bp) {
  state.shock = Math.max(-300, Math.min(300, Math.round(bp)));
  if (last) renderCurve(last);
}
const curveSvg = $('#curve');
let dragging = false;
function pointerToShock(e) {
  const r = curveSvg.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * W;
  const y = cv.yLo + ((x - M.l) / (W - M.l - M.r)) * (cv.yHi - cv.yLo);
  setShock((y - cv.y0) * 1e4);
}
curveSvg.addEventListener('pointerdown', (e) => { if (!cv) return; dragging = true; curveSvg.setPointerCapture(e.pointerId); pointerToShock(e); });
curveSvg.addEventListener('pointermove', (e) => { if (dragging) pointerToShock(e); });
curveSvg.addEventListener('pointerup', () => { dragging = false; $('#handle')?.focus({ preventScroll: true }); });
curveSvg.addEventListener('keydown', (e) => {
  const step = e.shiftKey ? 10 : 1;
  const map = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageUp: 25, PageDown: -25 };
  if (e.key in map) { e.preventDefault(); setShock(state.shock + map[e.key]); }
  if (e.key === 'Home') { e.preventDefault(); setShock(0); }
});
$('#shock').addEventListener('input', (e) => setShock(+e.target.value));
$('#shock-reset').addEventListener('click', () => setShock(0));

/* ---------- ladder ---------- */
const th = (label) => `<th scope="col"><button type="button" tabindex="-1" style="cursor:default">${label}</button></th>`;
function renderLadder({ a }) {
  const rows = shockLadder(bondOf(), a.yield);
  const cls = (x) => (x > 0 ? 'pos' : x < 0 ? 'neg' : '');
  $('#ladder').innerHTML = `<thead><tr>${['Shock', 'Price', 'Δ repriced', 'Resid. bp'].map(th).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr><td>${sgn(r.bp, 0).replace('-', MINUS)} bp</td><td>${fmt(r.price, 4)}</td><td class="${cls(r.change)}">${sgn(r.change * 100, 3)}%</td><td>${sgn(r.residualBp, 2)}</td></tr>`).join('')}</tbody>`;
}

/* ---------- cash flows ---------- */
let sort = { key: 'k', dir: 1 };
const CF_COLS = [['k', '#'], ['date', 'Date'], ['t', 'Years'], ['coupon', 'Coupon'], ['principal', 'Principal'], ['df', 'Discount factor'], ['pv', 'Present value']];
function renderCF({ a }) {
  const rows = a.rows.slice().sort((x, y) => (x[sort.key] - y[sort.key]) * sort.dir);
  const maxPv = Math.max(...a.rows.map((r) => r.pv));
  $('#cf-sub').textContent = `${a.rows.length} payments · discounted at ${pct(a.yield, 4)} · ${BASIS_LABEL[a.bond.basis]}`;
  const head = CF_COLS.map(([k, label]) => `<th scope="col" ${sort.key === k ? `aria-sort="${sort.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${k}">${label}</button></th>`).join('') + th('Weight');
  const body = rows.map((r) => `<tr><td>${r.k}</td><td class="dt">${r.dateISO}</td><td>${fmt(r.t, 4)}</td><td>${fmt(r.coupon, 4)}</td><td>${r.principal ? fmt(r.principal, 4) : '–'}</td><td>${fmt(r.df, 8)}</td><td>${fmt(r.pv, 6)}</td><td class="bar"><span class="pvbar ${r.principal ? 'pr' : ''}" style="width:${Math.max(1, (r.pv / maxPv) * 100)}%"></span></td></tr>`).join('');
  const sc = a.rows.reduce((s, r) => s + r.coupon, 0), sp = a.rows.reduce((s, r) => s + r.principal, 0);
  $('#cf').innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>
  <tfoot><tr><td colspan="3">Total · Σ PV − closed form = ${a.sumResidual.toExponential(1)}</td><td>${fmt(sc, 4)}</td><td>${fmt(sp, 4)}</td><td></td><td>${fmt(a.dirty, 6)}</td><td></td></tr></tfoot>`;
}
$('#cf').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sort]');
  if (!b) return;
  sort = sort.key === b.dataset.sort ? { key: sort.key, dir: -sort.dir } : { key: b.dataset.sort, dir: 1 };
  if (last) renderCF(last);
  $(`#cf [data-sort="${sort.key}"]`)?.focus();
});

/* ---------- update loop ---------- */
function showError(msg) {
  const el = $('#err');
  el.dataset.on = msg ? '1' : '0';
  el.innerHTML = msg ? `<span class="stamp">Cannot price</span><br>${esc(msg)}` : '';
  const foot = $('#foot');
  if (foot) foot.dataset.err = msg || '';
  if (msg && foot && last) foot.insertAdjacentHTML('afterbegin', `<span class="neg"><b>Showing last valid result.</b> ${esc(msg)}</span>`);
  document.querySelectorAll('.work .plate').forEach((p) => p.classList.toggle('dim', !!msg && !!last));
  form.querySelectorAll('input').forEach((i) => i.removeAttribute('aria-invalid'));
  if (msg) {
    const map = [[/Settlement/i, 'settle'], [/maturity/i, 'maturity'], [/Coupon/i, 'coupon'], [/Frequency/i, 'freq'], [/Redemption/i, 'redemption'], [/Face/i, 'face'], [/date/i, 'settle'], [/yield|price/i, 'quote']];
    if (/before maturity/.test(msg)) { F('settle').setAttribute('aria-invalid', 'true'); F('maturity').setAttribute('aria-invalid', 'true'); }
    else { const hit = map.find(([re]) => re.test(msg)); if (hit) F(hit[1]).setAttribute('aria-invalid', 'true'); }
  }
}
let raf = 0;
function update() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    try {
      const res = compute();
      showError('');
      last = res;
      renderLedger(res); renderCurve(res); renderLadder(res); renderCF(res);
      toHash();
      syncCurveTab();
    } catch (e) {
      showError(e.message);
    }
  });
}

/* ---------- curve tab ---------- */
function curveObj() { return makeCurve(curvePts.map((p) => ({ t: p.t, r: p.r / 100 }))); }
function renderCurveTable() {
  $('#curve-tbl').innerHTML = `<thead><tr>${th('Tenor (years)')}${th('Zero rate')}<th></th></tr></thead><tbody>${curvePts.map((p, i) => `<tr><td><input type="number" step="0.01" min="0.01" value="${p.t}" data-i="${i}" data-f="t" aria-label="Tenor ${i + 1} in years"></td><td><div class="unit"><input type="number" step="0.01" value="${p.r}" data-i="${i}" data-f="r" aria-label="Zero rate ${i + 1}"><span>%</span></div></td><td><button class="x" type="button" data-del="${i}" aria-label="Remove tenor ${i + 1}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8m0-8l-8 8" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button></td></tr>`).join('')}</tbody>`;
}
$('#curve-tbl').addEventListener('input', (e) => {
  const i = e.target.dataset.i;
  if (i == null) return;
  curvePts[+i][e.target.dataset.f] = e.target.value === '' ? NaN : Number(e.target.value);
  renderCurveTab();
});
$('#curve-tbl').addEventListener('click', (e) => {
  const d = e.target.closest('[data-del]');
  if (!d || curvePts.length < 2) return;
  curvePts.splice(+d.dataset.del, 1); renderCurveTable(); renderCurveTab();
});
$('#c-add').addEventListener('click', () => {
  const t = Math.max(...curvePts.map((p) => p.t)) + 5;
  curvePts.push({ t, r: curvePts.at(-1).r }); renderCurveTable(); renderCurveTab();
});
$('#c-reset').addEventListener('click', () => { curvePts = curveDefault.map((p) => ({ ...p })); renderCurveTable(); renderCurveTab(); });
$('#c-spread').addEventListener('input', (e) => { spreadBp = Number(e.target.value) || 0; renderCurveTab(); });
$('#c-px').addEventListener('input', (e) => { marketPx = e.target.value === '' ? null : Number(e.target.value); renderCurveTab(); });
$('#c-usepx').addEventListener('click', () => { if (last) { marketPx = +last.a.clean.toFixed(4); $('#c-px').value = marketPx; renderCurveTab(); } });

function syncCurveTab() {
  if (marketPx == null && last) { marketPx = +last.a.clean.toFixed(4); $('#c-px').value = marketPx; }
  if (!$('#tab-curve').hidden) renderCurveTab();
}
function renderCurveTab() {
  const kv = $('#c-kv');
  if (!last) return;
  try {
    const curve = curveObj(), b = bondOf();
    const p = priceFromCurve(b, curve, spreadBp / 1e4);
    let zs = null, zerr = '';
    if (marketPx > 0) { try { zs = zSpread(b, curve, marketPx); } catch (e) { zerr = e.message; } }
    const flat = last.a;
    kv.innerHTML = `
      <div><dt>Curve clean price</dt><dd>${fmt(p.clean, 4)}<small>spread ${sgn(spreadBp, 1)} bp</small></dd></div>
      <div><dt>Curve dirty price</dt><dd>${fmt(p.dirty, 4)}<small>accrued ${fmt(p.accrued, 4)}</small></dd></div>
      <div><dt>Z-spread to market</dt><dd>${zs == null ? '–' : fmt(zs * 1e4, 2) + ' bp'}<small>${zerr ? esc(zerr) : `solves ${fmt(marketPx, 4)} exactly`}</small></dd></div>
      <div><dt>Versus yield price</dt><dd class="${p.clean - flat.clean < 0 ? 'neg' : 'pos'}">${sgn(p.clean - flat.clean, 4)}<small>pricer clean ${fmt(flat.clean, 4)} at ${pct(flat.yield, 3)}</small></dd></div>`;
    $('#c-cf').innerHTML = `<thead><tr>${['Date', 'Years', 'Zero rate', 'Cash flow', 'Discount factor', 'PV'].map(th).join('')}</tr></thead><tbody>${p.rows.map((r) => `<tr><td class="dt">${formatISO(r.date)}</td><td>${fmt(r.t, 4)}</td><td>${pct(r.zero, 3)}</td><td>${fmt(r.total, 4)}</td><td>${fmt(r.df, 8)}</td><td>${fmt(r.pv, 6)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="5">Σ PV (dirty)</td><td>${fmt(p.dirty, 6)}</td></tr></tfoot>`;
    drawCurveChart(curve);
  } catch (e) {
    kv.innerHTML = `<div style="grid-column:1/-1"><dt>Check the curve</dt><dd style="font-size:14px;font-weight:400">${esc(e.message)}</dd></div>`;
  }
}
function drawCurveChart(curve) {
  const w = 640, h = 280, m = { l: 52, r: 52, t: 14, b: 36 };
  const tMax = Math.max(curve.at(-1).t, last.a.rows.at(-1).t) * 1.02;
  const ts = Array.from({ length: 121 }, (_, k) => (tMax * k) / 120 || 0.01);
  const rs = ts.map((t) => zeroRate(curve, t) * 100);
  const rLo = Math.min(...rs) - 0.3, rHi = Math.max(...rs) + 0.3;
  const dfs = ts.map((t) => discountFactor(curve, t, spreadBp / 1e4));
  const X = (t) => m.l + (t / tMax) * (w - m.l - m.r);
  const YR = (r) => h - m.b - ((r - rLo) / (rHi - rLo)) * (h - m.t - m.b);
  const YD = (d) => h - m.b - d * (h - m.t - m.b);
  const xt = niceTicks(0, tMax, 7), rt = niceTicks(rLo, rHi, 4);
  let g = `<defs><clipPath id="c2"><rect x="${m.l}" y="${m.t}" width="${w - m.l - m.r}" height="${h - m.t - m.b}"/></clipPath></defs><g clip-path="url(#c2)">${guilloche(m.l, m.t, w - m.r, h - m.b)}</g>`;
  g += rt.ticks.map((v) => `<line class="grid" x1="${m.l}" x2="${w - m.r}" y1="${YR(v)}" y2="${YR(v)}"/><text x="${m.l - 8}" y="${YR(v) + 4}" text-anchor="end">${fmt(v, 2)}%</text>`).join('');
  g += [0, 0.25, 0.5, 0.75, 1].map((v) => `<text x="${w - m.r + 8}" y="${YD(v) + 4}" style="fill:var(--brass-ink)">${fmt(v, 2)}</text>`).join('');
  g += xt.ticks.map((v) => `<text x="${X(v)}" y="${h - m.b + 19}" text-anchor="middle">${fmt(v, 0)}y</text>`).join('');
  g += `<line class="axis" x1="${m.l}" x2="${w - m.r}" y1="${h - m.b}" y2="${h - m.b}"/>`;
  g += `<path class="main" d="${ts.map((t, k) => (k ? 'L' : 'M') + X(t).toFixed(1) + ' ' + YR(rs[k]).toFixed(1)).join('')}"/>`;
  g += `<path class="cvx" d="${ts.map((t, k) => (k ? 'L' : 'M') + X(t).toFixed(1) + ' ' + YD(dfs[k]).toFixed(1)).join('')}"/>`;
  g += curve.map((p) => `<circle cx="${X(p.t)}" cy="${YR(p.r * 100)}" r="3.5" fill="var(--panel)" stroke="var(--ink)" stroke-width="1.8"/>`).join('');
  $('#c-chart').innerHTML = g;
}

/* ---------- proof tab ---------- */
const TICK = '<svg class="tickmark" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8.5l3.6 3.6L13.5 4.5" fill="none" stroke="#1d6a3e" stroke-width="2.2"/></svg>';
const CROSS = '<svg class="tickmark" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9m0-9l-9 9" fill="none" stroke="#b4301d" stroke-width="2.2"/></svg>';
function runChecks() {
  const t0 = performance.now();
  const invariants = runInvariants();
  const ms = performance.now() - t0;
  const ok = invariants.filter((c) => c.pass).length;
  const st = $('#status');
  st.dataset.state = ok === invariants.length ? 'ok' : 'bad';
  st.querySelector('span').textContent = `${ok}/${invariants.length} invariants hold · ${fmt(ms, 0)} ms`;
  $('#checks-stamp').innerHTML = `<span class="stamp ${ok === invariants.length ? 'ok' : ''}">${ok}/${invariants.length} hold</span>`;
  $('#checks').innerHTML = invariants.map((c) => `<li>${c.pass ? TICK : CROSS}<div><b style="font-weight:600">${esc(c.title)}</b><span class="m">${esc(c.detail)}</span></div><span class="v">${esc(c.shown)}</span></li>`).join('');
}

function drawLatency(r) {
  const w = 640, h = 240, m = { l: 48, r: 16, t: 28, b: 44 };
  const lat = r.latencies, lo = lat[0], hi = lat[Math.floor(lat.length * 0.995)] || lat.at(-1);
  const bins = 36, counts = new Array(bins).fill(0);
  for (const v of lat) counts[Math.min(bins - 1, Math.max(0, Math.floor(((v - lo) / (hi - lo || 1)) * bins)))]++;
  const cMax = Math.max(...counts);
  const bw = (w - m.l - m.r) / bins;
  const X = (v) => m.l + Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1))) * (w - m.l - m.r);
  let g = counts.map((c, k) => `<rect x="${m.l + k * bw + 1}" y="${h - m.b - (c / cMax) * (h - m.t - m.b)}" width="${bw - 2}" height="${(c / cMax) * (h - m.t - m.b)}" fill="var(--ink)" opacity=".8"/>`).join('');
  g += `<line class="axis" x1="${m.l}" x2="${w - m.r}" y1="${h - m.b}" y2="${h - m.b}"/>`;
  for (const [v, label, col, dx] of [[r.p50us, 'p50', 'var(--brass-ink)', 5], [r.p99us, 'p99', 'var(--vermilion)', 5]]) {
    g += `<line x1="${X(v)}" x2="${X(v)}" y1="18" y2="${h - m.b}" stroke="${col}" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${X(v) + (X(v) > w - 110 ? -dx : dx)}" text-anchor="${X(v) > w - 110 ? 'end' : 'start'}" y="14" style="fill:${col};font-weight:600">${label} ${fmt(v, 3)}</text>`;
  }
  for (let k = 0; k <= 4; k++) { const v = lo + ((hi - lo) * k) / 4; g += `<text x="${X(v)}" y="${h - m.b + 19}" text-anchor="middle">${fmt(v, 3)}</text>`; }
  g += `<text x="${m.l - 8}" y="${m.t + 4}" text-anchor="end">${cMax}</text><text x="${m.l - 8}" y="${h - m.b}" text-anchor="end">0</text><text x="${w - m.r}" y="${h - 8}" text-anchor="end">µs per bond · ${fmt(r.slice, 0)}-bond slices</text>`;
  $('#b-chart').innerHTML = g;
}
$('#b-run').addEventListener('click', () => {
  const btn = $('#b-run');
  btn.disabled = true; btn.textContent = 'Running…';
  setTimeout(() => {
    try {
      const r = runBenchmark(+$('#b-n').value);
      $('#b-kv').innerHTML = `
        <div><dt>Throughput</dt><dd>${fmt(r.perSecond / 1e6, 2)} M/s<small>${fmt(r.n, 0)} bonds in ${fmt(r.totalMs, 1)} ms</small></dd></div>
        <div><dt>Latency per bond</dt><dd>${fmt(r.p50us, 3)} µs<small>p50 · p99 ${fmt(r.p99us, 3)} µs · max ${fmt(r.maxus, 3)} µs</small></dd></div>
        <div><dt>Versus cash-flow list</dt><dd>${fmt(r.speedup, 1)}×<small>${fmt(r.referencePerSecond / 1000, 1)} k/s reference</small></dd></div>
        <div><dt>Max |Δ| vs reference</dt><dd>${r.maxAbsDiff.toExponential(1)}<small>over ${fmt(r.parityBonds, 0)} bonds, per 100 face</small></dd></div>
        <div style="grid-column:1/-1"><dt>Determinism</dt><dd class="hash ${r.deterministic ? 'pos' : 'neg'}">${r.hashA} = ${r.hashB}<small>${r.deterministic ? 'Two full runs produced bit-identical results' : 'MISMATCH between runs'}</small></dd></div>`;
      drawLatency(r);
    } finally { btn.disabled = false; btn.textContent = 'Run benchmark'; }
  }, 30);
});

/* ---------- tabs ---------- */
const tabs = [...document.querySelectorAll('[role=tab]')];
function selectTab(t, focus) {
  tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $('#' + x.getAttribute('aria-controls')).hidden = !on; });
  if (focus) t.focus();
  if (t.id === 't-curve') { renderCurveTable(); renderCurveTab(); }
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t));
  t.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length], true); }
  });
});

/* ---------- boot ---------- */
fromHash();
writeForm();
update();
runChecks();
$('#b-run').click();
