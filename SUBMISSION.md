**Submission Header:** Problem 1 – High-Precision Bond Pricing Engine
**Candidate Name:** Priyesh Kumar Jha
**Institution & Roll Identifier:** VIT | [ROLL NUMBER]
**GitHub Repository Link:** [REPO URL]
**Target Commit Hash:** [SHA]

## 1. Problem Definition
Price fixed-rate bonds deterministically from term-sheet conventions: day counts, coupon schedules, accrued interest, clean and dirty price, yield in both directions, and price sensitivity. It must be exact enough to audit, fast enough for a book, and correct on out-of-sample bonds.

## 2. Solution Approach with usecase
1. A desk user enters a term sheet and a yield, or a price.
2. The engine returns clean, accrued, dirty, risk and a full cash-flow audit; the UI re-prices live.
3. Dragging a yield shock compares full repricing with duration and convexity estimates.
4. A book of bonds is priced through an O(1) path whose output provably equals the audit path.

Trade-offs: closed form over summing cash flows for speed (kept the list pricer as oracle); Brent over Newton because it is bracketed and cannot diverge; doubles plus compensated summation over decimals, with a BigInt reference to bound the error; zero dependencies so the container build cannot fail.

## 3. User Interface Design
Operate-mode workstation. Term sheet on the left; one ruled result ledger; price-yield curve with a draggable, keyboard-operable shock; shock ladder; sortable cash-flow table. Tabs for curve pricing and a live proof page (benchmark plus invariants). State is in the URL hash.

## 4. System Architecture & Technical Approach
For n coupons left, f per year, i = y/f, w = fraction of the current period remaining, coupon C, redemption R:
dirty = (1+i)^(1−w) · (C · (1−(1+i)^−n)/i + R · (1+i)^−n), computed with log1p/expm1 to stay stable near i = 0. One remaining payment uses simple interest: (R+C)/(1+w·i). Accrued = C·A/E. Modified duration, convexity, DV01 come from the cash-flow rows with Neumaier summation. The batch path derives n, previous and next coupon from month arithmetic on integer day numbers, so it never builds a schedule.

## 5. Invariants, Concurrency & Edge Conditions
- Par bond prices at 100 on a coupon date; price strictly decreasing and convex in yield; yield→price→yield within 1e-11.
- Σ PV of rows equals the closed form (1e-10); batch equals reference (1e-9, observed 1e-13); 50-digit BigInt parity (1e-10).
- Analytic duration and convexity match finite differences.
- Pure functions, no shared mutable state: results are order-independent and bit-identical across runs.
- Edges tested: month-end maturities, 31st-day maturities, February 29, final coupon period, zero coupon, zero and negative yield, 100-year monthly bond, invalid dates, frequencies, prices and yields.

## 6. Empirical Benchmarks & Performance Metrics
Node 26 on a Windows laptop, 1,000,000 seeded bonds (all five day counts, frequencies 1/2/4/12, 30 days to 30 years): about 3.0 M bonds/s, p50 0.32 µs and p99 0.38 µs per bond (2,000-bond slices), 29× faster than the cash-flow pricer, max difference 1.1e-13, identical result hashes on repeated runs. Reproduce with `npm run bench`; the UI runs the same code. The spreadsheet PRICE example (94.63436162) is reproduced to 1e-9.

## 7. Trade-Off Analysis & Scalability Limits
Speed costs generality: the O(1) path assumes regular, equal coupons, so odd stubs, calendars and amortisers need the list pricer. ACT/360 and ACT/365F deviate slightly from spreadsheet PRICE by design (par on coupon dates). At 10× volume the cost is memory bandwidth for the arrays (about 60 bytes a bond), not arithmetic; the fix is chunked processing across worker threads or WASM SIMD, as the data is already structure-of-arrays. Yield solving is about 10 evaluations per bond.

## 8. AI Assistance Audit Log (Mandatory)
Tools: Claude (Anthropic) via Claude Code for code, tests and UI.
Flawed output 1: the AI used a fixed-year period length (360/f) for the discount exponent under ACT/360 and ACT/365F. On a coupon date the exponent became 1.011, so a par bond priced below 100. My par-bond invariant caught it. Diagnosis: accrual and discounting need different period lengths; fixed-year length belongs to accrual only. Fix: a separate W (actual period days) for the exponent.
Flawed output 2: the final-period convexity expression was algebraically garbled. Finite-difference tests flagged it; replaced with the derivative of CF/(1+w·i): 2·(w/f)²/(1+w·i)².
Flawed output 3: a test asserted that a tiny price has no finite yield; accrued interest keeps dirty price positive, so the claim was wrong. The test was removed.
