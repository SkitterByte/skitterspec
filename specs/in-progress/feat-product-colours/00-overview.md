---
github_identifier: "#387"
github_url: "https://github.com/SkitterByte/skitterspec/issues/387"
---

# A square per product in session titles

> **Type:** Feature
> **Name:** feat-product-colours (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/387
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/src/env/colour.js, packages/common/src/env/title.js, packages/common/src/cli.js, packages/common/src/products.js, packages/common/assets/commands/spec-colour.md, docs/reference.html
> **Docs:** reference

## Summary

In a repo with several products (`specs/.core/products.json`), each product
gets a coloured square of its own in session titles, so the phone's session
list shows which product a session is working in, not only which repo.

## Problem

Session titles lead with one square per project (`feat-session-title-idle`
decision 11). A repo holding several products shares that one square across
all of them, so a session in the `tendering` product and one in `ereqs` look
the same in the session list, though each product has its own specs, backlog
and releases. Surfaced as a follow-up when `feat-session-title-idle`
completed.

## Acceptance criteria

- In a repo with two products, a session in a spec of each product shows a
  different square, with nothing set up.
- A session in no spec shows the default product's square.
- A repo without `products.json` keeps exactly the square it has today, and
  a repo that adds `products.json` keeps its pinned square for the default
  product.
- No product shares a square with another product or another project on this
  machine until all eight are taken; a product's square is pinned on first
  use and never moves.
- `/spec-colour 🟩` sets the square of the product the session is showing;
  `/spec-colour 🟩 --product <key>` sets another's; `--unset` works the same
  way. The title changes on that same prompt.
- A bare `/spec-colour` lists this repo's products and their squares, then
  the other projects (and their products) on this machine.
- A malformed `products.json` falls back to the repo's single square, saying
  nothing in the title.

## Decisions

1. **The square follows the spec's product; outside a spec, the default
   product's.** A spec's product is the folder it sits in (`productOf`), and
   `defaultProduct` is required with two or more products, so there is always
   an answer. Rejected: the product by the session's working folder, which
   most sessions (started at the repo root) never set; and a separate repo
   square, which spends one more of eight squares on no product.
2. **Every product is a holder in the machine-wide picker.** The picker of
   `feat-session-title-idle` decision 13 counts each product of every repo as
   its own holder, so a repo with three products uses three squares and none
   clashes with another project. Rejected: distinct only within the repo,
   which brings back the cross-project clash decision 13 removed.
3. **`/spec-colour` acts on the session's product; `--product <key>` names
   another.** Same for `spec-env colour`. An unknown key is refused, naming
   the products. Rejected: always requiring `--product`, which makes the
   common case (fix the square I am looking at) longer.
4. **The default product keeps `local.json` `colour`; the others go under
   `colours: { "<key>": "<square>" }`.** A repo that adopts products keeps the
   square it already pinned, and a repo without products reads and writes
   exactly what it does today. Rejected: moving everything under `colours`,
   which would need a migration and re-pick a square that was pinned.
5. **A non-default product's automatic square hashes `<project>/<key>`.** The
   default product hashes the project name, as today, so its square does not
   move. The picker then steps past squares already held, as before.
6. **Other repos are listed per product.** `otherProjectColours` expands a
   repo with products into one `<project>/<key>` entry per product, each
   with its own pinned or automatic square.
7. **Cannot tell routes to today's square.** A malformed `products.json`, a
   spec whose product cannot be matched, or an unreadable `local.json` gives
   the repo's single square (`.claude/rules/negative-checks.md` rule 4), and
   nothing is written over.
8. **`session.colour: false` is unchanged.** A title still ends
   `· <project>`; naming the product there is out of scope.

## Solution overview

`env/colour.js` takes an optional product: `colourFor`/`ensureColour`/
`writeColour` read and write `colour` for the default product (or no
products) and `colours.<key>` otherwise, and `autoColour` hashes
`<project>/<key>` for a non-default product. `specEnvTitle` resolves the
session spec's product (else the default product) and passes it through.
`otherProjectColours` yields one entry per product. `spec-env colour` and
`/spec-colour` gain `--product <key>`; the title hook's `colourCommand`
parses it too, so the change still shows on the same prompt.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| State file | update | `.spec-env/local.json` gains `colours: { <key>: <square> }` |
| CLI command | update | `spec-env colour [square] [--unset] [--product <key>]`; bare lists products |
| Command | update | `/spec-colour … --product <key>` |
| Service | update | `spec-env title` picks the square by the spec's product |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Titles show the product's square | ⬜ | [01-product-square.md](01-product-square.md) |
| 2 | `/spec-colour` per product | ⬜ | [02-colour-command.md](02-colour-command.md) |

## Open questions

- None.

## Changelog

- 2026-11-30 — Spec created, from the follow-up `feat-session-title-idle`
  recorded at completion.
- 2026-11-30 — Linked to GitHub at /spec-start (#387); /spec had skipped its
  linking step.
