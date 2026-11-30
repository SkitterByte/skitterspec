---
github_identifier: "#386"
github_url: "https://github.com/SkitterByte/skitterspec/issues/386"
---

# Bug: update check misses a lower-case .cmd shim on a case-sensitive filesystem

> **Type:** Bug
> **Name:** bug-updatecheck-cmd-case (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/386
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/assets/hooks/update-check.cjs, packages/common/test/env-updatecheck.test.js, .claude/hooks/update-check.cjs
> **Docs:** none: internal fix, no reader-visible behaviour changes

## Symptom

`release.js` stops at its Linux run of the suite: one test fails there and
passes on macOS.

```
not ok 3335 - a Windows .cmd shim is read through the node_modules beside it
  env-updatecheck.test.js:79  null !== '26.3.0'
```

Repro: `docker run --rm --init -v "$PWD":/app -w /app node:22 node --test packages/common/test/env-updatecheck.test.js`.

## Root cause

`installedVersion` in `packages/common/assets/hooks/update-check.cjs` builds
its candidates from `PATHEXT` exactly as written, so it looks for
`skitterspec.CMD`, while npm writes `skitterspec.cmd`. Windows matches the two
whatever the case, so real users were never affected. The test, which runs this
Windows branch on whatever filesystem it is on, finds nothing on a
case-sensitive one (Linux), and passes on macOS only because that filesystem
ignores case.

## Failing test (red)

`packages/common/test/env-updatecheck.test.js` — "a lower-case .cmd shim is
found when PATHEXT names it in upper case, on a case-sensitive filesystem". It
passes an injected filesystem that matches names exactly, so it fails on any
machine: `null !== '26.4.0'`.

## Fix

- [x] Try each `PATHEXT` extension as written and lower-cased
- [x] Failing test now passes (GREEN); `pnpm test` green on macOS, and
      `env-updatecheck.test.js` green in the Linux container
- [x] Relink the repo's `.claude/hooks/update-check.cjs` copy

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-11-30 — Bug reproduced; failing test added (red).
- 2026-11-30 — Fixed: extensions tried as written and lower-cased; test
  green. The full Linux suite run from this worktree also fails two
  docs-freshness tests, because the container cannot follow a worktree's
  `.git` file; `release.js` runs from the primary checkout, where they pass.
- 2026-11-30 — Completed; fix green, tests green.
