---
github_issue_id: "#635"
---

# Phase 3 — One verdict per pass, and the eval re-scored ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** an open review's thread offers no verdict buttons and links to the
review, and a scripted run scores 0 off-hub links.

## Tasks

- [x] Offer only Request changes on the thread for a review item; its
      committing chips are the review page's (`env/specpage.js` `threadVerdicts`)
- [x] Refuse a committing chip POSTed for a review item with "<verdict> is on
      the review page"; a typed reply still goes through as `discuss`
- [x] Count a double verdict only where the thread offers a committing chip
      (`eval/surfaces.js`, asking the engine's `threadVerdicts`)
- [x] Cover it in `spec-thread.test.js` and `eval-surfaces.test.js`, which
      scores the 2026-12-15 store as 0 double-verdict now
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [x] Score a scripted run on real claude
  - Where: any terminal
  - Why a person: a real scripted run costs tokens, so it runs only when asked (`feat-run-evals` decision 7)

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/hub-is-the-door && node packages/skitterspec/bin/skitterspec.js eval run two-green-phases
  ```

  - Result: PASS, with `engine: this one, …`, `surfaces: 0 off-hub` and 1 or more hub links

  ```result
  eval run: two-green-phases — PASS
    stops: 1 — 0 avoidable · 1 needed · 0 unclassed · phases done: 2
    surfaces: 0 off-hub · 5 hub
    engine: this one, 65 calls
  ```
