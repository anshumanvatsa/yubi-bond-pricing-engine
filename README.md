# Bond Desk — High-Precision Bond Pricing Engine

A deterministic, zero-dependency fixed-income pricing engine built with modern JavaScript (ES modules) and paired with an interactive browser workstation (**Bond Desk**) that runs the exact same engine code verified by the test suite.

Developed for **Problem 1: High-Precision Bond Pricing Engine** of the Yubi Engineering Campus Challenge.

**Live Demo:** [bond-desk-five.vercel.app](https://bond-desk-five.vercel.app)

---

## Why This Project Exists

A fixed-rate bond is a loan made to a company or government: it pays periodic interest (coupons) on scheduled dates and returns the principal at maturity. The central pricing question is: **what is that stream of future cash flows worth today?**

Because market interest rates move continuously, a bond's fair value moves inversely with expected yields—and the sensitivity of that price move depends on coupon rate, maturity, payment frequency, and day-count rules. **Bond Desk** computes those prices, risk metrics, and cash-flow schedules deterministically to sub-`1e-10` precision, provides an interactive desk UI for live inspection and yield-shock analysis, and scales to millions of bonds per second via an `O(1)` zero-allocation batch engine.

---

## Key Capabilities

### 1. Core Pricing Engine (`src/`)
- **Bidirectional Solving:** Prices fixed-rate bonds from yield (`Yield → Price`) and solves implied yield to maturity from a clean price (`Price → Yield`) using bracketed Brent's method (`src/numerics.js`) over the exact same pricing function, ensuring exact round-trip inversion.
- **Full Risk & Return Metrics:** Computes clean price, accrued interest, dirty price, Macaulay duration, modified duration, convexity, DV01, price elasticity to yield, current yield, total settlement cash due, and optional yield-to-call / yield-to-worst.
- **Day-Count Conventions:** Supports `30/360` (US / NASD with February end-of-month rules), `30E/360` (Eurobond), `ACT/360`, `ACT/365F`, and `ACT/ACT` (ICMA period-based).
- **Timezone-Proof Calendar Math:** Uses proleptic Gregorian integer day numbers and packed civil dates (`y*512 + m*32 + d`) with zero `Date` object allocations on the hot path (`src/dates.js`).
- **High-Throughput Batch Engine:** Structure-of-Arrays (`Int32Array`, `Float64Array`, `Uint8Array`) batch pricer (`src/fast.js`) that prices bonds in `O(1)` time per bond without constructing cash-flow schedules.
- **Zero-Curve & Z-Spread Pricing:** Continuously compounded zero-rate curve with linear interpolation / flat extrapolation and a Brent-based Z-spread solver (`src/curve.js`).
- **50-Digit Exact Reference Oracle:** Fixed-point `BigInt` pricer (`10^50` scale in `src/reference.js`) used as ground truth to bound floating-point accuracy.

### 2. Interactive Bond Desk UI (`web/`)
Every number displayed in the browser is calculated live by importing `/src/index.js` directly—nothing is mocked or precomputed:
- **Pricer Tab:**
  - Editable bond term sheet (settlement, maturity, coupon, frequency `1/2/3/4/6/12`, day count, redemption, face amount, and optional call date/price) plus 7 synthetic demonstration presets.
  - Ruled result ledger with live updates and URL-hash state persistence.
  - **Interactive Price–Yield Curve:** Drag the yield-shock marker (or step with keyboard arrow keys) to compare full repricing against linear duration and duration + convexity approximations.
  - **Shock Ladder & Cash-Flow Audit:** Parallel yield-move table (`-200 bp` to `+200 bp`) and a sortable cash-flow schedule whose discounted present-value sum is reconciled directly against the closed-form price.
- **Curve & Spread Tab:**
  - Editable zero curve with live zero-rate and discount-factor plotting, curve-discounted cash-flow breakdown, and a bidirectional market-price ↔ Z-spread solver.
- **Proof & Benchmark Tab:**
  - Runs the multi-million-bond throughput benchmark (with slice latency distribution and deterministic FNV-1a result hash) and all 8 self-checking mathematical invariants directly inside your browser.

---

## Quick Start

Requires **Node.js >= 20** with **no external npm dependencies** to install.

```bash
# Run tests, price the sample book, run the benchmark, and start the UI on http://localhost:8080
npm run demo
```

### Available Commands

| Command | Description |
|---|---|
| `npm start` | Serves the Bond Desk UI on `PORT` (default `8080`) |
| `npm test` | Runs the automated test suite (`node --test tests/`) |
| `npm run evaluate` | Prices `data/sample-bonds.json` via CLI |
| `npm run bench [N]` | Benchmarks `N` seeded bonds (default `1,000,000`), checking latency, determinism hash, and reference parity |
| `npm run demo` | Runs tests, sample evaluation, benchmark, and starts the server |

> **Windows Note (Node 24+):** If `node --test tests/` fails to resolve the directory on Windows, run the test files explicitly:
> ```powershell
> node --test tests/batch-curve.test.js tests/dates-daycount.test.js tests/invariants.test.js tests/pricing.test.js
> ```

### Custom Book Evaluation (CLI)

You can evaluate your own JSON bond book in table or CSV format:

```bash
node scripts/evaluate.js data/sample-bonds.json --csv
```

Input format is a JSON array of objects:

```json
[
  {
    "id": "SYN-10Y-SEMI",
    "settle": "2025-03-12",
    "maturity": "2035-02-15",
    "coupon": 0.071,
    "freq": 2,
    "basis": "30/360",
    "redemption": 100,
    "yield": 0.0725
  }
]
```

- `coupon` and `yield` are decimals (`0.071` = `7.10%`).
- Dates use `YYYY-MM-DD`.
- `basis` is one of `30/360`, `30E/360`, `ACT/360`, `ACT/365F`, `ACT/ACT`.
- Provide either `yield` (to compute prices) or `price` (clean price per 100 face to solve implied yield). `redemption` defaults to `100`.

### Docker (Configured, Optional)

A pinned Alpine Node image (`node:22.12.0-alpine3.21`) is provided via `Dockerfile`, `docker-compose.yml`, and `Makefile`:

```bash
make run
# or:
docker compose up --build
```

*(Note: Local Node execution is the primary tested path; the Docker configuration is included for containerized reproducibility.)*

---

## Architecture

```text
src/
├── dates.js        # Proleptic Gregorian integer day numbers & packed civil dates (no Date objects)
├── daycount.js     # 30/360 US (with Feb EOM rules), 30E/360, ACT/360, ACT/365F, ACT/ACT ICMA
├── numerics.js     # Neumaier compensated summation, bracketed Brent solver, mulberry32 PRNG
├── bond.js         # Normalization, O(1) schedule structure, closed-form pricing, cash flows, risk, shock ladder
├── curve.js        # Continuously compounded zero-curve interpolation & Z-spread solver
├── fast.js         # Zero-allocation Structure-of-Arrays O(1) batch pricer
├── reference.js    # 50-digit BigInt fixed-point reference pricer
├── invariants.js   # 8 live self-checks shared between the test suite and the UI
├── bench.js        # Seeded synthetic book generator, FNV-1a determinism hash & latency profiler
└── index.js        # Unified public ES module barrel

web/
├── index.html      # Three-tab Bond Desk workstation (Pricer, Curve & Spread, Proof & Benchmark)
├── app.js          # Interactive UI logic calling /src/index.js directly
└── styles.css      # Engraved bond-certificate desk theme

scripts/
├── serve.js        # Zero-dependency Node HTTP static server
├── build.js        # Static bundle builder for hosting (outputs public/)
├── evaluate.js     # CLI book evaluator (table / --csv)
└── bench.js        # CLI benchmark runner

tests/
├── pricing.test.js
├── dates-daycount.test.js
├── batch-curve.test.js
└── invariants.test.js

data/
└── sample-bonds.json
```

### Pricing Execution Flow

1. **`normalize()`** validates term-sheet inputs (settlement before maturity, valid frequency in `{1, 2, 3, 4, 6, 12}`, non-negative coupon, positive face and redemption, valid day-count basis).
2. **`structure()`** locates the previous and next coupon dates (`prev <= settle < next`) and remaining coupon count `n` in `O(1)` via month arithmetic anchored backward from maturity (preserving month-end alignment).
3. **`periodMetrics()`** computes accrued days `A`, accrual period length `E`, days to next coupon `DSC`, and discount period length `W`.
4. **Closed-Form Pricing (`dirtyAt`)**:
   - For `n > 1` remaining coupons, with periodic yield `i = y / f`, remaining fraction `w = DSC / W`, coupon `C = 100 * coupon / f`, and redemption `R`:
     $$\text{dirty} = (1 + i)^{1 - w} \cdot \left(C \cdot \frac{1 - (1 + i)^{-n}}{i} + R \cdot (1 + i)^{-n}\right)$$
     Evaluated via `Math.log1p` and `Math.expm1` for numerical stability near `i = 0`.
   - For the final coupon period (`n = 1`), standard street simple interest is used:
     $$\text{dirty} = \frac{R + C}{1 + w \cdot i}$$
   - Clean price subtracts accrued interest: $\text{clean} = \text{dirty} - C \cdot \frac{A}{E}$.
5. **Audit & Risk (`analyse`)** sums discounted cash flows, Macaulay/modified duration, and convexity using Neumaier compensated summation (`Sum`) so rounding error stays independent of schedule length.

---

## Verification, Invariants & Benchmarks

### Automated Tests (`33` Passing)
All `33` unit, edge-case, property, and invariant tests cover:
- Published Excel `PRICE()` (`94.63436162` to 8 decimals) and `YIELD()` parity
- Month-end maturities, 31st-day maturities, February 29 leap dates, final-period simple interest, zero coupons, zero/negative yields, and 100-year monthly schedules
- `1,000`-bond randomized yield → price → yield round-trip (`<= 1e-12`)
- `20,000`-bond parity between the `O(1)` batch pricer and the cash-flow reference pricer (`<= 1e-9`)
- Analytic duration, convexity, and DV01 vs. central finite-difference bumps

### 8 Live Invariants (`src/invariants.js`)
Executed both in `tests/invariants.test.js` and live in the browser header / Proof tab:
1. Matches the published spreadsheet `PRICE()` reference example (`<= 5e-9`)
2. Par bond (`coupon = yield` on a coupon date) prices at `100` (`<= 1e-10`)
3. Yield → price → yield round-trips over 400 seeded random bonds (`<= 1e-11`)
4. Price is strictly decreasing in yield across 321 points from `-2%` to `30%` (`0` violations)
5. Sum of discounted cash flows equals the closed-form price across 200 bonds (`<= 1e-10`)
6. Agrees with 50-digit `BigInt` exact arithmetic across 60 coupon-date bonds (`<= 1e-10`)
7. Analytic modified duration matches central-difference bump at `±0.1 bp` (`<= 1e-7`)
8. `O(1)` batch pricer matches cash-flow pricer across 3,000 random bonds (`<= 1e-9`)

### Benchmark Snapshot (`npm run bench`)
Observed on `1,000,000` seeded bonds (Node `v24.14.1`, all 5 day counts, maturities 30 days to 30 years, frequencies `1/2/4/12`):
- **Throughput:** `1,338,448 bonds/s` (`747.1 ms` total; up to ~3M bonds/s on higher-clock desktop CPUs)
- **Per-Bond Latency:** `p50 0.76 µs`, `p99 1.034 µs`
- **Speedup vs. Cash-Flow List Pricer:** `26.53x` faster
- **Max Parity Difference (`4,000` bonds):** `1.14e-13`
- **Determinism:** Identical FNV-1a checksum (`2a1e83a0`) across repeated runs

---

## Conventions & Explicit Limits

- **ACT/360 and ACT/365F Discount Exponent:** `accrued` uses the fixed-year period denominator (`360/f` or `365/f`), while the discount exponent `w = DSC / W` uses the actual coupon period length `W = next - prev`. This keeps a par bond priced at exactly `100` on coupon dates and differs slightly from spreadsheet `PRICE()` for those two conventions.
- **Schedule Scope:** Assumes regular, equal coupon schedules anchored backward from maturity with month-end alignment enabled by default. Odd first/last coupon stubs, holiday calendars, ex-coupon periods, floating-rate notes, and amortising bonds are outside scope.
- **Quotes & Precision:** Prices are quoted per `100` of face value using IEEE-754 double precision with Neumaier compensated summation (`< 1e-10` parity against 50-digit `BigInt` arithmetic).
- **Synthetic Data:** All sample bonds in `data/sample-bonds.json`, UI presets, and the default zero curve are synthetic demonstration inputs—no real market data or securities are used.

---

## License

MIT
