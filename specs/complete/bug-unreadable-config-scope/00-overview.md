---
github_identifier: "#450"
github_url: "https://github.com/SkitterByte/skitterspec/issues/450"
---

# Bug: an unreadable project config drops it from category-scoped reports

> **Type:** Bug
> **Name:** bug-unreadable-config-scope (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-04
> **Area:** packages/common/src/tada/digest.js, packages/common/src/cli.js
> **Docs:** none: cannot-tell output for an edge case; no page describes the scope filter's notes

## Symptom

Under the default category scope (no `--all-projects`), a project whose
`specs/.core/env.config.json` cannot be parsed vanishes from `skitterspec
status --board`, `tada` and `todo` without a word. `/spec-board` should print
`cannot tell: <project> — Invalid specs/.core/env.config.json…` for it
(feat-spec-board, Decision 5: cannot-tell is listed, never dropped); it
prints nothing. With `--all-projects` the line appears.

Repro: two projects in category `work`, the second's config is `{not json`
and a session worked in it; `skitterspec status --board --dir <first>`.

## Root cause

`tadaDigest`'s `facts` (`packages/common/src/cli.js`, "An unreadable config is
the repo's to fix") swallows the `loadEnvConfig` error and reads the project
with `{}`, so its category is null. `buildDigest`'s scope filter
(`packages/common/src/tada/digest.js`, the `want` filter) then treats it as
uncategorised and drops it. "Could not read the category" and "has no
category" reach the filter as the same fact.

## Failing test (red)

- `a category keeps a project whose config cannot be read as unscoped, and
  says so` — `packages/common/test/tada-scope.test.js`
- `status --board in category scope: a project whose config cannot be read
  is a cannot-tell line` — `packages/common/test/cli-spec-env-status.test.js`

`node --test packages/common/test/tada-scope.test.js packages/common/test/cli-spec-env-status.test.js`

```
✖ a category keeps a project whose config cannot be read as unscoped, and says so
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal
✖ status --board in category scope: a project whose config cannot be read is a cannot-tell line
  AssertionError [ERR_ASSERTION]: The input did not match the regular expression /^cannot tell: skitterspec-board-broken-proj-\S+ — Invalid specs\/\.core\/env\.config\.json/m
```

## Fix

- [x] `facts` reports `configError` (the error's first line) when the config
      cannot be read, in both the full and the light reading
- [x] `buildDigest`: under a category, a project with `configError` goes to
      `unscoped: [{ repo, name, reason }]` and a `cannot tell:` note, never
      silently out; a readable config with no category stays silent
- [x] `boardStatus`: an unscoped project from the discovery scan becomes its
      `cannot tell:` line
- [x] Failing tests pass (GREEN); `pnpm test` with no regressions

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `tada`, `todo`: `cannot tell:` note for an unreadable project in scope |
| CLI command | update | `status --board`: `cannot tell:` line for it under category scope |

## Changelog

- 2026-12-04 — Bug reproduced; failing tests added (red). Surfaced as a
  follow-up of feat-spec-board.
- 2026-12-04 — Fixed: facts carry `configError`, the digest lists such a
  project under `unscoped` with a `cannot tell:` note, and the board turns it
  into its cannot-tell line; tests green.
- 2026-12-04 — Completed; fix done, tests green.
