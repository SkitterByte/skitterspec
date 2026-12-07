---
github_identifier: "#473"
github_url: "https://github.com/SkitterByte/skitterspec/issues/473"
---

# The hub in its agreed design, on phone and desktop

> **Type:** Feature
> **Name:** feat-hub-restyle (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/473
> **Area:** packages/common/assets/hub/ (new), packages/common/src/hub/{page,server,data}.js, scripts/build-dist.js, docs/hub.html
> **Epic:** epic-hub
> **Waits on:** feat-hub-page
> **Docs:** hub

## Summary

The hub takes the design agreed after it was first built. It gains a desktop
layout beside the phone one, a shared stylesheet the spec page will also use,
and a clearer row: the kind of thing first, then the spec. Nothing it shows
or links to changes.

## Problem

`feat-hub-page` shipped a one-column page drawn from a first-pass mock-up. A
full design came back afterwards: a token set, one stylesheet, and phone and
desktop screens for every page in the epic. The three specs still to build
all draw on that stylesheet, so it has to land once, first, in one place.
On a desktop the built page is a phone column in the middle of a wide screen.

## Acceptance criteria

- The hub page links one stylesheet, served by the hub, and carries
  `class="hub"` on its body (proven by
  `node --test packages/common/test/hub-page.test.js`).
- At 760px and wider, By status shows the list beside a detail pane, and By
  project shows the matrix; below 760px each is one column (proven by
  `hub-style.test.js` reading the breakpoint from the stylesheet, and the
  phase 2 manual step).
- Every token is defined on bare `:root` before any theme block, and the
  neutrals and blue equal the review page's in both themes (proven by
  `hub-style.test.js`).
- A row leads with a tile naming its kind, and the Ready to start group is
  still present, closed, after Done today (proven by `hub-page.test.js`).
- The Day view shows its own read time, separate from the board's (proven by
  `hub-page.test.js`).
- The hub page still carries no script and still refuses every write (proven
  by `hub-page.test.js` and `hub-server.test.js`, unchanged).

## Decisions

1. **The design is `design/` in this folder**, copied from the handoff:
   `tokens.css`, `hub.css`, `HANDOFF.md` and the eight hub screens. The pages
   are drawings with invented data. Markup and class names are taken from
   them; they are never shipped.
2. **The stylesheet ships as an asset and is served, not inlined.**
   `packages/common/assets/hub/{tokens,hub}.css`, served at
   `/<token>/_hub.css` as one file. The spec page, on each project's review
   server, will need the same file, and an inlined copy per page would drift.
   Rejected: keeping the CSS string in `page.js`.
3. **The hub stays links only.** The desktop detail pane shows the selected
   row's detail and a link to its page. The pane's answer buttons and note
   field belong to `feat-hub-verdicts`, and are left out here.
4. **The detail pane is chosen by address** (`?row=<project>/<spec>`), so it
   works with no script. The first Needs you row is shown when none is named.
5. **One layout rule: one column below 760px.** This replaces layout choice 1
   in `feat-hub-page`'s phase 1 notes.
6. **Ready to start is kept**, closed, after Done today. The design does not
   draw it; the handoff says to keep it.
7. **The session badge slot is drawn but empty** until `feat-agent-names`
   fills it, so that spec changes data, not layout.
8. **No web fonts, icon library or emoji**, as the handoff's rules say.

## Solution overview

`build-dist.js` already copies `assets/`; the server reads the two files once
at start and serves them joined. `page.js` drops its CSS string, emits the
design's markup (`top`, `segs`, `group`, `row`, `tile`, `split`, the matrix)
and takes `row` from the route for the pane. `data.js` gains nothing but the
selected row lookup.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Asset | add | `assets/hub/tokens.css`, `assets/hub/hub.css` |
| Route | add | GET `/<token>/_hub.css` |
| Route/UI | update | hub page: design markup, desktop split and matrix, `?row=` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The stylesheet, served | ✅ | [01-stylesheet.md](01-stylesheet.md) |
| 2 | The hub in the design | 🔄 | [02-hub-markup.md](02-hub-markup.md) |

## Open questions

None.

## Changelog

- 2026-12-07 — Spec created from the design handoff.
- 2026-12-07 — Parked: phase 2 waits on the design's second look at the phone
  layout and the flow between pages. Where it was left is at the end of
  02-hub-markup.md.
- 2026-12-07 — Phase 2: parts of the drawings wait on data other specs bring
  (ages, session numbers, here-or-desk, the Day view's standup); each is
  listed with its owner in 02-hub-markup.md. The phone's bottom bar is not
  built. Decision 4 as built: a Needs you row opens the pane at every width.
