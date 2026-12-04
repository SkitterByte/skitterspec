---
github_identifier: "#451"
github_url: "https://github.com/SkitterByte/skitterspec/issues/451"
---

# Bug: spec headers read null on CRLF files

> **Type:** Bug
> **Name:** bug-crlf-header-block
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/451
> **Author:** Reuben Greaves
> **Raised:** 2026-12-04
> **Area:** packages/common/src/env/resume.js, packages/sync-core/src/header.js
> **Docs:** none: restores header reading on CRLF checkouts; no documented behaviour changes

## Symptom

Windows CI on `main` is red (run 47355578980):
`cli-epic-last-completed.test.js:103` expects a bare `epic status` to name
`epic-x` after a member lands, and gets `null`.

The CI runner's git has `core.autocrlf=true`, so the test repo's worktrees
are checked out with CRLF line endings. Reproduced on macOS with:

```
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=true \
  node --test packages/common/test/cli-epic-last-completed.test.js
```

Two tests fail. The same is true for anyone on Windows with autocrlf on:
`Epic:`, `Waits on:`, `Run:`, `Blocked on:`, `Gating:` and the rest read as absent.

## Root cause

`bug-header-block-readers` (`08cf1185`, unreleased) moved every header reader
onto a line walk, `headerLines`, which splits on `'\n'` alone
(`packages/common/src/env/resume.js:39`, and its twin
`packages/sync-core/src/header.js:20`). Each line keeps its trailing `\r`,
and the readers' `(.*)$` cannot match across it, because `.` does not match
`\r` and there is no `m` flag any more. The old whole-text regexes used the
`m` flag, where `$` matches before `\r`, so they were CRLF-safe.

## Failing test (red)

`packages/common/test/header-block-readers.test.js`, "a CRLF header block
is read by every reader". It gives every reader the same header block with
LF and with CRLF endings, and expects the same answers.
`node --test packages/common/test/header-block-readers.test.js`:

```
ℹ fail 1
    actual: null,
    expected: 'epic-a',
```

## Fix

- [x] Split on `/\r?\n/` in both `headerLines` copies
- [x] Failing test passes, along with `cli-epic-last-completed` under autocrlf; `pnpm test` is green
- [x] None

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-04 — Bug reproduced; failing test added (red).
- 2026-12-04 — Fixed: both header walks split on `\r?\n`; test green, and
  `pnpm test` is green (5315 pass).
- 2026-12-04 — Completed; fix done, tests green.
