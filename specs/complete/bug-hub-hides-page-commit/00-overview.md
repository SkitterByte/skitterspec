---
github_identifier: "#646"
github_url: "https://github.com/SkitterByte/skitterspec/issues/646"
---

# Bug: the hub hides the framed page's Commit

> **Type:** Bug
> **Name:** bug-hub-hides-page-commit
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/646
> **Author:** Reuben Greaves
> **Raised:** 2026-12-18
> **Area:** packages/common/src/hub/page.js, docs/hub.html
> **Docs:** hub, review, reference

## Symptom

On a Review item, when the hub's own card offers Commit / Commit & Continue,
the spec page framed beneath it has its Commit buttons hidden. With a long
diff the card is a screen or more above where the reader is, so at the foot
of the page they see only Request changes and Discuss: "you're not giving me
a review page with a commit option on it!"

A second shape, seen on 2026-12-18: every review now posts a turn, so the
hub frames the spec's **thread**, whose card offers no verdicts and whose
reply box offers only Request changes. Commit sat behind "Open the changes".

## Root cause

`itemHtml` sets `hideCommit` whenever the card offers verdicts
(`packages/common/src/hub/page.js:477`) and marks the frame
`data-hide-commit` (`:482`); `FIT_JS` (`:549`) then injects
`#verdict .v-commit{display:none!important}` into the framed page. Offering
Commit "once" put it only where the reader is not. The thread had the same
rule on purpose: `threadVerdicts` dropped every committing chip
(`packages/common/src/env/specpage.js:1037`) and the reply route refused one
(`packages/common/src/env/serve.js:722`), feat-hub-is-the-door decision 6,
"one surface per pass".

## Failing test (red)

`packages/common/test/hub-review-view.test.js` test 3 now asserts the frame
carries no `data-hide-commit` and `FIT_JS` hides no `.v-commit`.
`node --test packages/common/test/hub-review-view.test.js`:

```
AssertionError [ERR_ASSERTION]: The input was expected to not match the regular expression /data-hide-commit/.
```

## Fix

- [x] Drop `hideCommit`, the `data-hide-commit` attribute and the style
      injection in `FIT_JS`; the page keeps its own Commit beside the card's
- [x] Failing test now passes (GREEN); `pnpm test` green
- [x] `docs/hub.html`: the page beneath keeps its Commit buttons
- [x] The thread offers the review page's own verdicts, Commit included, and
      its reply route holds a committing chip as the page's own pass
- [x] Retire the eval's double-verdict count, which scored exactly this as a
      fault; `docs/review.html` and `docs/reference.html` follow

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub Review item: framed page keeps Commit / Commit & Continue |
| Route/UI | update | spec thread reply box: Commit / Commit & Continue chips; `POST <spec>/reply` accepts them |
| CLI command | update | `eval sessions`: no double-verdict count |

## Changelog

- 2026-12-18 — Bug reproduced; failing test added (red).
- 2026-12-18 — Fixed: the framed page keeps its Commit beside the card's; test green.
- 2026-12-18 — The thread gets Commit too, at the reader's ask. This reverses
  feat-hub-is-the-door decision 6 ("one surface per pass"): the engine still
  claims one pass, whichever screen sent it. The eval's double-verdict count
  measured that decision and is retired with it.
- 2026-12-18 — Completed; fix and thread fix done, tests green.
