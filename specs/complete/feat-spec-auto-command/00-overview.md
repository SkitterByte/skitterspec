---
github_identifier: "#391"
github_url: "https://github.com/SkitterByte/skitterspec/issues/391"
---

# /spec-auto — switch a spec's run mode mid-run

> **Type:** Feature
> **Name:** feat-spec-auto-command
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/391
> **Author:** Reuben Greaves
> **Raised:** 2026-12-01
> **Area:** packages/common/src/env/run.js, packages/common/src/cli.js (specEnvRun), packages/common/src/env/runpage.js, packages/common/src/env/serve.js, packages/common/assets/commands/spec-auto.md, packages/common/assets/skills/spec-next/autonomous.md, packages/common/assets/skills/spec-next/SKILL.md, docs/reference.html, docs/review.html
> **Docs:** reference, review

## Summary

A new person-only command, `/spec-auto on|off`, switches a spec between an
autonomous run and a supervised run at any point, including mid-run.
`--always` also makes the choice your own standing default in this project.
The run index page gets the same switch, so you can stop an autonomous run
from your phone.

## Problem

Today a spec's run mode is chosen once, by a flag on `/spec-start` or
`/spec-next`, the `Run:` header, or config. Once an autonomous run is going,
nothing can stop it short of interrupting the session. The documented way
out (`--supervised` on the next `/spec-next`) does not work: `run resolve`
with `--supervised` writes nothing, so the active run record still says
`auto`, and the next bare `/spec-next` resumes autonomy. A developer who
wants autonomy for themselves everywhere has to edit the committed
`auto.default`, which changes it for the whole team.

## Acceptance criteria

- `/spec-auto` with no arguments shows the effective mode for the current
  spec, where it came from, the ending, and your standing default.
- `/spec-auto off` during an autonomous run means the phase being built is
  not auto-committed. It ends on a normal page with the gate armed, waiting
  for a verdict.
- `/spec-auto on` while a supervised phase page is waiting leaves that
  verdict owed. After a committing verdict, the next phase builds
  autonomously.
- `/spec-auto off` run from another terminal, or the toggle on the run index
  page, stops a run in progress in the same way.
- `--supervised` on `/spec-next` keeps the spec supervised; a later bare
  `/spec-next` does not drop back into auto.
- `/spec-auto on --always` makes every spec in this project that has no
  `Run:` header start autonomous for you. Nothing committed changes, and
  your teammates are unaffected.
- Claude cannot run `/spec-auto` (`disable-model-invocation: true`).

## Decisions

1. **Name: `/spec-auto on|off`.** The user named it this way; it reads as the
   thing it toggles. Rejected: `/spec-mode`.
2. **Person-only command, never a skill.** Turning autonomy on removes the
   per-phase review stop, which is a guard aimed at Claude, and
   `spec-planning.md` says Claude must never be able to lift one of those.
   It is built like `/spec-skip`: it runs `spec-env run mode` before Claude
   sees it and relays the output verbatim.
3. **Scope by default is the current spec's run.** The switch is stored in
   the run record (`.spec-env/runs/<spec>.json`), never in the spec's
   `Run:` header. It applies right away and lasts for that spec until it
   completes or is switched back.
4. **`--always` sets your own default for this project.** It also switches
   the current spec. It is stored gitignored in the primary checkout's state
   directory (`.spec-env/auto.json`), so it is per-user and per-project and
   never committed. With no spec to resolve, `--always` still sets the
   default, and a bare `on`/`off` refuses with a message telling you to name
   a spec or add `--always`. Rejected: a user-global config across projects,
   and `--save` writing the `Run:` header.
5. **Precedence:** flag > the spec's run record > the spec's `Run:` header >
   your `--always` default > the project's `auto.default` > supervised. The
   header beats your default because the spec's author chose it for that
   work, for example supervised for auth changes. Your default beats the
   project's because it is a deliberate personal override of a team default.
