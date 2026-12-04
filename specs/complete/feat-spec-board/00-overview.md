---
github_identifier: "#436"
github_url: "https://github.com/SkitterByte/skitterspec/issues/436"
---

# /spec-board: every spec across projects, in four groups

> **Type:** Feature
> **Name:** feat-spec-board (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/436
> **Area:** packages/common/src/env/{nextaction,inflight}.js, packages/common/src/cli.js, packages/common/src/tada, packages/common/assets/commands
> **Epic:** epic-wait-states
> **Waits on:** feat-wait-reminders
> **Docs:** reference, index

## Summary

`/spec-board` shows every spec in flight across your projects in four groups:
Needs you, Running, Waiting, and Done today. It is a snapshot, read from disk
in a moment, and it changes nothing.

## Problem

`skitterspec status` lists one project and does not read `Blocked on:`, so a
parked spec shows `/spec-next` as its next action. `/spec-todo` reads parked
lines across projects, but it is anchored on the last working day and written
as a recap. Nothing answers "across ereqs and LSC, what needs me right now and
what is waiting on what".

## Acceptance criteria

- A spec whose next phase carries a `waiting` `Blocked on:` line shows no `/spec-next`; its row says what it waits on (proven by `node --test packages/common/test/env-nextaction.test.js`)
- `skitterspec status --board` prints four headed groups, and every in-flight spec appears in exactly one (proven by `node --test packages/common/test/env-inflight.test.js`)
- `skitterspec status --board --all-projects` lists specs from every project sharing this one's `project.category`, each row prefixed with its project (proven by `node --test packages/common/test/cli-spec-env-status.test.js`)
- A project whose checkout cannot be read prints one `cannot tell` line and is not counted as empty (proven by the stays-silent and cannot-tell cases in `cli-spec-env-status.test.js`)
- `/spec-board` relays that output and runs nothing else (proven by `node --test packages/common/test/products-skills.test.js` after `pnpm build`)

## Decisions

1. **A new command, `/spec-board`.** `/spec-status` is the providers' sync
   report and renaming it breaks existing installs. Rejected: folding into
   `/spec-todo`, which answers "where was I", not "what is the state now".
2. **A command, not a skill**, shaped like `/spec-epic`: it pre-runs the
   engine and relays the output. There is no judgement to apply.
3. **Built on `nextAction`.** It gains one input, the next phase's blocker and
   its state from `feat-wait-reminders`, and three verbs: `parked`, `ask`,
   `due`. The four groups are a pure mapping from verb to group.
4. **The mapping.** Needs you: `claim`, `verdict`, `complete`, `next`, `ask`,
   `due`, and `cannot-tell` under its own sub-line. Running: `building`, or an
   autonomous run that is active and not stopped. Waiting: `held`, `blocked`,
   `parked`, each with what it waits on. Done: specs completed or cancelled
   today.
5. **Cannot-tell is listed, never dropped.** An unreadable spec or project is
   shown as such under Needs you. Leaving it out would read as "nothing there".
6. **Scope follows `/spec-todo`**: this project's category by default,
   `--here` for this repo, `--all-projects` for everything. Project discovery
   is the tada digest's, so the two cannot disagree about which projects exist.
7. **Other projects' rows carry no command.** A session acts on its own
   project, so their next action is words, as in `/spec-todo`.
8. **Snapshot only.** No server, no page, no refresh. Rejected for now: a live
   page, which needs the review server in every project.

## Solution overview

```
Needs you
  ereqs   feat-inbox-search-performance   phase 6 · due: Prod release carrying phase 6
  (here)  feat-foo                        phase 2 · page waits — press a verdict
Running
  (here)  feat-bar                        phase 3 · 4 files uncommitted
Waiting
  ereqs   chore-tendering-infra-release   phase 6 · release: LSC release N on Test
Done today
  (here)  feat-review-stopgap
```

`nextaction.js` takes the blocker; `inflight.js` gains `groupOf(row)` and a
board formatter; `cli.js` adds `--board`, `--here` and `--all-projects` to
`status`; the tada digest supplies the projects and today's finished specs.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `skitterspec status --board [--here\|--all-projects] [--json]` |
| CLI command | update | `status` next column: `parked`, `ask`, `due` |
| Command | add | `/spec-board` |
| Skill/rule | update | `spec-planning.md` command list, `/spec-commands` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Status reads waits and groups one project | ✅ | [01-groups.md](01-groups.md) |
| 2 | Across projects, and the `/spec-board` command | ✅ | [02-across-projects.md](02-across-projects.md) |

## Open questions

None.

## Changelog

- 2026-12-03 — Spec created.
- 2026-12-04 — Phase 1: branch rebased onto main before building; it had
  forked before feat-wait-reminders landed, so `waitState` was missing.
- 2026-12-04 — Phase 1: `--board` lists in-flight specs only. A finished
  spec whose worktree was kept says nothing about today, so Done today is
  filled from the tada digest in phase 2, not from left-behind worktrees.
- 2026-12-04 — Phase 1: `due` and `ask` also join the epic plan's in-tab
  steps, after `complete` and before `next`, since both carry a command.
- 2026-12-04 — Phase 2: project discovery reads only each project's name and
  category over the lookback. The full digest read a fortnight of commits
  per project and took minutes; only today's window reads lifecycle moves,
  for Done today. A board now takes seconds.
- 2026-12-04 — Phase 2: `/spec-board`'s tests live in
  `assets-board-command.test.js`, beside `/spec-epic`'s, rather than
  `products-skills.test.js`. `docs/index.html` and the three READMEs list
  it too, since the published-docs test requires every shipped command.
- 2026-12-04 — Phase 2: under the default category scope, a project whose
  config cannot be read has no category, so it is out of scope rather than
  a `cannot tell` line; `--all-projects` shows it. This is the tada digest's
  existing scoping, kept so the two agree.
- 2026-12-04 — Completed; all phases done, tests green.
