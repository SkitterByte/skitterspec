---
github_identifier: "#627"
github_url: "https://github.com/SkitterByte/skitterspec/issues/627"
---

# Bug: a re-armed review shows as already answered

> **Type:** Bug
> **Name:** bug-rearmed-review-shown-done (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/627
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** packages/common/src/env/turn.js, packages/common/src/cli.js (`review arm`)
> **Docs:** none: engine fix to how the thread derives a review item; no documented behaviour changes

## Symptom

From `feat-hub-agents-home` phase 2. The phase stopped at its manual steps, and
the page's Commit (verdict `commit`, code 653767, 14:41) committed its code.
Once the steps passed, `/spec-next` rendered the committing page, posted a turn
with a review item `{ phases: [2] }` and armed the gate for phase 2 (14:50).

The thread drew that item ticked, *"Phase 2, 3 files · commit · 14:41 UTC"*,
and said *"Nothing is waiting on you"*, with no verdict to press, while
`review gate` reported `armed`. The verdict buttons were only on `?tab=review`.

## Root cause

`itemDone` (`packages/common/src/env/turn.js`) counts a review item done once
any verdict is recorded after the item's `since`, and `deriveTurn` gives a
re-posted item the `since` of its first appearance (same id, `review-2`). So
the 14:41 Commit, made while the phase was stopped at its steps, answered the
review the gate armed at 14:50. The page draws the turn as posted, and the
skills post the turn before arming, so nothing re-derived it after the arming.

## Failing test (red)

`packages/common/test/turn.test.js`:

- `derive: a review armed again after its last verdict is asked again, not done`.
  It asserts that a review item whose gate was armed after its last verdict is
  `current`. Red before the fix: `the gate owes a verdict newer than the last one`.
- `cli: arming re-opens a posted review that an earlier verdict had answered`.
  It runs post, then a verdict, then arm, the order the skills use.

Run: `node --test packages/common/test/turn.test.js`

## Fix

- [x] `turnContext` reads the review gate. `itemDone` keeps a review item open
      when the gate is armed for one of its phases later than its last verdict
- [x] `refreshTurn` re-derives a posted turn's states and keeps its number,
      time and each item's `since`. `review arm` runs it, so the arming
      re-opens the review on the page
- [x] Stays-silent tests: a re-post after the verdict (gate disarmed, armed
      earlier or unreadable) keeps the review done, and arming with no turn
      writes none
- [x] Failing tests pass (GREEN); `pnpm test` shows no regressions

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env review arm` re-derives the posted turn |
| Business rule | update | a review item is done only if no arming of its phase is newer than its last verdict |

## Changelog

- 2026-12-16 — Bug reproduced; failing test added (red).
- 2026-12-16 — Fixed: the gate's arming re-opens a review an earlier verdict answered, and `review arm` refreshes the posted turn; tests green.
- 2026-12-16 — Follow-up surfaced: at a manual-steps stop whose steps need the commit first, the thread showed the steps and no Commit. The skill rule is to list no such steps yet. The page's Commit is not an item, so the thread had nothing to offer. Not in scope here.
- 2026-12-16 — Completed; fix green. The suite's one failure, `specpage-live.test.js`'s sidecar-watcher test, fails the same way on `main`.
