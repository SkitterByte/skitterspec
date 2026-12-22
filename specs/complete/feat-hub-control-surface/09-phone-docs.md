---
github_issue_id: "#667"
---

# Phase 9 — Phone pass and docs ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done · phone check deferred

**Goal:** every view works at 375px as the `P-*` boards show, and the docs
describe the new hub. Proven by the phone cases in `hub-views.test.js` and
`node scripts/docs-freshness.js impact` reporting nothing for this branch.

Reference: `design/P-Needs.dc.html`, `P-Item`, `P-Steps`, `P-Review`,
`P-Running`, `P-Day`.

## Tasks

- [x] Phone layouts: Needs you is the queue, then the open item full screen
      with a way back; Running is one card per agent; steps are one per
      screen with their result box; tap targets at least 44px; no sideways
      scroll except wide tables in their own scroll box.
- [x] Phone cases in `hub-views.test.js`: each view's markup carries the
      phone classes and no fixed width over 375px.
- [x] Update `docs/hub.html` (the page, views, strip, keyboard, idea
      capture, stop cause; remove what no longer exists), `docs/review.html`
      (the new layout), and the hub wording in `docs/runbook.html` (the five
      groups, rings, cards) to the new names. Run
      `node scripts/docs-freshness.js verify hub review runbook`.
- [x] `pnpm build && pnpm test` green.

## Self-checks

- [x] The docs-freshness impact report names no page for this branch.

  ```sh
  node scripts/docs-freshness.js impact
  ```

  - Expect: prints `nothing to flag`

## Manual steps

- [ ] Open the hub on your phone and clear one need end to end.
  - Where: your phone, at the hub's tailnet address
  - Why a person: a real device and thumb; tests only read markup
  - Result: what didn't fit or didn't work, or "fine"
