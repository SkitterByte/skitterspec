---
github_identifier: "#625"
github_url: "https://github.com/SkitterByte/skitterspec/issues/625"
---

# Sidecar watch: a sweep behind fs.watch

> **Type:** Chore
> **Name:** chore-sidecar-watch-sweep
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/625
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** `packages/common/src/env/serve.js` (`watchSidecars`), `packages/common/test/specpage-live.test.js`
> **Docs:** none: the page already promises live updates; this only makes the server keep that promise

## Summary

The live spec page updates within 15 seconds of any change to the spec's
review files, even when macOS drops or delays its file-watch events. The
flaky test that exposed this stops failing on a loaded machine.

## Problem

`watchSidecars` (`src/env/serve.js:1599`) is the only signal behind a spec
page's live updates while its event stream is connected. The client polls only
once the stream drops (`src/live.js`), so a file-watch event that never
arrives leaves the page showing old data until something else changes. On
2026-12-16, with the Mac's load average at about 35, `specpage-live.test.js:452`
failed 4 runs in 5, on `main` too. A probe saw no events at all within 1.65
seconds; at normal load the same probe got them in about 170 ms. Whether
macOS drops the events or only delays them was not settled, and with this
sweep it does not matter.

## Acceptance criteria

- A change to a spec's review files reaches its page within one sweep
  interval, even with no file-watch event (proven by a `watchSidecars` test
  whose injected `watchImpl` never fires)
- With nothing changed, the sweep stays silent, and another spec's files never
  trigger it (proven by a stays-silent test over several sweep intervals)
- The real-filesystem test passes under load (proven by 20 runs in a row of
  `node --test --test-name-pattern="sidecar of the spec" packages/common/test/specpage-live.test.js`
  while `yes > /dev/null` runs on every core)

## Decisions

1. **A sweep in `watchSidecars`, not a poll in the client.** The server stats
   the spec's `<spec>.*` files every `sweepMs` (default 15 s, the stream's
   keep-alive) and calls `onChange` when the newest mtime moved past what it
   last saw. Every caller gets it, and the page keeps one source of truth.
   Rejected: a poll in `live.js` while connected, which would refetch whole
   fragments on every page every few seconds.
2. **The sweep backs `fs.watch` up; it does not replace it.** At normal load
   `fs.watch` answers in about 170 ms, and the sweep catches only what it
   misses.
3. **Equal mtimes count as unchanged.** Comparing with `>` on the newest
   mtime keeps the sweep silent when nothing changed. A write within the
   filesystem's timestamp resolution of the last sweep can go unseen until the
   next write. That gap is acceptable because `fs.watch` still covers it.
4. **The real-filesystem test runs with a short `sweepMs`** and waits up to a
   bound for the event. It then tests the guarantee rather than how fast
   FSEvents is.

## Solution overview

`watchSidecars(dir, spec, onChange, { watchImpl, debounceMs, sweepMs = 15000 })`
records the newest mtime among `<spec>.*` at start. An unref'd interval
re-reads it each `sweepMs` and goes through the same debounce as a watch event
when the mtime has advanced. The returned stop clears both. A folder that
cannot be read still watches nothing, quietly, as today.

## Impact

_No external surface changes — internal refactor only._

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Sweep behind fs.watch, and a test that holds under load | ✅ | [01-sweep.md](01-sweep.md) |

## Open questions

- None

## Changelog

- 2026-12-16 — Spec created, a follow-up from bug-windows-ci-red (#624).
- 2026-12-16 — Phase 1 built: a watch event also records the mtime it
  saw, so the sweep never raises the same change twice.
- 2026-12-16 — Completed; all phases done, tests green.
