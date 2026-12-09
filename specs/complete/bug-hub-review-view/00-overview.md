---
github_identifier: "#510"
github_url: "https://github.com/SkitterByte/skitterspec/issues/510"
---

# Bug: the hub's review view is confusing on a phone

> **Type:** Bug
> **Name:** bug-hub-review-view (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/510
> **Area:** packages/common/src/env/nextaction.js, packages/common/src/env/inflight.js, packages/common/src/hub/page.js, docs/hub.html
> **Docs:** hub

## Symptom

Seen 2026-12-09 on Android Chrome over the tailnet hub, opening
`bug-steps-not-needs-you` from Now. The reader called it "flaky: it says
nothing open, shows a commit at the top and then shows the review
underneath". There were four defects:

1. The row read "Review: Phase 0 of 0 is built and waits for your verdict."
   The spec has no phase files.
2. The card heading "Nothing is open on its page" sat above a Commit button.
   It means no notes are open, but it reads as "nothing needs you".
3. Commit was offered twice: once on the hub card, and again in the framed
   page's own "Your verdict" bar.
4. The framed page scrolled on its own. The card stayed put while the frame
   sat in the middle of the diff, which looked like the page had broken.

## Root cause

1. `nextAction` (`src/env/nextaction.js`) builds its progress as
   `phase ${min(done + 1, n)} of ${n}`, which gives "phase 0 of 0" when there
   are no phase files, and `sentenceOf` repeats it.
2. `verdictsHtml` (`src/hub/page.js`) titles the card after the reason the
   card exists (no open notes) instead of what it asks for.
3. `itemHtml` frames the whole page, verdict bar included, below a card that
   already offers the committing verdicts.
4. The `<iframe class="pv">` has a fixed `min-height: 70vh` and scrolls
   itself, inside a hub page that also scrolls.

## Failing test (red)

`packages/common/test/hub-review-view.test.js`, one test per defect plus a
stays-silent test for 1 and 3. Run it with
`node --test packages/common/test/hub-review-view.test.js`. Four tests were
red before the fix, for example:

```
✖ 1. a spec with no phase files never reads "phase 0 of 0"
✖ 2. the verdict card says it waits for a verdict, not that nothing is open
✖ 3. when the card offers verdicts, the framed page is told to hide its own Commit
✖ 4. the frame is sized to its page, so only the hub page scrolls
```

## Fix

- [x] Progress for a spec with no phase files is "one pass", and the sentence
      says "The work is built and waits for your verdict."
- [x] Retitle the card "Waiting for your verdict", with "No notes are open on
      its page." as its detail.
- [x] Where the card offers verdicts, the frame carries `data-hide-commit`, and
      the hub's script hides the page's `.v-commit` buttons. Request changes
      and Discuss stay: the card offers neither, and the page is where notes
      are made.
- [x] The frame is `scrolling="no"` and `data-fit`. A page-level script sizes
      it to its document's height on load and on resize. The frame is the
      hub's own proxy, so it is same-origin. A frame that cannot be read is
      left as it was.
- [x] Failing tests now pass; `pnpm test` with no regressions.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub item view: card title, one Commit, frame fit to content |
| CLI command | update | `status --board`: phaseless spec reads "one pass", not "phase 0 of 0" |

## Changelog

- 2026-12-09 — Bug reproduced; failing tests added (red).
- 2026-12-09 — Defect 3 narrowed: only the page's Commit buttons are hidden.
  The card offers only the committing verdicts, so hiding the whole bar
  would have lost Request changes and Discuss.
- 2026-12-09 — Fixed: all four; tests green.
- 2026-12-09 — Completed; fix done, tests green. reference.html re-read and stamped.
