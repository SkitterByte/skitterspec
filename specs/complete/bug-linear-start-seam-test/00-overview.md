---
github_identifier: "#408"
github_url: "https://github.com/SkitterByte/skitterspec/issues/408"
---

# Bug: a parked linear test blocks every release

> **Type:** Bug
> **Name:** bug-linear-start-seam-test (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/408
> **Author:** Reuben Greaves
> **Raised:** 2026-12-01
> **Area:** packages/linear/test/assets.test.js
> **Severity:** 3 - Medium
> **Docs:** none: a test in a parked package, no reader-visible behaviour

## Summary

A stale assertion in the parked linear package's tests fails the release
tool's Linux suite, so no package can be released. The assertion is brought
in line with the prose it reads.

## Symptom

`node scripts/release.js skitterspec,skitterspec-github,skitterspec-azure-boards minor --yes`
stops at its Docker step with nothing committed or tagged:

```
not ok 4453 - the start fragment says why it is not the refresh /spec-next runs
  location: '/app/packages/linear/test/assets.test.js:331:1'
  error: 'names the mode the old reasoning held in'
```

`pnpm test` is green on the same tree.

## Root cause

`9e55c005` (`feat-spec-start-always-builds`) rewrote
`packages/linear/assets/seams/spec-tracker-start.md`, correctly: `/spec-start`
now always carries on into `/spec-next`, so the old `checkout` versus
`worktree` distinction no longer explains why the start push is not a
duplicate. The test at `packages/linear/test/assets.test.js:331` still asserts
the words `checkout` and `worktree`. `packages/linear` is parked, so
`pnpm test` (`scripts/run-tests.js`) skips it and the drift went unseen; the
release tool's Docker gate runs a bare `node --test`, which does not skip it.

## Failing test (red)

`the start fragment says why it is not the refresh /spec-next runs`, in
`packages/linear/test/assets.test.js`. Run:
`node --test packages/linear/test/assets.test.js` — 110 pass, 1 fail,
`names the mode the old reasoning held in`.

## Fix

- [x] Assert the reasoning the seam now gives: the old argument holds when
      `/spec-next` follows immediately, and fails for a run that stops without
      building; the push still carries the assignee
- [x] Failing test now passes (GREEN); run `pnpm build`, `pnpm test` and
      `node --test packages/linear/test/` — no regressions
- [x] None

## Impact

_No external surface changes — a test only._

## Changelog

- 2026-12-01 — Bug reproduced; the failing test already exists (red).
- 2026-12-01 — Fixed: the assertion reads the seam's current reasoning; test green, and the release tool's Docker suite passes.
- 2026-12-01 — Completed; fix done, tests green.
