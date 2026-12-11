---
github_identifier: "#564"
github_url: "https://github.com/SkitterByte/skitterspec/issues/564"
---

# Bug: Copy buttons vanish after a live update

> **Type:** Bug
> **Name:** bug-live-swap-hides-copy (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/564
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/live.js, packages/common/src/env/specpage.js, packages/common/src/hub/page.js
> **Docs:** none: Copy already reads as always there; this makes it so after a live update

## Symptom

From #564: "The spec page draws every script block's Copy button hidden and
reveals them once, at page load (specpage.js, the data-copy loop; review
page.html does the same for #manual-steps). When the page changes in place (a
turn posted, a re-render), live.js swaps in fresh markup for
data-live="main", whose Copy buttons arrive hidden, and nothing reveals them
again. A reload brings them back until the next swap." Seen 2026-12-11 on
`feat-hosted-hub-relay-reach-the`'s Steps.

Repro: open a spec page's Steps tab, let any change to the spec raise an
event, and the Copy buttons on the steps disappear.

## Root cause

The Copy script in `packages/common/src/env/specpage.js` (`COPY_SCRIPT`) and
the hub's `COPY_JS` in `packages/common/src/hub/page.js` reveal and wire
`[data-copy]` buttons once, over `document`, at load. `swap()` →
`patch()` in `packages/common/src/live.js` replaces a section with freshly
imported markup, where the buttons are drawn `hidden` again with no click
handler, and nothing tells the page's script that new markup arrived. The
spec page's Paste, drafts and message blanks are wired the same way and are
lost the same way. The hub also carries Copy's script only when the page it
first drew had a Copy button, so a swap that brings one onto such a page has
no script to reveal it.

The review page (`assets/review/page.html`) has no live client, so its
`#manual-steps` buttons are unaffected.

## Failing test (red)

In `packages/common/test/specpage-live.test.js`, run with
`node --test packages/common/test/specpage-live.test.js`:

- `the spec page reveals and wires the Copy buttons a live swap brings in`
- `the hub reveals the Copy buttons a live swap brings in`

Each runs the page's Copy script beside the live client in the fake DOM,
swaps in fresh markup with hidden Copy buttons, and expects them shown (and
on the spec page, wired for a click).

```
✖ the spec page reveals and wires the Copy buttons a live swap brings in
  AssertionError [ERR_ASSERTION]: a swapped-in Copy button is shown
✖ the hub reveals the Copy buttons a live swap brings in
  AssertionError [ERR_ASSERTION]: a swapped-in Copy button is shown
```

## Fix

- [x] `live.js` announces each node it puts on the page (a replaced section,
      a merged-in child) as a `live:swap` event on `document`, with the node
      as its `detail`
- [x] The spec page's script wires a root (Copy, Paste, drafts, blanks), at
      load over `document` and on every `live:swap` over the new node; the
      hub's `COPY_JS` does the same for Copy
- [x] The hub carries Copy's script on every page, since a swap can bring a
      command onto a page drawn without one
- [x] Failing tests now pass (GREEN); `pnpm build && pnpm test` green

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | spec page and hub: Copy (and the spec page's Paste, drafts, blanks) work after a live update |

## Changelog

- 2026-12-11 — Bug reproduced from #564; failing tests added (red).
- 2026-12-11 — Fixed: `live.js` announces swapped-in nodes and both pages
  re-wire them; the hub always carries Copy's script; tests green.
- 2026-12-11 — Completed; fix in, failing tests green, suite green.
