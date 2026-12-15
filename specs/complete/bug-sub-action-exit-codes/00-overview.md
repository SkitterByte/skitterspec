---
github_identifier: "#613"
github_url: "https://github.com/SkitterByte/skitterspec/issues/613"
---

# Bug: three spec-env verbs exit 0 on an action they do not have

> **Type:** Bug
> **Name:** bug-sub-action-exit-codes
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/613
> **Author:** Reuben Greaves
> **Raised:** 2026-12-15
> **Area:** `packages/common/src/cli.js` (`specEnvMain`, `specEnvHotfix`, `specEnvDev`)
> **Docs:** none: no page describes the exit code of a mistyped action

## Symptom

`bug-auto-run-rough-edges` made an unknown `spec-env` verb exit 1, because a
self-check with `Expect: exit 0` had passed on a verb that does not exist.
Three verbs that dispatch their own actions still have the same hole:

```
$ skitterspec spec-env hotfix lnad; echo $?
Usage: skitterspec spec-env hotfix land [spec] …
0
$ skitterspec spec-env dev bogus; echo $?
Usage: skitterspec spec-env dev <up|down> [spec] [--plan]
0
$ skitterspec spec-env main bogus; echo $?
spec-env main: unknown action "bogus" — one of check, allow, status.
0
```

That follow-up named `live`, `run` and `review`. Those already exit 1: `run`
refuses an unknown action by name, and a stray word after `live` or `review`
is read as a spec name that is then not found.

## Root cause

Each of the three ends its action dispatch with a fallback that writes to
stdout and returns without setting an exit code: `specEnvMain`'s last
statement, and the `action !== 'land'` and `action !== 'up' && … 'down'`
branches of `specEnvHotfix` and `specEnvDev` (`packages/common/src/cli.js`).
The last two cannot tell a missing action from a wrong one.

## Failing test (red)

`packages/common/test/sub-action-exit-codes.test.js`. Run with
`node --test packages/common/test/sub-action-exit-codes.test.js`. Red before
the fix:

```
✖ spec-env dev: an unknown action exits 1 and names it on stderr
✖ spec-env hotfix: an unknown action exits 1 and names it on stderr
✖ spec-env main: an unknown action exits 1 and names it on stderr
```

## Fix

- [x] An unknown action on `hotfix`, `dev` or `main` says
      `spec-env <verb>: unknown action "<x>"` on stderr and exits 1.
      `hotfix` and `dev` still print their usage.
- [x] Bare `hotfix` and `dev` still print the usage and exit 0, and bare
      `main` is still its status report (stays-silent tests).
- [x] Failing tests now pass; `pnpm build && pnpm test` green.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env hotfix|dev|main <unknown action>` exits 1 (was 0), message on stderr |

## Changelog

- 2026-12-15 — Reproduced on three verbs; failing tests added (red). `live`,
  `run` and `review`, which the follow-up named, already exit 1.
- 2026-12-15 — Fixed; tests green.
- 2026-12-15 — Completed; fix done, tests green (6286 passed, 2 skipped).
