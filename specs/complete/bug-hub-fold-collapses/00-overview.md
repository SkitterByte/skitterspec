---
github_identifier: "#563"
github_url: "https://github.com/SkitterByte/skitterspec/issues/563"
---

# Bug: the hub flickers, folds In progress shut, and stops scrolling

> **Type:** Bug
> **Name:** bug-hub-fold-collapses
> **Author:** Reuben Greaves
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/563
> **Raised:** 2026-12-11
> **Area:** `packages/common/src/live.js`, `packages/common/src/hub/page.js`
> **Docs:** hub

## Symptom

Reported from the hub's Now place: "The hub is very 'flashy' presumably on
reads or polling but if I open the In progress on Now then within about 10
seconds the screen flickers and then the list collapses", and then, on an
opened item with the spec's page beneath it, "also not able to scroll this
screen".

## Root cause

The live client's `swap()` (`packages/common/src/live.js`) replaced the whole
`data-live="main"` section with a fresh copy whenever its HTML differed, on
every host event. Three effects:

- **The fold collapses.** Now draws In progress closed
  (`foldHtml(..., { open: false })`, `packages/common/src/hub/page.js`), so
  the fresh copy shut what the reader had opened.
- **The flicker.** The opened fold carries `open`, so `cur.outerHTML` never
  equalled the fresh copy and every event replaced `main`, including the
  spec page's `<iframe class="pv">`, which reloaded each time.
- **No scroll.** That iframe has `scrolling="no"` and gets its height only
  from `FIT_JS`, which attached a `load` listener to the frames present at
  page load. A swapped-in frame was never fitted, so it sat at its
  `min-height: 70vh` with its foot unreachable.

`POLL_JS` (Now's in-flight poll) had the same fold defect on `.nl`, and kept
a reference to a list the live client may already have replaced.

## Failing test (red)

`packages/common/test/specpage-live.test.js`, run with
`node --test packages/common/test/specpage-live.test.js`. Five tests, all red
against `main`:

- a fold the reader opened stays open, and an unchanged section is not redrawn
- a section that did change is swapped, keeping each fold as the reader left it
- a framed page is not reloaded when only the list beside it changed
- a frame swapped in after the page loaded is still fitted to its page
- the in-flight poll keeps the reader's folds, and reads the list afresh each time

```
✖ a fold the reader opened stays open, and an unchanged section is not redrawn
  AssertionError: nothing changed but the fold, so nothing is swapped
```

## Fix

- [x] `live.js`: carry each `<details>`' open state (by `data-fold`, else
      its summary text without numbers) onto the fresh copy before comparing
- [x] `live.js`: patch a section holding a frame child by child, and leave a
      frame showing the same `src` untouched
- [x] `page.js`: `foldHtml` stamps `data-fold="<key>"`; `POLL_JS` keeps folds
      and re-finds `.nl` each read; `FIT_JS` listens for `load` on the
      document (capture), and Now always carries it
- [x] Failing tests pass (GREEN); `pnpm build` and `pnpm test` green
- [x] `docs/hub.html` says folds and the framed page survive an update

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub Now: folds keep their state; the framed spec page is not reloaded by live updates and stays scrollable |
| Route/UI | update | live client (hub and spec page): `<details>` state survives a swap; a section holding a frame is patched in place |

## Changelog

- 2026-12-11 — Bug reproduced; failing tests added (red).
- 2026-12-11 — Scope widened on the reporter's second report (no scroll):
  same root cause, the swap re-created the fitted frame.
- 2026-12-11 — Fixed: folds carried across a swap, frames patched around,
  `FIT_JS` delegated; tests green.
- 2026-12-11 — Completed; fix done, tests green.
