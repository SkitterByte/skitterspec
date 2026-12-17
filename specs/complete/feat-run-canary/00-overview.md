---
github_identifier: "#595"
github_url: "https://github.com/SkitterByte/skitterspec/issues/595"
---

# Run canary: a real end-to-end run, with stall and kill drills

> **Type:** Feature
> **Name:** feat-run-canary (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/595
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/ (new canary.js, cli.js), packages/common/src/host/ (server.js, command.js), packages/common/src/hub/ (data.js, page.js), packages/common/assets/canary/ (the toy project), scripts/release.js, docs/reference.html, docs/hub.html
> **Run:** auto
> **Epic:** epic-unattended-runs
> **Waits on:** feat-run-self-checks phase 3, feat-run-stall-watchdog
> **Docs:** reference, hub

## Summary

`skitterspec canary run` builds a two-phase toy spec in a scratch project
with a real hosted session, presses the verdicts a person would, and reports
every state the run passed through. Drills kill the session and the host
part-way and check that the run recovers. The last result shows on the hub and
in every release plan.

## Problem

The suite is 321 test files, all in-process with stubbed sessions. Nothing
drives a real `claude` through start, auto, a wait, a verdict and an ending.
So the whole loop is checked by hand, on a phone, each time: five hub bug
specs landed in three days that way, and `chore-host-toy` was written by hand
just to give one phase something to restart. A run you leave alone needs a
check that the loop still works after every change to it.

## Acceptance criteria

- `skitterspec canary run` makes a scratch project, starts its host, runs the toy spec on auto and ends with the spec complete, printing each state and how long it took (proven by `node --test packages/common/test/canary.test.js` with a stub `claude`, and phase 1's manual step for real).
- A state that does not arrive inside its limit fails the run, naming the state expected and the one seen, with the transcript path (proven by `canary.test.js`).
- `--drill stall` ends the session's process mid-turn and passes only if the watchdog resumes it and the run still completes (proven by `canary.test.js`).
- `--drill host` stops the host while the run waits on a verdict and passes only if the restarted host wakes the session on that verdict (proven by `canary.test.js`).
- The canary never touches a real project: every write is under its scratch directory and its own state directories (proven by `canary.test.js` asserting the paths).
- The hub shows the last canary result and its age, and `scripts/release.js` prints it with the plan (proven by `node --test packages/common/test/hub-canary.test.js` and `scripts/release.test.js`).
- With `hub.canary.every` set, the hub runs it on that interval; unset, nothing runs unasked (proven by `hub-canary.test.js` with a fake clock).

## Decisions

1. **A real session, in a scratch project.** A temp directory, `git init`, a local skitterspec install and the toy spec, with `SKITTERSPEC_HUB_DIR` and the host state pointed inside it. Rejected: running in this repo (a canary that can dirty a real tree is a hazard), and stubs only (that is the suite we have).
2. **The canary presses the verdicts through the page's own routes.** The same HTTP forms the hub posts, so the wait and claim path is the one under test. It never calls the stores directly.
3. **The toy spec ships as an asset**: two phases, a pure function and its test each, so a run costs little and cannot need a decision.
4. **It asserts a sequence of states, each with a limit**: queued, working, phase 1 committed, phase 2 committed, waiting on the final review, verdict claimed, complete, ended. A failure says which step.
5. **Advisory in the release plan, as docs-freshness is.** The plan prints "canary passed 3h ago on <version>" or "not run on this version". It never blocks a release.
6. **Scheduling is opt-in.** `hub.canary.every` (for example `"24h"`) has the hub daemon run it. Off by default, because every run spends tokens.
7. **A stub mode keeps it in the suite.** `--claude <path>` takes a stand-in, which is how the tests run the same code with no tokens.
8. **Results are kept**: `<hub state dir>/canary/<timestamp>.json`, the last 30.

## Solution overview

`canary.js` is a planner and a runner: build the scratch project, start its
host on a free port, post `start` for the toy spec with `--auto`, then poll
`/sessions` and the run record against the expected sequence, pressing
`complete` when the final review is owed. Drills hook two points: after the
first tool call of phase 1 (stall), and on reaching the final wait (host). It
always tears the scratch project down, keeping the transcript on a failure.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `skitterspec canary run [--drill stall\|host] [--claude <path>] [--keep] [--json]`, `canary status` |
| Asset | add | `assets/canary/` toy project and spec |
| Config key | add | `hub.canary.every` |
| Sidecar | add | `<hub state dir>/canary/<timestamp>.json` |
| Route/UI | add | hub: last canary result and age |
| Script | update | `scripts/release.js` plan prints the canary line |
| Host | update | a hosted `start` can be asked for `--auto` (the canary needs it; `feat-hub-assign` sends the same) |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The canary run | ✅ | [01-canary-run.md](01-canary-run.md) |
| 2 | The stall and host drills | ✅ | [02-drills.md](02-drills.md) |
| 3 | On the hub, in the release plan, and on a schedule | ✅ | [03-surface-and-schedule.md](03-surface-and-schedule.md) |

## Open questions

- None

## Changelog

- 2026-12-11 — Spec created.
- 2026-12-14 — Now waits on `feat-run-self-checks phase 3` too: the drills
  run on its sandbox host, never the operator's. The watchdog's live drill
  (stall twice, then resume) is this spec's to run, not a manual step.
- 2026-12-16 — Phase 1: the env config never parsed `host` (documented,
  defaulted, ignored), so `host.claude` could not name a stand-in. It is
  read now, which also makes `host.permissions` and `host.maxSessions`
  take effect where a project already set them.
- 2026-12-16 — Phase 1: a hosted `start` of a spec with no worktree yet
  stood in the path `resolve` names before provisioning, which does not
  exist, so the spawn failed. `placeFor` now asks the disk and starts it in
  the primary checkout. Found by the canary's first run.
- 2026-12-16 — Phase 1: the scratch install is a forwarding shim (the JS
  entry the hooks look for, and a `.bin` shim on PATH), not a package
  install, and `canary run` is listed person-only: it spends tokens.
- 2026-12-16 — Answered on the page (q1, Rebase): the branch forked 129
  commits before main, which held the stall watchdog and the self-checks
  sandbox. Rebased onto main; two conflicts (the reference page, the
  person-only list), both kept main's side with the canary added.
- 2026-12-16 — After the rebase the canary did not know a stall the host
  holds for a person (the second in a run), so a run that stopped early
  waited out a 15-minute limit. It now fails at once on one.
- 2026-12-16 — Phase 2: the drills run on the scratch project's own host,
  which is already a sandbox (its own state, hub and project registry,
  started from this engine), not on `spec-env sandbox`. The stall drill's
  kill uses the sandbox's pid-and-start-time check, so it signals only the
  session's own process.
- 2026-12-16 — Phase 3: `hub.canary.every` is a project key, but the
  canary is the machine's, so the hub uses the shortest interval any
  registered project sets, an hour at least, re-read every minute. Only a
  run the hub started (`--scheduled`) is a need when it fails: a run a
  person started failed in front of them. A stand-in run is named as one,
  never as a pass of the loop.
- 2026-12-16 — Phase 3: `feat-needs-push` has not landed, so a scheduled
  failure is a need on the hub page and in its count, and not yet a push.
- 2026-12-16 — Auto run ended on pause: phases 1 to 3 built and committed
  (`7afdbb0c`, `53930d11`, `7d7df1f4`, with `59fee5ae` after the rebase),
  one stop for the rebase, compacted once during phase 2. The real-session
  steps of phases 1 and 2 are still open.
- 2026-12-17 — The first real canary run hung: the host routes every
  permission prompt to the page, and the scratch project had no allow
  list, so its first Read waited on a question nobody answers. The
  scratch project now gets a narrow allow list (and the worktree folder),
  an open question fails the run at once, quoting it, and each state is
  printed as it is reached. Completion held until the real runs pass.
- 2026-12-17 — Follow-up surfaced: the real session's scratch project
  shows on the operator's own hub, since the hub finds projects a claude
  session ran in; not in scope here.
- 2026-12-17 — The second real run found two more: the host's edit policy
  compared paths as text, so a worktree under macOS's /var symlink read
  as outside itself and every edit was asked (now resolved through
  symlinks, a host fix); and the stall drill killed the session before
  its run was on record, which the watchdog rightly does not resume (it
  now waits for the record).
- 2026-12-17 — The third real run showed the symlink fix was not the
  cause: a hosted `start` is queued before /spec-start makes its
  worktree, so the host gave the approval server none and every edit
  was asked. It now asks the engine for the worktree at the first edit.
- 2026-12-17 — The fourth real run built, waited, claimed and completed,
  then never ended: the completed spec's turn still named the review as
  current, so the host waited on it again. A finished spec now owes
  nothing, and the stand-in posts its final turn as the skill does, so
  the stand-in run caught it (it hangs without the fix).
- 2026-12-17 — The stall drill now passes its own part for real (killed,
  stalled, resumed once, phase 1 landed). The resumed session then
  stopped on a Write of a report-rows file in the system temp folder: a
  hosted session now writes there without asking, except inside its own
  project.
- 2026-12-17 — The real-session steps passed, run by the operator: the
  canary in 147.8s, the stall drill in 165.2s (killed, resumed once,
  completed) and the host drill in 154.7s (restarted at the final wait,
  wait restored, completed). Results 20261217T102303Z, T102541Z and
  T102826Z in the hub's canary folder.
- 2026-12-17 — Completed; all phases done, tests green.
