---
github_identifier: "#560"
github_url: "https://github.com/SkitterByte/skitterspec/issues/560"
---

# Bug: the CodeRabbit "not installed" test runs the real `cr`

> **Type:** Bug
> **Name:** bug-coderabbit-real-cr (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/test/env-reviewers-coderabbit.test.js
> **Docs:** none: a test-only change, no reader-visible behaviour

## Symptom

`stays silent: \`cr\` not installed is that reviewer's outcome, not a crash`
fails under the full suite with `AssertionError: timeout`, and passes alone.
It failed `release.js` twice on 2026-12-11. It was taken for a load flake.

## Root cause

The test calls `runReviewer` with the bundled adapter and no `spawnFn`, so
`packages/common/src/env/reviewers.js:294` runs `/bin/sh -c 'cr …'` with the
inherited PATH. On a machine with the CodeRabbit CLI installed
(`~/.local/bin/cr`), the test runs the real tool against a temp directory. That
took 6.5s alone and passed the 10s reviewer timeout under the full suite's
load. The test assumes `cr` is missing, and nothing makes it so.

## Failing test (red)

Same test, `packages/common/test/env-reviewers-coderabbit.test.js`. A `cr`
that sleeps 30s is put first on PATH, standing in for any installed one, and
the reviewer timeout is 5s. Run with
`node --test packages/common/test/env-reviewers-coderabbit.test.js`. Red:

```
✖ stays silent: `cr` not installed is that reviewer's outcome, not a crash (5005.292042ms)
```

## Fix

- [x] The test spawns through a `spawnFn` whose PATH leaves out every directory
      holding a `cr` (`withoutCr`), so "not installed" holds on any machine
- [x] Failing test now passes (GREEN); `pnpm test` green with the real `cr` on
      PATH: 6,065 passed, 2 skipped, 0 failed
- [x] None further

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-11 — Bug reproduced; failing test added (red).
- 2026-12-11 — Fixed: the test hides any `cr` on PATH; test green.
- 2026-12-11 — Completed; fix done, tests green.
