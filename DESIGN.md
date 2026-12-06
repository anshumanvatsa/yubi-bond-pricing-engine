---
name: Bond Desk
mode: operate
---

# Design system: Bond Desk

World: an engraved bond certificate seen on a desk. Pale celadon stock, bottle-green ink, brass for series and selection, vermilion reserved for stamps, breaches and negative moves. Built code-led; recorded from the shipped CSS in `web/styles.css`.

## Tokens
- Ground `#e8eee3` (stock), deeper stock `#dde6d7` (term sheet rail), panel `#f6f8f1`, field `#fbfcf8`.
- Ink `#0e2a21`; secondary `#3f5a4e`; tertiary `#4b6358` (4.5:1 on panel and deep stock).
- Header band `#0f2a22` with a 3px brass rule. Brass `#a67a17` (text variant `#7a5708`), vermilion `#b4301d`, verdigris `#1d6a3e`.
- Hairlines `rgba(14,42,33,.16)`, strong `.34`.

## Type
- Titles and labels: Iowan Old Style / Palatino stack, all-small-caps, tracked 0.06 to 0.12em, lining figures.
- Figures and UI: Bahnschrift / Segoe UI Variable / system-ui with tabular lining numerals everywhere numbers align.
- Sizes: ledger lead 32px, secondary 22px, table body 14px, labels 14px small caps. Not self-hosted: system stacks, so the serif differs per OS (known gap).

## Components
- Plate: panel with hairline border and a double-rule inset (engraved frame), 4px radius.
- Ledger: ruled cells, no tiles; label above figure; changed values flash a brass underline once.
- Curve plate: guilloche wave field (opacity .16), ink price curve, dashed duration tangent, brass convexity parabola, shaded gain, draggable red marker (role=slider, arrow keys 1bp, shift 10bp).
- Tables: sticky small-caps headers, sortable cash-flow columns with a drawn triangle, PV weight bars, sticky total row.
- Stamp: vermilion or verdigris rotated double-rule label for invariants and errors.
- Buttons: ink fill, 3px radius, scale(.97) on press; focus ring brass 2px.

## Motion
Tab rise 280ms ease-out, value tick 700ms, hover only under `(hover: hover)`. All disabled by `prefers-reduced-motion`.

## Layout
Left term-sheet rail 308px, work area fluid. Under 1180px the rail stacks; under 760px results come first with a jump link to the form.
