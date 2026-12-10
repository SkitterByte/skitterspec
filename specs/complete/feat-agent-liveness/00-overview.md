---
github_identifier: "#527"
github_url: "https://github.com/SkitterByte/skitterspec/issues/527"
---

# Agent liveness: a roster the hub can believe

> **Type:** Feature
> **Name:** feat-agent-liveness (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/527
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/assets/hooks/agent-beat.cjs, packages/common/src/hub/agents.js, packages/common/src/env/agents.js, packages/common/src/host/ (server.js, session.js, command.js), packages/common/src/hub/data.js
> **Epic:** epic-hub-agents
> **Waits on:** none
> **Docs:** hub, reference

## Summary

The hub learns which Claude sessions are really alive, what each is doing
right now, and which spec each is bound to. A spec counts as running only
while a live agent holds it. A closed tab disappears in seconds, not hours.

## Problem

An agent's state is a heartbeat judged by its age: "working" for up to two
hours, "waiting" for a day. A closed tab writes no `ended`, so it shows as
running all that time. The hub's Running group is `specs/in-progress/`. A
spec's agent is guessed from the folder the session is standing in. None of
that is proof, so the hub shows many things as running when they are not.

## Acceptance criteria

- A session's beat records its `claude` process id. The roster reports
  `gone` within 10s of that process exiting, even with no `SessionEnd`
  (proven by `node --test packages/common/test/agent-roster.test.js`).
- Each live agent is `working` (with its last tool and when), `idle` or
  `needs-you`. `needs-you` holds while an open question, review or step
  belongs to its spec (proven by `agent-roster.test.js`).
- A spec is `running` only while a live agent is bound to it. An in-progress
  spec with none is `in-progress, no agent` (proven by
  `node --test packages/common/test/host-specs.test.js`).
- `skitterspec host agents --json` and `host specs --json` answer in under
  1s from the daemon's cache, and list every spec in every bucket (proven by
  `host-specs.test.js` and phase 2's manual step).
- A beat from another machine, whose pid can't be checked, is shown as
  `cannot tell` with its age, never as `working` (proven by
  `agent-roster.test.js`).

## Decisions

1. **Proof is a live pid, and the age of a beat is only a fallback.** The
   hook records the `claude` process id. The host daemon checks it with
   `kill(pid, 0)` every few seconds. A pid that is reused is caught by also
   recording the process's start time. The age is used only for a beat from
   another machine, which is shown as `cannot tell`
   (`.claude/rules/negative-checks.md` rule 4).
2. **Activity comes from more hook events.** `PreToolUse` and `PostToolUse`
   beat with the tool and a short target (`Edit hub/page.js`), throttled to
   one write a second. `Stop` means idle. `Notification` means it is waiting
   on a permission prompt, which is `needs-you`.
3. **The binding is explicit.** `/spec-start`, `/spec-next`, `/spec-resume`
   and the hub's assign (`feat-hub-assign`) write `spec` into the session's
   roster entry. The working directory stays as a fallback when there is no
   binding. A session can hold one spec, and a second session that binds the
   same spec is refused with the holder's name.
4. **The daemon owns the roster and the spec list.** `skitterspec host`
   watches the beats folder and the project's `specs/` (and spec branches
   under `land.specDocs: "branch"`). It keeps both in memory, so the hub
   never waits on the 26s board read. Rejected: a Claude session as the
   controller.
5. **Agents register themselves**, with no join step. Every session in agent
   mode beats, as now.

## Solution overview

`agent-beat.cjs` adds `pid`, `pidStart`, `tool` and `spec` fields, and fires
on the tool events. The host daemon's roster reads the beats, checks the
pids, and computes each agent's state. It joins the open asks, reviews and
steps from the project's stores to mark `needs-you`. It serves
`/agents` and `/specs` to the hub. The hub's agents view and Running group
read from the roster instead of from beat age and folders.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Hook | update | agent-beat: +pid, pidStart, tool, spec; PreToolUse/PostToolUse events |
| CLI command | add | `skitterspec host agents\|specs [--json]`, `skitterspec agent bind <spec>` |
| Service | update | host daemon: roster, pid checks, spec index, fs watch |
| Business rule | update | running = live agent bound to spec; gone on dead pid |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Beat carries pid, activity, binding | ✅ | [01-beat-pid-activity.md](01-beat-pid-activity.md) |
| 2 | Host roster and spec index | ✅ | [02-host-roster.md](02-host-roster.md) |
| 3 | Hub reads the roster | ✅ | [03-hub-reads-roster.md](03-hub-reads-roster.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created.
- 2026-12-10 — Phase 1: the beat records PreToolUse but not PostToolUse,
  and `Notification` stays `waiting` (its event marks needs-you in phase 2).
  On Windows the pid lookup runs in a detached helper, because PowerShell
  took 4.5s in the VM. Bindings live in `<hub state>/bindings/`, and
  `skitterspec agent` is allowlisted in the docs-claims test until phase 3.
- 2026-12-10 — Phase 2: a spec held only by an agent nobody can vouch for
  (no pid, another machine) is a sixth group, `unconfirmed`, rather than
  `running` or `no-agent`. Each beat now carries its `repo` (the primary
  checkout, read from `.git`), which is how the host tells its own agents
  from another project's. With no host running, `host agents|specs` compute
  the same answer on the spot, without the needs only the host reads.
  Agent mode is off in every project on this machine, so no beats exist yet;
  the manual steps turn it on in the worktree.
- 2026-12-10 — Phase 2's manual run with real Claude Code tabs: a tab
  closed with Cmd+W ends cleanly (SessionEnd) and leaves the list, so `gone`
  is only for a session that dies without saying so. An idle tab's "waiting
  for your input" Notification was read as a permission prompt; the beat now
  records `notice` and only `permission` is needs-you. Sessions are named at
  their first prompt, so an untouched tab shows its id; phase 3 names it at
  start.
- 2026-12-10 — Phase 3: the hub proves agents from the heartbeat files
  itself instead of asking each project's host, since most projects run no
  host. The board's Running rows with no proven agent move to a new In
  progress group. Naming a session at start moved out to a follow-up: it
  needs the installed session-title hook's matcher migrated.
- 2026-12-10 — Completed; all phases done, tests green. Naming a session at
  start continues as `feat-agent-names-at-start` (#557).
