---
github_identifier: "#541"
github_url: "https://github.com/SkitterByte/skitterspec/issues/541"
---

# Assign a spec to an idle agent from the hub

> **Type:** Feature
> **Name:** feat-hub-assign (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/541
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/src/hub/ (page.js, server.js, forward.js), packages/common/src/host/ (drive.js, verbs.js, command.js), packages/common/src/env/agents.js
> **Epic:** epic-hub-agents
> **Waits on:** feat-agent-feed, feat-agent-inbox, feat-hub-followups
> **Docs:** hub, reference

## Summary

On a project, you pick a spec and an idle agent, and the agent starts it.
It builds autonomously and stops only when it needs you. If no agent is
free, the hub says so and offers "+ Agent" (hosted) or the command to open
a new tab.

## Problem

Starting work means going to a terminal and typing `/spec-start`, even when
a tab is already open and idle. The hub's hosted verbs start a new headless
session every time, and never reuse an agent that is already there.

## Acceptance criteria

- Assign is offered only for an idle agent with no bound spec. A busy or
  bound agent isn't selectable (proven by `node --test
  packages/common/test/hub-assign.test.js`).
- Assigning sends the agent `/spec-start <spec> --auto --then pause`, or
  `/spec-resume <spec>` for one in flight, through its inbox. The agent binds
  the spec, and the hub shows it running (proven by `hub-assign.test.js`
  and phase 1's manual step).
- A spec already held by a live agent can't be assigned again (proven by
  `hub-assign.test.js`).
- Dropped with phase 2 (2026-12-18): with no idle agent, the page offers
  "+ Agent" and the `claude` command for a new tab. The row's hosted Start
  covers it.
- An agent can release its spec from its page ("Unassign"), which unbinds
  it and leaves the spec where it is (proven by `hub-assign.test.js`).
- Assigning comes only from the hub's own page: a POST from another origin
  is refused, as a message is (proven by `hub-assign.test.js`).

## Decisions

1. **Idle agents only, one spec each.** There is no queue. A busy agent
   finishes or releases its spec first. Rejected: queuing on a busy agent,
   which hides whether anything is happening.
2. **Hub assignments run `--auto --then pause`.** The run stops on a
   question, a blocker, manual steps, red tests or the end. Those are exactly
   the moments the agent page shows as a need.
3. **Assignment is a message.** It rides `feat-agent-inbox`, so a CLI tab and
   a hosted agent take it the same way, and the terminal shows the command
   it ran.
4. **The binding is confirmed, not assumed.** The hub shows "assigning…"
   until the agent's beat carries the spec, and "didn't take" after 60s.
5. **"+ Agent" reuses `skitterspec host`.** It starts a hosted session that
   registers like a tab and is then assigned the same way.

## Solution overview

A project's spec rows get "Assign ▾", listing its idle agents. The POST goes
to the host, which checks that the agent is idle and unbound and that the spec
is unheld. It queues the verb as an inbox message and records a pending
assignment. The roster clears the pending flag when the beat's `spec`
matches. "+ Agent" starts a hosted session with no verb, and the assign
follows once it registers.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Endpoint | add | hub+host `POST /assign` `{ spec, agent }`, `POST /unassign` (same origin) |
| Route/UI | add | Assign on spec rows, Unassign on the agent page, "+ Agent" |
| Business rule | add | one spec per agent; idle and unbound only; spec held once |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Assign and unassign through the inbox | ✅ | [01-assign.md](01-assign.md) |
| 2 | No free agent: + Agent and the new-tab command | ➖ | [02-new-agent.md](02-new-agent.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created.
- 2026-12-10 — Waits on `feat-hub-followups` for the shared pairing helper.
- 2026-12-17 — Phase 1: `/assign` lives on the hub (`_assign/<project>`,
  `agent/<project>/<name>/unassign`), not the host, beside the inbox
  message route it reuses; the host serves hosted sessions only. New
  `hub/assign.js`; host/ files untouched.
- 2026-12-17 — Idle also requires an armed `agent wait`, so the message
  wakes the tab rather than sitting until its next prompt. Unassign also
  queues an inbox note telling the agent to stop working the spec.
- 2026-12-18 — Rebased onto main's bare hub addresses (`fe046be2`, no
  tokens or pairing). The paired-device check is gone: assign and unassign
  are same-origin only, like a message, and whoever reaches the hub is in
  (feat-hub-easy-access). The unpaired → 403 test became a cross-origin
  → 403 test, and the row's "pair this device" line was dropped.
- 2026-12-18 — Phase 2 cancelled. Decision 5 assumed a hosted session could
  start with no spec and be assigned like an idle tab, but the host runs one
  session per spec and wakes only sessions waiting on their own spec. The
  direction is now hub-first with no tabs: the row's hosted Start already is
  "+ Agent", so a tab-rescue path is not worth building. Phase 1 stands for
  anyone who does run tabs. The criterion offering "+ Agent" and the
  new-tab command is dropped with it.
- 2026-12-18 — Completed; phase 1 done, phase 2 cancelled in place, tests
  green. hub.html and reference.html describe Assign and Unassign.
