---
github_identifier: "#603"
github_url: "https://github.com/SkitterByte/skitterspec/issues/603"
---

# Runs check their own work and stop asking for steps an agent can do

> **Type:** Feature
> **Name:** feat-run-self-checks (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/603
> **Author:** Reuben Greaves
> **Raised:** 2026-12-14
> **Area:** packages/common/src/env/{manual,steps,run,phases}.js, packages/common/src/env/selfcheck.js (new), packages/common/src/env/sandbox.js (new), packages/common/src/host/command.js, packages/common/src/cli.js, packages/common/assets/skills/spec-next/{SKILL,autonomous}.md, packages/common/assets/skills/spec/SKILL.md, packages/common/assets/rules/{spec-format,spec-reports}.md
> **Run:** auto
> **Epic:** epic-unattended-runs
> **Waits on:** none
> **Docs:** reference, review

## Summary

An auto run proves its own work with live checks it runs itself, in a sandbox
it can break safely. It asks a person only for what a person alone can do,
once, at the end of the run.

## Problem

Every stop on record is the same one. All four stops in `.spec-env/runs/` read
"stopped at its manual step(s)", and the last ten features carry 3 to 9 manual
steps each. Most are commands an agent can run: a CLI call, an HTTP call to
the hub, a process kill. So moving to auto produced more work for the
operator, not less: each phase ends on a list of commands to copy, and the
commands are often wrong for the machine's state. On 2026-12-14 a kill step
matched nothing, because the host it needed was running older code and no
session was working. The same step used a global `pkill`, which could have
killed another project's session.

Three things are missing. A run has no place to put a check it can run itself,
so everything live becomes a manual step. It has nowhere safe to run one,
since the only host is the operator's own. And `.claude/settings.json` allows
nothing, so routine commands prompt.

## Acceptance criteria

- A phase's self-checks are run by the run, and their output is on the phase's
  snapshot (proven by `node --test packages/common/test/selfcheck.test.js`)
- A failing self-check stops an auto run as red tests do, and the phase is not
  committed (proven by `selfcheck.test.js`, "a red check exits non-zero", and
  the stop table in `spec-next/autonomous.md`)
- An auto run with manual steps in phase 1 of 2 builds and commits both
  phases, then lists the steps once (proven by `run-deferred.test.js`)
- A manual step with no `Why a person:` line is reported by
  `skitterspec spec-env manual <spec> --lint`, which exits 0 (proven by
  `manual-lint.test.js`, with a stays-silent test for a justified step)
- A sandbox host starts from a worktree on its own state dir and port, and
  `sandbox kill` ends only a process the sandbox started (proven by
  `sandbox.test.js`, "never signals a pid it did not record")
- The permission list covers the engine's repeatable verbs, the project's
  test and build commands and pathspec commits, and never a push, a guard
  lift, a settings change, credentials, landing or teardown (proven by
  `permissions.test.js`, "each of these stays out of the list, by name")
- Claude cannot install the list (proven by `permissions.test.js`, "the
  secret guard refuses the install from Claude" and "install refuses when no
  person is at the terminal")

## Decisions

1. **A self-check is a script with an expected result, run by the engine.**
   `## Self-checks` in a phase file, each a checkbox with a fenced script and
   an `Expect:` line. `skitterspec spec-env selfcheck <spec> --phase <n>` runs
   them from the worktree and records each one's output and exit code.
   Rejected: leaving it to the agent to run commands and say they passed,
   which leaves no record and nothing a reviewer can re-run.
2. **A red self-check is a stop, like red tests.** Unlike `complete.checks`,
   which are advisory, a self-check is the phase's own proof. The fix loop and
   `maxFixAttempts` apply to it. An `Expect:` the engine cannot evaluate is
   `cannot tell`, which is reported and does not stop the run.
3. **A manual step must say why it needs a person.** `- Why a person:` under
   the step: eyes on a real device, a secret, a guard, a judgement. A step
   without one is flagged by `manual --lint` and by `/spec` and `/spec-next`
   when they write one. Advisory: the flag never refuses.
4. **Manual steps no longer stop an auto run mid-way.** The phase is
   committed, marked done-with-steps-open, and the run carries on. Every open
   step is listed once at the run's end. A step that a later phase truly
   depends on says `- Blocks: phase N`, and only that stops the run, before
   phase N. Rejected: stopping at each, which is the four stops on record.
5. **Live drills run in a sandbox, never on the operator's host.**
   `skitterspec spec-env sandbox up` starts a host from the worktree's own
   code with its own state dir, hub dir and port. `sandbox kill` signals only
   pids the sandbox recorded. No skill or spec writes a global `pkill` again.
6. **Permissions are a shipped list a person installs once.** A listing verb
   prints it and an install flag writes it to the project's Claude settings.
   It covers engine verbs, the project's test and build commands, and
   `git add`/`git commit` with a pathspec. It never covers a push, a guard
   lift, or anything the secret guard refuses. Claude never runs the install:
   a guard aimed at Claude is lifted by a person.
7. **This goes first in the epic.** The watchdog, the review gate and the
   canary all end on live checks. Without this each would end on more steps.

## Solution overview

- `env/selfcheck.js`: parse `## Self-checks`, run each script with a timeout,
  compare against `Expect:` (`exit 0`, `prints <text>`, `json <path> = <v>`),
  write results beside the phase snapshot, tick the box on pass.
- `env/manual.js`: read `Why a person:` and `Blocks:`; add `--lint`.
- `env/run.js`: a phase may be recorded with `stepsOpen`, and `run status`
  lists deferred steps. `autonomous.md` loses the manual-steps stop and gains
  the `Blocks:` one; its ending lists the deferred steps.
- `env/sandbox.js`: `up`, `status`, `kill <session|host>`, `down`. State under
  `.spec-env/sandbox/<spec>/`, removed by `down` and by teardown.
- `spec/SKILL.md` and `spec-format.md`: the two sections and when each
  applies. The test for a manual step is "could the run do this itself?".

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `spec-env selfcheck <spec> [--phase n] [--json]` |
| CLI command | add | `spec-env sandbox <up\|status\|run\|kill\|down>` |
| CLI command | update | `spec-env manual <spec> --lint` |
| CLI command | add | a permissions listing, with an install flag for a person |
| Spec format | add | `## Self-checks`; `Why a person:` and `Blocks:` on a manual step |
| Skill/rule | update | `spec-next` runs self-checks; auto runs defer manual steps |
| Config key | add | `auto.selfCheckTimeoutMs` (default 120000) |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Self-checks the run executes and records | ✅ | [01-self-checks.md](01-self-checks.md) |
| 2 | Manual steps justified, and deferred to the run's end | ✅ | [02-deferred-steps.md](02-deferred-steps.md) |
| 3 | A sandbox host for live drills | ✅ | [03-sandbox.md](03-sandbox.md) |
| 4 | A permission list a person installs once | ✅ | [04-permissions.md](04-permissions.md) |

## Open questions

- None

## Changelog

- 2026-12-14 — Spec created from the second project review. Not grilled:
  the operator's direction was "only ask for commands you can't execute",
  with live evaluations, guarded scripts and permissions. The decisions above
  are recommendations recorded for the page to argue with.
- 2026-12-14 — Phase 1: the first run of the verb passed phase 3's checks
  before phase 3 existed, because an unknown `spec-env` verb exits 0. Every
  check in this spec now expects something the real verb prints. `exit 0`
  alone proves little; `spec-format.md` says so.
- 2026-12-14 — Phase 2: a deferred phase is marked `Done · steps open` on its
  status line, and only that marker makes a done phase's open steps count.
  Reading every done phase's unticked boxes broke four existing tests, and
  rightly: older specs have steps that were done and never ticked.
- 2026-12-14 — Phase 3: the sandbox reuses `skitterspec host` with its own
  `--state-dir` and a `hubDir` in its `host.json`, so it is the real host
  code and not a copy. The host now records each session's pid and start
  time. A session kill is proven with fakes and a real host kill; a kill of
  a real hosted session is `feat-run-canary`'s drill.
- 2026-12-14 — Phase 4: three changes from the spec as written. A hosted
  session already runs commands inside its worktree without asking
  (`host/policy.js`), so the list is for CLI tabs, and the criterion about a
  hosted run's permission needs is replaced by two about what the list holds
  and who may install it. The list goes in the primary checkout's
  `.claude/settings.local.json`, which is personal and uncommitted, not the
  shared `settings.json`. And each rule stops at a verb: a bare
  `skitterspec` prefix would also have allowed lifting a guard.
- 2026-12-14 — Auto run: phases 1 to 4 built and committed, ending on pause.
  One manual step is open (phase 4: install the permission list).
- 2026-12-14 — Completed on the operator's Complete; all phases done, tests
  green. One step is deferred to the operator: installing the permission
  list (phase 4), whose command now runs from the primary checkout.
