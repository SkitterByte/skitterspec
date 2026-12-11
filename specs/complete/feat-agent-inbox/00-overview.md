---
github_identifier: "#537"
github_url: "https://github.com/SkitterByte/skitterspec/issues/537"
---

# Agent inbox: message a running or idle session from its page

> **Type:** Feature
> **Name:** feat-agent-inbox (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/537
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/assets/hooks/ (agent-beat.cjs, new inbox hook), packages/common/src/host/ (server.js, session.js, drive.js, pairing.js), packages/common/src/hub/ (server.js, forward.js, page.js), packages/common/src/env/review.js, packages/common/assets/rules/spec-planning.md
> **Epic:** epic-hub-agents
> **Waits on:** feat-agent-liveness, feat-hub-followups
> **Docs:** hub, reference, runbook

## Summary

You can type a message to any agent from its page, as if typing into its
terminal. A session that is mid-turn picks it up after its next tool call.
One that is idle is woken by it. Hosted agents get it through their input
stream.

## Problem

The hub's drive verbs are fixed (`start`, `next`, `resume` and so on), and
answers only reach a session that is waiting on a question. To steer a
running agent ("skip the docs for now", "use the existing helper") you have
to be at its terminal, which is the thing this epic is trying to get you
away from.

## Acceptance criteria

- A message posted for an agent is queued in that agent's inbox on its
  machine, needs a paired device token, and is refused for a gone agent
  (proven by `node --test packages/common/test/agent-inbox.test.js`).
- Mid-turn, the inbox hook hands queued messages to the session on its next
  `PostToolUse` as added context, and marks them delivered (proven by
  `agent-inbox.test.js` and phase 1's manual step).
- An idle CLI session is woken by a message within 5s, and its next turn
  starts with the message text (proven by phase 2's manual step).
- An idle session's single background wait wakes on a message, a review
  verdict or an answer, whichever comes first. One wait per session is armed,
  never two (proven by `node --test packages/common/test/agent-wait.test.js`).
- A hosted agent receives the message on its stream-json input, or on its
  next resume when its process has ended (proven by `node --test
  packages/common/test/host-inbox.test.js`).
- The agent page shows each sent message as queued, then delivered (proven
  by `agent-inbox.test.js`).

## Decisions

1. **Free text needs a paired device.** A message is a prompt into a session
   that can run code, so it takes the paired token from
   `feat-hub-hosted-agents`, checked through the shared `device()` helper
   from `feat-hub-followups` phase 3. The hub read link alone gets 403. This lifts
   that spec's "no prompt box" decision, deliberately, for paired devices
   only.
2. **Mid-turn delivery is a hook.** A `PostToolUse` hook drains the inbox
   into `additionalContext`, labelled as a message from the operator through
   the hub. Phase 1 confirms the hook can inject it, on macOS and Windows,
   before anything else is built on it.
3. **Idle delivery is one background wait.** At turn end the session keeps
   a single background `skitterspec agent wait` armed. It exits on a
   message, a verdict or an answer, and so wakes the session. The Stop hook
   checks for it and asks once for it to be armed when it is missing. This
   merges with the review wait rather than adding a second one. Rejected:
   delivering on the next turn only, because an idle tab would never see the
   message.
4. **The terminal keeps working.** Typing in the tab still works while the
   wait is armed. A message and a typed prompt both just start a turn.
5. **The inbox lives with the agent's machine**, under the hub state dir,
   one file per message, written atomically. Delivery marks the file and
   never deletes it before the page has shown it as delivered.

## Solution overview

`POST /agent/<project>/<name>/message` (paired) goes to the project's host,
which writes `<hub state>/inbox/<session>/<id>.json`. The new
`agent-inbox.cjs` hook runs on `PostToolUse`, reads the folder (a cheap
`readdir`), and returns the undelivered messages as context.
`skitterspec agent wait --since <t>` replaces the bare review wait for agent
sessions: it watches the inbox, the review store and the ask store, and
exits naming what arrived. For a hosted agent, the host writes the message
to the session's stdin, or keeps it for the resume prompt.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Endpoint | add | hub+host `POST /agent/<project>/<name>/message` (paired token) |
| Hook | add | `agent-inbox.cjs` on PostToolUse; Stop check for an armed wait |
| CLI command | add | `skitterspec agent wait --since <t>`, `skitterspec agent inbox [--json]` |
| Route/UI | update | agent page: message box, queued/delivered list |
| Skill/rule | update | turn-end wait: one `agent wait` covers verdict, answer and message |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Inbox store and mid-turn delivery | ✅ | [01-inbox-midturn.md](01-inbox-midturn.md) |
| 2 | Idle wake: one agent wait | ✅ | [02-idle-wake.md](02-idle-wake.md) |
| 3 | Hosted delivery and the message box | ✅ | [03-hosted-and-page.md](03-hosted-and-page.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created.
- 2026-12-10 — Waits on `feat-hub-followups` for the shared pairing helper (phase 3).
- 2026-12-11 — Branch rebased onto `main` before phase 1: it was forked
  before `feat-agent-liveness` and `feat-hub-followups` landed, so the code it
  waits on was missing.
- 2026-12-11 — Phase 1: the message route is the hub's
  (`POST agent/<project>/<name>/message`, paired device, even from this
  machine), and it writes the inbox itself. The hub and a CLI session share
  one machine and one state dir, so a hop through the project's host added
  nothing for a CLI agent; the host takes a message only for hosted sessions,
  in phase 3. `skitterspec agent inbox send` queues the same way from a
  terminal.
- 2026-12-11 — Delivery is a `<id>.delivered` mark created exclusively beside
  the message rather than a rewrite of it, so two hooks racing on parallel tool
  calls hand a message over once.
- 2026-12-11 — Phase 2: `agent wait` also wakes on a Steps press, so an agent
  session keeps exactly one wait whatever its turn is waiting on. The Stop
  hook asks only interactive sessions (`CLAUDE_CODE_ENTRYPOINT=cli`) to arm
  it; headless and hosted ones are left to the host.
- 2026-12-11 — Phase 3: a hosted session is woken by a message only while it
  is waiting; an interrupted or ended one is not restarted by a message and
  gets it in the prompt of its next resume.
- 2026-12-11 — Completed; all phases done, tests green.
