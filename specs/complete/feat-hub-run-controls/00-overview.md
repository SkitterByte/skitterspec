---
github_identifier: "#592"
github_url: "https://github.com/SkitterByte/skitterspec/issues/592"
---

# Run controls: pause, stop and resume a run from the reply box

> **Type:** Feature
> **Name:** feat-hub-run-controls (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/592
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/env/ (specpage.js, run.js, agents.js, new hold.js), packages/common/src/hub/ (server.js, forward.js, agentpage.js), packages/common/src/host/server.js, packages/common/assets/hooks/agent-inbox.cjs, packages/common/src/cli.js, docs/hub.html, docs/reference.html
> **Run:** auto
> **Epic:** epic-unattended-runs
> **Waits on:** feat-hub-thread phase 2
> **Docs:** hub, reference

## Summary

While an agent is working, the spec page's reply box offers Pause after this
phase and Stop now, beside the message you can already send. A stopped or
paused run shows Resume. It works the same for a hosted session and a CLI
tab.

## Problem

From the hub you can send a running agent a message, and it reads it after
its next tool call. You cannot make it stop. The host's `/stop` kills a hosted
process and the hub cannot bring that session back, since `resume` carries the
session id only after an interruption. A CLI tab cannot be stopped at all
without its terminal. The engine can already switch a run from auto to
supervised (`applyModeSwitch`, the run page's toggle), but the thread does not
offer it.

## Acceptance criteria

- While the agent works, the reply box shows Pause after this phase and Stop now, and a paused or stopped run shows Resume and Resume on auto (proven by `node --test packages/common/test/spec-thread-controls.test.js`).
- Pause switches the run to supervised, so it ends its current phase on a review page (proven by `spec-thread-controls.test.js` and `node --test packages/common/test/run.test.js`).
- Stop now on a CLI tab makes its next tool call refuse with the operator's stop, and the session ends its turn without arming a new wait prompt loop (proven by `node --test packages/common/test/agent-hold.test.js`).
- Stop now on a hosted session ends its process and records `stopped`, and Resume continues the same session id (proven by `node --test packages/common/test/host-stop-resume.test.js`).
- A hold is lifted only from a paired device or by a person at a terminal; a Claude session running the release command is refused (proven by `agent-hold.test.js`).
- Each control shows a receipt: Stopping, then Stopped, derived from the agent's state and never asserted (proven by `spec-thread-controls.test.js`).
- A session with no hold file, and a project with agent mode off, are never refused a tool (proven by stays-silent cases in `agent-hold.test.js`).

## Decisions

1. **Three controls, three meanings.** A message redirects (it exists, from `feat-agent-inbox`). Pause finishes the phase in hand and stops on its page. Stop halts now. Rejected: one "Stop" that guesses which is meant.
2. **Pause is the existing mode switch.** It posts the run page's toggle, `via: "hub"`. The loop already re-reads the mode twice per phase.
3. **Stop on a CLI tab is a hold file the hook enforces.** `<hub state dir>/holds/<session>.json`. `agent-inbox.cjs` gains a `PreToolUse` check: while held, every tool call is refused with fixed text telling the session to end its turn. Its `Stop` branch lets a held session stop and does not ask for a wait. Rejected: an urgent inbox message, which is a request the session can talk itself past.
4. **Stop on a hosted session is the host's `/stop`**, kept as it is, plus the hold, so a session woken by a late verdict does not run. `resume` carries the session id from `stopped` as it does from `interrupted`.
5. **A hold is a guard aimed at Claude.** `skitterspec agent release` is refused inside a Claude session, by the same hook. The hub's Resume, from a paired device, and a person's terminal are the two ways to lift it.
6. **Resume says how.** Resume carries on supervised; Resume on auto switches the mode back first. After a Stop the fixed prompt is `/spec-next` with one sentence saying the operator stopped the run and why, when a note was typed.
7. **A stop is not a stall.** `feat-run-stall-watchdog` reads a held spec as stopped on purpose and raises no need and no automatic resume.
8. **Nothing is discarded.** Stop leaves the worktree as it is, uncommitted work included. The page says how many files are uncommitted.

## Solution overview

`env/hold.js` owns the hold file: set, read, clear, each naming who and when.
The reply box (from `feat-hub-thread`) renders the control chips from the
agent's state and the run record. One reply with a control chip routes
through `_forward` to `run` mode switch, hold set, host `/stop` or resume. The
hook reads the hold with one `stat`, as it reads the inbox.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Sidecar | add | `<hub state dir>/holds/<session>.json` |
| CLI command | add | `skitterspec agent hold <session\|spec>`, `agent release` (person only) |
| Hook | update | `agent-inbox.cjs`: `PreToolUse` refusal while held; `Stop` passes a held session |
| Endpoint | update | `_forward/<project>/<spec>` accepts a control (`pause`, `stop`, `resume`, `resume-auto`), paired only |
| Host | update | `resume` continues a `stopped` session; a held target is not woken |
| Route/UI | update | reply box control chips and their receipts; agent page the same |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The hold: stop and release, enforced by the hook and the host | ✅ | [01-hold.md](01-hold.md) |
| 2 | Controls and receipts in the reply box | ✅ | [02-controls.md](02-controls.md) |

## Open questions

- None

## Changelog

- 2026-12-11 — Spec created.
- 2026-12-17 — Rebased the spec branch onto main before phase 1: it was
  forked 159 commits back, before `feat-hub-thread` and
  `feat-run-stall-watchdog` landed.
- 2026-12-17 — Phase 1: the release refusal matches the verb being run
  (`skitterspec … agent release`, `cli.js agent release`), not the words, so a
  grep for them is not refused. `agent release` also refuses on its own inside
  a Claude session, for projects whose hooks are not installed. The hub's
  `/run` lifts a hold for any verb, since every start from it is a person's.
- 2026-12-17 — Phase 1, review round 1: the stop test now proves the process
  ended, not only that the record says stopped. The release refusal was then
  narrowed to command position, since a commit message naming the verb
  would have been refused.
- 2026-12-17 — Phase 2: a control goes to the spec's own `<spec>/control`
  route, reached from the hub through the proxy as the reply box is (not
  `_forward`). Neither the review server nor the hub lets a link grant reach
  it, so it needs a paired device or this machine. A spec with no posted
  turn opens on its thread while a control is offered, so a working auto run
  can be paused. Pause is offered only in an auto run.
- 2026-12-17 — Phase 2, review round 1: a hosted Stop sent the host's
  `/stop` a note it refuses, so the process was never ended. It now sends
  the target alone, the note rides on the hold, and the host keeps a hold
  that is already there. A host that does not end the process is reported.
- 2026-12-17 — Auto run: phases 1 and 2 built (2aee0fa4, 920a513d,
  a75d6494), each reviewed in two rounds; it ended on `pause` with phase 2's
  two manual steps open. No compaction.
- 2026-12-17 — Completed on the operator's Complete verdict; all phases
  done, tests green. Deferred: phase 2's two manual steps (stop and resume a
  CLI tab from a phone; pause a hosted auto run from a phone), which need
  the hub and review server restarted on the landed engine.
