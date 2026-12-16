---
github_identifier: "#629"
github_url: "https://github.com/SkitterByte/skitterspec/issues/629"
---

# Bug: the thread shows manual steps before the Commit they need

> **Type:** Bug
> **Name:** bug-steps-before-their-commit (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/629
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** packages/common/assets/skills/spec-next/SKILL.md, packages/common/assets/skills/spec-diff/turn.md
> **Docs:** none: workflow rule for agents; review.html's sentence on the turn still holds, and was re-read and stamped

## Symptom

`feat-hub-agents-home` phase 2 stopped at manual steps that needed the code
committed and put live before they could be done. The turn posted at that stop
held the steps, so the spec page's thread showed step 1 (restart the hub) with
Done and *It didn't work*. There was no Commit, and the reader asked "what's to
commit?". The operator's rule: if we can't do the steps until the commit, we
shouldn't show the steps.

## Root cause

`spec-next` says steps that need an action first are not listed yet. But its
paragraph for a served page, *the stop waits on the steps as well: post your
turn first, its items the open steps*, doesn't tell the two cases apart.
`turn.md` said the same: a manual stop's Commit *"is not an item, and the turn
holds the steps alone"*. Following both put steps on the thread that couldn't
be done, with nothing asking for the Commit they waited on.

## Failing test (red)

`packages/common/test/assets-turn.test.js` ›
`a stop whose steps need the commit first posts the review, not the steps`.
It asserts that `spec-next` posts no step item and one review item for the code
built so far when the steps need an action first, and that `turn.md` says the
same and no longer says the turn holds the steps alone. Red before the fix.

`packages/common/test/turn.test.js` ›
`derive: steps posted after the code's review stay later until its verdict`
proves that the engine already supports the order. Its review item is
current, its steps later, and after the Commit the steps are current. That
needs `bug-rearmed-review-shown-done` (on `main`).

Run: `node --test packages/common/test/assets-turn.test.js packages/common/test/turn.test.js`

## Fix

- [x] `spec-next`: steps that need an action first are not posted either. The
      turn holds one review item for the code built so far, and the steps join
      it after the action. The served-page paragraph applies once the steps can
      be done as things stand
- [x] `turn.md`: the same rule, in place of "the turn holds the steps alone"
- [x] Failing test GREEN; `pnpm test` shows no regressions

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Skill/rule | update | `spec-next` manual steps, `spec-diff/turn.md`: no step item before its commit |

## Changelog

- 2026-12-16 — Bug reproduced; failing test added (red).
- 2026-12-16 — Fixed: a stop whose steps need the commit first posts the code's review, and the steps follow it; tests green.
- 2026-12-16 — Completed; fix green, full suite green.
