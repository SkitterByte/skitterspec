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
> **Docs:** hub

## Symptom

On a Review item, when the hub's own card offers Commit / Commit & Continue,
the spec page framed beneath it has its Commit buttons hidden. With a long
diff the card is a screen or more above where the reader is, so at the foot
of the page they see only Request changes and Discuss: "you're not giving me
a review page with a commit option on it!"

## Root cause

`itemHtml` sets `hideCommit` whenever the card offers verdicts
(`packages/common/src/hub/page.js:477`) and marks the frame
`data-hide-commit` (`:482`); `FIT_JS` (`:549`) then injects
`#verdict .v-commit{display:none!important}` into the framed page. Offering
Commit "once" put it only where the reader is not.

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

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub Review item: framed page keeps Commit / Commit & Continue |

## Changelog

- 2026-12-18 — Bug reproduced; failing test added (red).
- 2026-12-18 — Fixed: the framed page keeps its Commit beside the card's; test green.
