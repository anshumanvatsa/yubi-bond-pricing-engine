# Product

## Register
product

## What it is
Yubi Bond Desk: a deterministic, high-throughput fixed-income pricing engine (Yubi Engineering Campus Challenge, Problem 1: High-Precision Bond Pricing Engine) with a browser workstation on top. The engine prices bonds from term-sheet conventions: day-count fractions, coupon schedules, accrued interest, yield to price and price to yield, duration, convexity, DV01, and price elasticity to yield. The UI is the evaluator's and trader's window onto the engine.

## Users
Yubi engineering reviewers (defense session), and fixed-income desk users (traders, ops) who need to price a bond from a term sheet and trust every number back to its cash flows.

## Task and frequency
Enter a term sheet (or load a preset), see clean price, dirty price, accrued, yield, risk, and the full cash-flow schedule; solve yield from price; shock yield and see price move; run a batch benchmark showing throughput and determinism. Repeated, scan-heavy, number-dense work.

## Constraints
- Engine is zero-dependency JavaScript, shared by browser UI and Node tests, so UI numbers equal tested numbers.
- Never invent market data, customers or benchmarks. Demo bonds are labelled synthetic. Benchmarks are measured live in the browser.
- One-command run (`make run` or `docker run`), pinned reproducible build.

## Anti-references
Generic dark-mode fintech with neon accents; hero-metric tiles; decorative charts; Bloomberg-terminal costume.
