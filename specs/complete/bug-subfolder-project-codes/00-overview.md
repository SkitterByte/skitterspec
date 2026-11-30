---
github_identifier: "#390"
github_url: "https://github.com/SkitterByte/skitterspec/issues/390"
---

# Bug: the code lookup misses projects in a subfolder of their repo

> **Type:** Bug
> **Name:** bug-subfolder-project-codes (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/390
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/src/cli.js, packages/common/test/env-code.test.js
> **Docs:** none: no reader-visible behaviour changes; reference.html already says "other skitterspec projects on this machine"

## Symptom

The release run for `skitterspec@25.1.0` (with `-github@5.1.0` and
`-azure-boards@5.1.0`) failed in release.yml's Windows job, which runs
`pnpm test:nested`. Nothing was staged on npm:

```
✖ the machine-wide lookup lists another repo per product, and a derived code skips theirs
  'ACM hi' !== 'ACE hi'
✖ bare spec-env code shows the derived code, each product, and flags a shared code
  actual [] · expected [['beta','SVC',true]]
```

Reproduced on the Mac: `SKITTERSPEC_TEST_PREFIX=Web node --test
packages/common/test/env-code.test.js`. Windows is not the cause; the nested
layout is.

## Root cause

`otherProjectCodes` (`packages/common/src/cli.js`, from `feat-product-colours`,
and `otherProjectColours` before it) resolved each folder a session ran in to
its **git root** (`gitRepoOf`) and looked for the skitterspec manifest and
`env.config.json` there. A project in a subfolder of its repo
(`feat-subfolder-project`) keeps both in the subfolder, so it was skipped, and
its code could be handed out again.

## Failing test (red)

`the machine-wide lookup finds a project that sits in a subfolder of its repo`
in `packages/common/test/env-code.test.js`: another project at `Web/` holding
ACM must be listed, and this `acme` must move on to ACE. Red before the fix:
`others` was `[]`. Run with
`node --test packages/common/test/env-code.test.js`; the two nested failures
reproduce with `SKITTERSPEC_TEST_PREFIX=Web`.

## Fix

- [x] Resolve each known folder to its project folder in the primary checkout
      (`primaryAnchor`), not its git root, and compare against this project's
      own folder
- [x] Failing test now passes (GREEN); `pnpm test` and `pnpm test:nested`
      green
- [x] None further. Blind spot, named in the code: a session launched at the
      repo root above a subfolder project finds no project marker, so that
      session alone does not list it

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-11-30 — Bug reproduced from the failed 25.1.0 release run; failing
  test added (red).
- 2026-11-30 — Fixed: the lookup anchors on each project folder; test green,
  `pnpm test` and `pnpm test:nested` green. Release follows as 25.1.1 /
  5.1.1 / 5.1.1; the unstaged 25.1.0 / 5.1.0 tags stay as history.
- 2026-11-30 — Completed; fix done, tests green.
