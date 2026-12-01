---
github_identifier: "#409"
github_url: "https://github.com/SkitterByte/skitterspec/issues/409"
---

# Bug: /spec-settings prints a backslashed path on Windows

> **Type:** Bug
> **Name:** bug-settings-windows-path (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/409
> **Author:** Reuben Greaves
> **Raised:** 2026-12-01
> **Area:** packages/common/src/settings/command.js, packages/common/test/settings.test.js
> **Severity:** 2 - High
> **Docs:** none: output spelling on one platform, no page describes it

## Symptom

The Windows job of `release.yml` failed for `skitterspec@25.3.0`,
`skitterspec-github@5.3.0` and `skitterspec-azure-boards@5.3.0`, so none was
staged:

```
✖ a team setting is written in place, keeps the file, and says to commit
  actual: '… land.strategy = pr — commit specs\\.core\\env.config.json to keep it\n'
✖ product adopt on a fresh repo makes specs/ the default product, moving nothing
  actual: '… product adopt app done — commit specs\\.core\\products.json to keep it\n'
```

On Windows, changing a team setting tells the user to commit
`specs\.core\env.config.json`.

## Root cause

`packages/common/src/settings/command.js:165` and `:188` print
`path.relative(ctx.treeDir, r.file)` as it comes. On Windows that is
backslashed. The path is one to hand to git, which the rest of the engine
spells with forward slashes (`cli.js:1626`, `init.js:464`). The tests are
right; the output is wrong. `feat-spec-settings` shipped it, and neither
macOS nor the Linux gate can see it.

## Failing test (red)

`the path to commit is spelled with forward slashes, on Windows too`, in
`packages/common/test/settings.test.js`. It asks a new pure helper,
`commitPath`, for Windows' answer through `path.win32`, so it fails on any
platform. Run: `node --test packages/common/test/settings.test.js` — red as
`commitPath is not a function` before the fix.

## Fix

- [x] Add `commitPath(treeDir, file)` to `settings/command.js`, joining the
      relative path with `/`, and use it at both places that print the path
- [x] Failing test now passes (GREEN); run `pnpm build` and `pnpm test` — no
      regressions
- [x] None

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | the settings verb: the path to commit uses `/` on Windows |

## Changelog

- 2026-12-01 — Bug reproduced; failing test added (red).
- 2026-12-01 — Fixed: the path is joined with forward slashes; test green.
- 2026-12-01 — Completed; fix done, tests green.
