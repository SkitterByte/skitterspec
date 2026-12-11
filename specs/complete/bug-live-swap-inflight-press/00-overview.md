---
github_identifier: "#562"
github_url: "https://github.com/SkitterByte/skitterspec/issues/562"
---

# Bug: a live swap hands back pressable verdict buttons mid-press

> **Type:** Bug
> **Name:** bug-live-swap-inflight-press (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/562
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/live.js
> **Docs:** none: the hub page already says a section in use is never replaced; this makes a press in flight count as in use

## Symptom

On the hub's agent page for `feat-agent-inbox`, the operator pressed
**Commit** on a phase review. In their words: the page "pressed commit and it
let me press it again - and the commit continue before they finally
dissapeared". Only one verdict was sent and claimed, so nothing went wrong
that time. But the page offered a second press, and a second press from a
redrawn bar carries a fresh `passId`, so the dedupe of spent pass ids would
not catch it.

Repro: open an agent page whose spec has a review waiting, press **Commit**,
and let a host event arrive before the 303 lands. The press itself raises one,
because it writes the review store.

## Root cause

`busy()` in `packages/common/src/live.js` treats a `data-live` section as in
use only when it holds the focus or a field differs from what was drawn. A
press marks its form `data-sent` and disables the form's buttons (the agent
page's `SENDING_JS`), and a disabled button gives the focus up. So the section
reads as idle, `swap()` replaces it whole with the freshly read page, and the
verdict bar comes back with enabled buttons and no `data-sent` mark until the
navigation lands.

## Failing test (red)

`a section with a press in flight is not swapped back to live buttons` in
`packages/common/test/specpage-live.test.js`, run with
`node --test packages/common/test/specpage-live.test.js`. A section holding a
form marked `data-sent`, with its button disabled, must survive a live
refresh as the same node.

```
✖ a section with a press in flight is not swapped back to live buttons
  AssertionError [ERR_ASSERTION]: the section with the press in flight is the same node
```

## Fix

- [x] `busy()` counts a section holding a `[data-sent]` form as in use, so it
      is merged (new needs added beside it) rather than replaced
- [x] Failing test now passes (GREEN); `pnpm build && pnpm test` green
- [x] None

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub and spec page live client: a press in flight is never swapped |

## Changelog

- 2026-12-11 — Bug reproduced; failing test added (red). Surfaced while
  reviewing `feat-agent-inbox` phase 2 from the hub.
- 2026-12-11 — Fixed: `busy()` treats a press in flight as in use; test green.
- 2026-12-11 — Completed; fix in, failing test green, suite green.
