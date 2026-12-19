---
github_identifier: "#526"
github_url: "https://github.com/SkitterByte/skitterspec/issues/526"
---

# Agent-centred hub: see what is really running, step in only when asked

> **Type:** Epic
> **Name:** epic-hub-agents (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/526
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/src/hub/, packages/common/src/host/, packages/common/src/env/{agents,specpage,ask,review,board}.js, packages/common/assets/hooks/agent-beat.cjs, docs/hub.html
> **Lanes:** 2
> **Docs:** none: an epic holds no code; each member names its own pages

## Summary

The hub becomes a view of agents rather than spec folders. Each project lists
the Claude sessions that are really alive and what each is doing. You give a
spec to an idle agent, and it runs on its own until it needs you. Its page
then shows exactly that need, live, with a box to message it.

## Problem

The hub can't be trusted, and it's hard to use. Its **Running** group is
`specs/in-progress/`, a folder and not a process. A session is judged only
by the age of its heartbeat: "working" for two hours and "waiting" for a day.
So closed tabs read as running. The board is a 26s CLI read that you refresh
by hand. Questions, reviews and steps sit on tabs that move around and go
stale. You end up watching the CLI instead of letting specs run and coming in
only when one needs a steer.

## Acceptance criteria

- The hub calls a spec running only when a live agent is bound to it. An
  agent whose process has exited is never shown as working or idle (proven
  by `feat-agent-liveness`).
- Every hub and agent page updates within 2s of a change, with no reload
  (proven by `feat-hub-live-updates`).
- An agent's page shows "working", with its latest activity, or the one
  thing it needs from you, inline (proven by `feat-agent-feed`).
- A message typed on an agent's page reaches that session, whether it is
  mid-turn or idle (proven by `feat-agent-inbox`).
- An idle agent can be given a spec from the hub, and builds it with `--auto`
  (proven by `feat-hub-assign`).
- The hub home is a Needs-you strip, then projects → agents and specs
  (proven by `feat-hub-agents-home`).

## Decisions

1. **Agents are the unit, and they register themselves.** Every Claude
   session in a skitterspec project is an agent, named as now (`SKS 1`), with
   no join step. Rejected: an explicit `/hub-join`, which costs a step in
   every tab.
2. **The project's `skitterspec host` daemon is the controller.** It keeps
   the roster, proves each agent alive, lists every spec by status, and
   delivers messages. It is deterministic, costs no tokens and never guesses
   a status. Rejected: a Claude "control agent" per project.
3. **Running means a live agent bound to a spec.** A spec in
   `specs/in-progress/` with no agent is shown as "in progress, no agent",
   never as running.
4. **Hosted agents stay**, as "+ Agent". They register like a CLI tab, with
   the same feed page and inbox.
5. **Liveness comes first, and the order is about trust.** Everything else
   draws from the roster, so the roster has to be right before anything is
   built on it. Live updates come next, because the feed and the home page
   are both views of the stream. The feed and the inbox can run side by side.
   Assign needs both. The home page comes last, and it replaces Now, Today,
   Parked, Projects and Agents.
6. **Notifications stay in the hub** (badges, tab title, favicon count). A
   push to the phone is a later spec.

## Members

| # | Spec | Waits on |
|---|------|----------|
| 0 | `feat-hub-followups`: phone fit (stopgap), paired writes, project registry, ideas | none |
| 1 | `feat-agent-liveness`: roster, process-proven liveness, spec binding | none |
| 2 | `feat-hub-live-updates`: SSE stream, no reloads | `feat-agent-liveness`, `feat-hub-followups` |
| 3 | `feat-agent-feed`: agent page with needs inline | `feat-hub-live-updates` |
| 4 | `feat-agent-inbox`: messages into a running or idle session | `feat-agent-liveness`, `feat-hub-followups` |
| 5 | `feat-hub-assign`: give an idle agent a spec, run auto | `feat-agent-feed`, `feat-agent-inbox`, `feat-hub-followups` |
| 6 | `feat-hub-agents-home`: Needs you, projects → agents and specs | `feat-agent-feed`, `feat-hub-followups` |
| 7 | `feat-agent-names-at-start`: a tab is named when it starts | `feat-agent-liveness` |

Its progress is its members'. This epic has no phases of its own.

## Open questions

- None

## Changelog

- 2026-12-10 — Epic created.
- 2026-12-10 — `feat-hub-followups` joined as member 0 and runs first, alongside liveness. Its pairing helper, project registry and Ideas list are what inbox, assign and home build on. Its polling phase was cancelled in favour of `feat-hub-live-updates`.
- 2026-12-10 — `feat-agent-names-at-start` joined as member 7, a follow-up
  of `feat-agent-liveness`: an untouched tab showed on the hub by its id.
- 2026-12-19 — Completed; all nine members complete, tests green on main.