6. **Off takes effect before the current phase commits.** The autonomous loop
   re-reads the mode just before its auto-commit and again before starting
   each phase. If the mode is `supervised` at either point, that phase
   becomes a supervised phase: a normal page, the gate armed, a wait.
   Rejected: waiting for the next phase boundary, which would commit one
   more phase that nobody reviewed.
7. **On does not discharge a waiting verdict.** The page still owes
   `Commit & Continue` (or `/spec-skip`). Autonomy starts from the next
   phase, so no work gets committed without review because of a mode switch.
8. **`off` keeps the record active and sets its mode to supervised, rather
   than ending the run.** An active record is what overrides a `Run: auto`
   header. Ending the run would let that header switch autonomy straight back
   on. `--supervised` on `resolve` now writes the record in the same way
   when one exists, which fixes the drop-back-into-auto gap. A supervised
   `resolve` with no record still writes nothing.
9. **Every switch is recorded** in the run record (`switches: [{at, mode,
   phase, via}]`, where `via` is `command` · `page` · `flag`). The run page
   and the final page list the switches.
10. **The run index page gets an Auto on/off toggle; the phase review page
    does not.** The page posts to the review server with the page's token,
    the same as a verdict. A slash command typed during a running turn may be
    queued until the turn ends, so the page and other terminals are the
    reliable ways to switch mid-run.
11. **`--then pause|push|pr`** on `/spec-auto` changes the active run's
    ending. As with the existing flag, naming `push` or `pr` counts as
    consent to push for this run.

## Solution overview

- **Engine.** `skitterspec spec-env run mode [on|off] [spec] [--then …]
  [--always] [--via command|page] [--json]`. With no argument it prints
  status. Each switch goes through one pure function in `run.js`
  (`switchMode`), which opens a record when there is none. The start phase
  is the first unfinished phase, the same value `resolve --phase` uses.
  `resolveRun` gains a `user` input (`modeFrom: "user"`). The record
  description in `run.js` changes from "is a run active" to "does this spec
  have a run override".
- **Command.** `assets/commands/spec-auto.md` runs
  `!skitterspec spec-env run mode $ARGUMENTS` and relays the output. It sets
  `disable-model-invocation: true` and allows only `spec-env run mode`.
- **Loop.** `autonomous.md` adds two re-reads, `run status --json`: one
  before each phase is built and one before the §5 auto-commit. A
  `supervised` answer hands that phase to `SKILL.md` §5 and §6 unchanged.
- **Page.** `runpage.js` renders the toggle. `serve.js` accepts a POST to
  `/<spec>/run/mode` with the page's token and calls the same `switchMode`
  with `via: "page"`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `spec-env run mode [on\|off] [spec] [--then] [--always] [--via]` |
| CLI command | update | `spec-env run resolve --supervised` writes an existing record |
| Slash command | add | `/spec-auto` (person-only) |
| Config/state | add | `.spec-env/auto.json` (per-user default, gitignored) |
| Schema/model | update | run record `+switches[]`; `resolveRun` `modeFrom: "user"` |
| Route/UI | add | run index toggle · POST `/<spec>/run/mode` |
| Skill/rule | update | `spec-next/autonomous.md` re-reads mode; `SKILL.md` names `/spec-auto` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Engine: `run mode`, precedence, `--always`, sticky `--supervised` | ✅ | [01-engine-run-mode.md](01-engine-run-mode.md) |
| 2 | `/spec-auto` command and the loop re-reading the mode | ✅ | [02-command-and-loop.md](02-command-and-loop.md) |
| 3 | Run index page toggle | ✅ | [03-run-page-toggle.md](03-run-page-toggle.md) |

## Open questions

- None

## Changelog

- 2026-12-01 — Spec created.
- 2026-12-01 — Phase 2: the command also needed rows in the three READMEs,
  a chip on docs/index.html, and this repo's own rendered
  `.claude/commands/spec-auto.md`, which the inventory tests require.
- 2026-12-01 — Completed; all phases done, tests green.
