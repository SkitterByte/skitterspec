---
github_identifier: "#624"
github_url: "https://github.com/SkitterByte/skitterspec/issues/624"
---

# Bug: Windows CI red on the 25.8.0 release

> **Type:** Bug
> **Name:** bug-windows-ci-red
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/624
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** `packages/common/src/env/manual.js`, `src/env/steps.js`, `assets/hooks/agent-beat.cjs`, `src/eval/transcript.js`, five tests
> **Docs:** none: line-ending and path-separator fixes, no reader-visible behaviour a page describes

## Symptom

The `windows (node 24)` job failed on the `skitterspec@25.8.0` and `5.7.0`
release pushes with 21 tests red, so the release's `stage` job was skipped and
nothing was published. 15 of the failures are on manual steps: the spec page
showed no steps, and every press answered 422 "this step is done, or no longer
open". `test (node 24)` on Linux also failed once, on
`runSession stays out of the way of a session that finishes`.

## Root cause

GitHub's Windows runners check files out with CRLF (`core.autocrlf=true`). The
fixtures commit a spec and read it back from a worktree, so the phase files
arrive with CRLF. `manualSteps`, `guide` and `openSteps` in
`src/env/manual.js`, and `tickPassedSteps` and `applySteps` in `src/env/steps.js`,
read the phase with `readFileSync` and split it on `\n`. That leaves a `\r` on
every line, so no line is recognised as a step. The same happens to any Windows
user whose git converts line endings. The other six failures are Windows path
handling:

- `agent-beat.cjs` `activityOf`: `path.relative` returns `\` on Windows, so the
  hub showed `src\hub\page.js`.
- `eval/transcript.js` `inside()`: it matched only `path.sep`.
- Test-only:
  - `relay-local` built its expectation with `path.join` where the code uses
    `path.resolve`, which adds a drive letter.
  - `review-grant` asserted a POSIX file mode.
  - `sandbox` `procStart` relied on the host platform.
  - `sandbox` `host start` hit EPERM on `rmSync`.
  - `eval-run` watched `__dirname`, whose newest file is always old, so
    idle fired whenever the first poll beat the child's exit (Linux).

## Failing test (red)

`packages/common/test/manual-steps.test.js`: "a phase checked out with CRLF
line endings has the same steps as with LF". It checks that `manualSteps`,
`guide` and `openSteps` give the same answer for a CRLF copy of a phase as for
the LF original. Run it with `node --test packages/common/test/manual-steps.test.js`.

```
✖ a phase checked out with CRLF line endings has the same steps as with LF
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
```

The same 15 CI failures also reproduce on macOS when the engine's own suites
are run under `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf
GIT_CONFIG_VALUE_0=true`.

## Fix

- [x] Add `readPhaseText` (LF-normalised read) in `manual.js`, and use it at
      every phase-file read in `manual.js` and `steps.js`
- [x] `activityOf` joins the relative path with `/`; `inside()` accepts `/`
      as well as `path.sep`
- [x] Fix the tests: `path.resolve` in relay-local, mode check skipped on
      win32, explicit `platform: 'linux'` in procStart, `rmSync` retries,
      an unwritten `watchDir` in eval-run
- [x] Failing test passes; `pnpm build` and `pnpm test` pass: 6437 tests,
      0 failed (after `pnpm relink` for the hook copy)
- [ ] Windows CI green on the branch's landing push, then re-cut the release
      (deferred: it can only happen after the land)

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-16 — Bug reproduced; failing test added (red).
- 2026-12-16 — Fixed: phase files read LF-normalised, Windows separators
  handled, five tests corrected; suite green on macOS.
- 2026-12-16 — Course correction: raising `idleMs` did not fix eval-run
  (`__dirname` is always idle); it now watches a folder nothing writes.
- 2026-12-16 — Completed; fix done, tests green apart from a macOS
  `fs.watch` flake in specpage-live that also fails on main under load.
  Deferred: Windows CI on the landing push, and re-cutting the release.
- 2026-12-16 — Follow-up surfaced: specpage-live's sidecar test fails on
  macOS under heavy load, also on main (FSEvents drops or delays
  events); not in scope here.
