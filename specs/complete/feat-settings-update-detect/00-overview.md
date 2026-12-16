---
github_identifier: "#630"
github_url: "https://github.com/SkitterByte/skitterspec/issues/630"
---

# /spec-settings lists update.detect

> **Type:** Feature
> **Name:** feat-settings-update-detect (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/630
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** packages/common/src/settings/registry.js, packages/common/test/settings.test.js, docs/reference.html
> **Docs:** reference

## Summary

`/spec-settings` lists `update.detect`, the switch that turns the
update-check hook off, with its value, where it came from and a line of
help, and sets it like any other team setting.

## Problem

`update.detect` exists: it is in `env.config.json`'s defaults
(`packages/common/src/env/config.js`, `update: { detect: true }`), and the
update-check hook reads it (`assets/hooks/update-check.cjs`). But the
settings registry has no entry for it, so `/spec-settings` shows it at most
as an uncovered key, read-only, with no help. Nobody can find out from the
settings listing that the hook can be silenced, or silence it there. This
repo sets it to `false`, and that was found by reading code.

## Acceptance criteria

- The settings listing shows `update.detect` under Project, with its value,
  its source and a line of help (proven by a `settings.test.js` case over a
  config without the key: value `true`, source default).
- Setting it to `false` writes `"update": {"detect": false}` into
  `env.config.json`, and the listing then reads `false` from
  `env.config.json` (proven by a `settings.test.js` case).
- A value that is not a boolean is refused and nothing is written (proven by
  a `settings.test.js` case).
- `update.detect` is no longer listed among the read-only uncovered keys
  (proven by a `settings.test.js` case over a config that sets it).

## Decisions

1. A registry entry, `scope: team`, `class: plain`, `store: env`,
   `path: ['update', 'detect']`, `parse: bool`. It changes no guard aimed at
   Claude, so it is not `guard`.
2. Group **Project**: it is about how this project's install is kept, and no
   group fits better. A new group for one row was rejected.
3. Team scope only. A per-machine `my.` override was rejected: the hook reads
   the committed file directly, and nobody has asked to silence it for one
   person.

## Solution overview

One entry in `ENTRIES`, beside `project.*`. Its `detail` says the hook
tells a session when a newer skitterspec is installed than the one that last
set the project up, and that `false` stops it for everyone in the project.
The reference page's settings row names it.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | update | `update.detect` now listed and settable by `/spec-settings` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | List and set update.detect | ✅ | [01-registry-entry.md](01-registry-entry.md) |

## Open questions

- None

## Changelog

- 2026-12-16 — Spec created, from a follow-up of bug-relink-skips-core-docs.
- 2026-12-16 — Completed; all phases done, tests green.
