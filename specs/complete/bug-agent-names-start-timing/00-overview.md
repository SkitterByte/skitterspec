---
github_identifier: "#639"
github_url: "https://github.com/SkitterByte/skitterspec/issues/639"
---

# Bug: the agent-names start test fails under a loaded suite

> **Type:** Bug
> **Name:** bug-agent-names-start-timing (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/639
> **Author:** Reuben Greaves
> **Raised:** 2026-12-17
> **Area:** packages/common/test/agent-names-start.test.js
> **Docs:** none: a test-only change, no reader-visible behaviour

## Symptom

`the hook returns at once on a start, and the engine names the session
behind it` failed on each of three full `pnpm test` runs on 2026-12-17
(992ms, 1240ms and 1130ms against its 900ms limit). Run on its own, it
passes.

```
AssertionError [ERR_ASSERTION]: the hook took 1040ms; it must not wait on the engine
```

## Root cause

The test checks "the hook does not wait on the engine" with a stopwatch
(`packages/common/test/agent-names-start.test.js:73`). It times the whole
`spawnSync` of the hook against 900ms, while the fake engine finishes after
1000ms. Most of that time is the hook's own node cold start. When the
machine is loaded, the start alone passes 900ms, so a hook that did not wait
reads as one that did.

## Failing test (red)

The same test, run under CPU load (two busy `node` loops per core, 18 cores),
failed 1 run in 3:

```
node --test --test-name-pattern="returns at once" packages/common/test/agent-names-start.test.js
✖ ... the hook took 1040ms; it must not wait on the engine
```

## Fix

- [x] Assert the positive signal instead of a time. The fake engine writes its marker after 4s, and the test checks that the marker is not yet there when the hook returns. A hook that waited would find it written on any machine
- [x] Green 5 of 5 runs under the same load. A mutation that makes the hook wait (`spawnSync`) fails it; run `pnpm build` and `pnpm test`
- [x] None

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-17 — Bug reproduced under CPU load (1 failure in 3). Surfaced as a
  follow-up of bug-reviewer-cache-non-reading.
- 2026-12-17 — Fixed: the test asserts that the engine had not finished when
  the hook returned, instead of a 900ms stopwatch. It is green 5 of 5 under
  load, and a waiting hook still fails it.
- 2026-12-17 — Completed; fix done, test green.
