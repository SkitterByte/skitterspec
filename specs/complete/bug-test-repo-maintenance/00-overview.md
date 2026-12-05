---
github_identifier: "#452"
github_url: "https://github.com/SkitterByte/skitterspec/issues/452"
---

# Bug: test repos start background git maintenance

> **Type:** Bug
> **Name:** bug-test-repo-maintenance
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/452
> **Author:** Reuben Greaves
> **Raised:** 2026-12-05
> **Area:** packages/common/test/helpers/repo.js
> **Docs:** none: test-fixture fix, no reader-visible behaviour

## Symptom

`cli-spec-env-stage.test.js:222` ("an unreadable git yields null, never an
empty owned set") fails now and then on CI, and failed the
`skitterspec-azure-boards@5.4.3` release run (47507043913):

```
Error: EISDIR: illegal operation on a directory, open '/tmp/skitterspec-stage-YetNH8/.git'
    at .../cli-spec-env-stage.test.js:236:8
```

Line 235 deletes `.git` and line 236 writes a gitfile in its place, and
between the two `.git` became a directory again.

## Root cause

Every `git commit` starts `git maintenance run --auto --quiet --detach`
(confirmed with `GIT_TRACE=1` on git 2.54). The test repos are built by
`makeRepo` (`packages/common/test/helpers/repo.js:36`), which commits, and the
stage test commits again in `addSpec`. The detached process outlives the
commit and writes under `.git` (its lock and logs) after the test has removed
the directory, which recreates it. That only happens when the timing lines up,
which is why it shows up on CI and only sometimes.

## Failing test (red)

`packages/common/test/helpers-repo.test.js`, "a test repo starts no
background maintenance". It asserts `makeRepo` sets `maintenance.auto=false`
and `gc.auto=0` in the repo's own config.

```
ℹ fail 1
  Error: Command failed: git -C … config --local --get maintenance.auto
```

## Fix

- [x] `makeRepo` sets `maintenance.auto false` and `gc.auto 0` before its first commit
- [x] Failing test passes; `pnpm test` is green
- [x] None

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-05 — Bug reproduced; failing test added (red).
- 2026-12-05 — Fixed: makeRepo turns off auto maintenance and gc; test green, `pnpm test` green.
- 2026-12-05 — Completed; fix done, tests green.
