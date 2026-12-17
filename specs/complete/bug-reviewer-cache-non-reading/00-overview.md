---
github_identifier: "#637"
github_url: "https://github.com/SkitterByte/skitterspec/issues/637"
---

# Bug: the reviewer cache serves an outcome that read nothing

> **Type:** Bug
> **Name:** bug-reviewer-cache-non-reading (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/637
> **Author:** Reuben Greaves
> **Raised:** 2026-12-17
> **Area:** packages/common/src/env/reviewers.js, packages/common/test/env-reviewers.test.js
> **Docs:** none: the cache's re-run rule is not described on any docs page

## Symptom

A render with `--run-reviewers` writes every reviewer's outcome to
`.spec-env/reviews/<spec>.checks.json`, keyed on the diff hash. On the next
render of the same diff the cache is served whatever those outcomes were. This
includes `missing` (the engine has no adapter of that name), `failed` and
`timeout`.

Seen on 2026-12-17 in feat-hub-run-controls. The installed 25.9.0 engine
recorded the `claude` reviewer as `missing`. The repo's engine, which has
that adapter, then rendered the same diff and read the cache. Its auto gate
reported `not-run` until the checks file was deleted by hand.

## Root cause

`cachedReviewerRun` (`packages/common/src/env/reviewers.js:523`) honours the
cache whenever `cacheHit` (`:500`) matches the spec and the diff hash, and
never looks at what the cached outcomes say. An outcome that is not a
reading of the diff is cached exactly as a reading is, so it stands in for
the review on every later render of that diff.

## Failing test (red)

`packages/common/test/env-reviewers.test.js`:
`cache: a <missing|failed|timeout> outcome on the same diff is run again, not served`.
It runs `cachedReviewerRun` twice on the same files, and the first run
records the non-reading outcome. The test asserts that the second run calls
the reviewer and is not served from the cache. A stays-silent case asserts
that a `clean` or `findings` reading is still served.

```
node --test packages/common/test/env-reviewers.test.js
✖ cache: a missing outcome on the same diff is run again, not served
    actual: [],
    expected: [ 'clean' ],
```

## Fix

- [x] Honour a cache hit only when every cached outcome is a reading (`findings` or `clean`); otherwise run the reviewers again
- [x] Failing test now passes (GREEN); run `pnpm build` and `pnpm test` and confirm no regressions
- [x] None

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-17 — Bug reproduced; failing test added (red). Surfaced as a
  follow-up of feat-hub-run-controls.
- 2026-12-17 — Fixed: a cache hit is honoured only when every cached outcome
  is a reading, so any missing/failed/timeout re-runs the reviewers; test
  green. The whole set re-runs rather than just the one reviewer: a review
  spent again costs less than a run told it was never reviewed.
- 2026-12-17 — Completed; fix done, the failing test green.
