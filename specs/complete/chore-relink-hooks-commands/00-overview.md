---
github_identifier: "#374"
github_url: "https://github.com/SkitterByte/skitterspec/issues/374"
---

# Keep this repo's own hooks and commands current

> **Type:** Chore
> **Name:** chore-relink-hooks-commands (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/374
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** scripts/claude-relink.js, scripts/claude-links.test.js, .claude/hooks, .claude/commands, .claude/settings.json
> **Docs:** none: repo-local dogfood tooling; nothing a skitterspec user reads changes

## Summary

This repo's own `.claude/hooks`, `.claude/commands` and hook registrations
match what skitterspec ships, and the test suite fails the moment they stop
matching, with one command that puts them right.

## Problem

`scripts/claude-relink.js` and `scripts/claude-links.test.js` keep this repo's
`.claude/skills` and `.claude/rules` in step with the shipped assets. Hooks and
commands are outside both, so they are whatever the last hand-run `update` left.
On 2026-11-30 that meant: `main-guard.cjs` and `review-gate.cjs` were copies
from before the worktree and Windows engine lookups (about 100 lines behind
each), so in a `--docs` worktree this repo's own guards cannot find the engine
and fail open; `session-title`, `project-guard` and `run-compact` were not
installed at all until a `/no-spec` run added them; `update-check.cjs` landed
minutes later and is missing again; three commands have drifted in prose; and
`epic.md` and `spec-connect.md` are still tracked though nothing ships them.

## Acceptance criteria

- Every file in `packages/common/assets/hooks` is in `.claude/hooks`,
  byte-for-byte.
- Every entry in the engine's `HOOKS` list is registered in
  `.claude/settings.json`.
- Every shipped command is in `.claude/commands` as the copy
  `claude-relink.js` renders (`pnpm exec skitterspec …`).
- `.claude/commands/epic.md` and `.claude/commands/spec-connect.md` are gone.
- Editing a shipped hook or command without re-running
  `node scripts/claude-relink.js` turns `pnpm test` red, and the failure names
  the file and that command.
- `node scripts/claude-relink.js` on a current repo prints its
  nothing-to-do line and changes no file.
- A command or hook in `.claude/` that no package ships is left alone and
  reported by nothing.

## Decisions

1. **Systemic, not a one-off refresh.** The fixer and the guard gain two lanes,
   hooks and commands, and the refresh is done by running the fixer. Rejected:
   refreshing by hand, which `update-check.cjs` going missing within the hour
   shows would not last.
2. **Hooks are checked copies, not symlinks.** A real file, byte-equal to the
   source asset in `packages/common/assets/hooks`, compared by the test and
   rewritten by the fixer. Rejected: linking to the source as rules do. A
   branch editing a guard would then run its half-finished version, and a
   broken guard fails open.
3. **Commands are rendered copies**, as they already are by convention, using
   the existing `rendered`/`render` states and `renderExec`. The source is
   `packages/common/assets/commands`, since a hook or command has no seams to
   compose and a built distribution may not exist.
4. **Registrations are checked and fixed.** The test asserts every `HOOKS`
   entry is in `.claude/settings.json`; the fixer adds a missing one through
   the engine's own `ensureHooks`, never a second copy of that logic.
5. **The two retired commands are removed by name, with no check behind it.**
   A command or hook this repo keeps that no package ships can be deliberate,
   so nothing accuses one (`.claude/rules/negative-checks.md` rule 4). The
   fixer never deletes.
6. **The guard takes (names, install dir), not this repo's `.claude/`**, like
   the existing checks, so its fires and stays-silent cases run on fixtures.

## Solution overview

`claude-relink.js` grows a `hooks` lane (copy the asset, compare bytes) and a
`commands` lane (render the asset, compare with the render), plus a settings
step that calls `ensureHooks` on the repo root. `claude-links.test.js` asserts
the same three things through the same exported planners, so guard and fixer
cannot disagree. The existing comment that commands are "deliberately absent"
from the fixer goes: it was about linking them, and this renders them. Phase 2
runs the fixer, removes the two retired commands and commits the result.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Repo script | update | `scripts/claude-relink.js`: hooks lane, commands lane, settings step |
| Repo test | update | `scripts/claude-links.test.js`: stale or missing hook, stale or missing command, unregistered hook |
| Repo config | update | `.claude/hooks/*`, `.claude/commands/*`, `.claude/settings.json` refreshed |
| Repo config | remove | `.claude/commands/epic.md`, `.claude/commands/spec-connect.md` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Fixer and guard cover hooks, commands and registrations | ✅ | [01-fixer-and-guard.md](01-fixer-and-guard.md) |
| 2 | Refresh this repo with the fixer | ✅ | [02-refresh.md](02-refresh.md) |

## Open questions

None.

## Changelog

- 2026-11-30 — Spec created.
- 2026-11-30 — Phase 1: the fixer's tests went in `claude-relink.test.js`
  beside its existing ones, and the guard's check functions with their fires
  and stays-silent cases in `claude-links.test.js`. An unparseable
  `settings.json` is a third answer: the guard lists nothing, the fixer
  refuses and exits 1.
- 2026-11-30 — Phase 2: the Problem's "fail open in a `--docs` worktree" was
  inferred from the missing lookup, not observed. Fed an Edit of a primary
  checkout file from a worktree with no `node_modules`, the old
  `main-guard.cjs` still refused on this machine, because a global
  `skitterspec` on PATH answered its fallback. Without one on PATH it has no
  engine to ask. The refreshed copy refuses the same Edit through the primary
  checkout's install, and stays silent on the worktree's own file.
- 2026-11-30 — Completed; all phases done, tests green.
