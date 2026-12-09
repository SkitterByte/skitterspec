---
github_identifier: "#511"
github_url: "https://github.com/SkitterByte/skitterspec/issues/511"
---

# Hub-hosted agents — spike

> **Type:** Chore
> **Name:** chore-hub-hosted-agents-spike (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/511
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Area:** scripts/spikes/hub-host/ (new, throwaway), package.json (devDependency), this spec's Findings
> **Docs:** none: spike — throwaway code under scripts/spikes, nothing shipped; the follow-up feature updates hub

## Summary

Find out whether the hub can host one Claude agent session per spec through
the Claude Agent SDK. You would start a spec from the hub with no terminal
open, and its questions and review pages would come back to the hub. The
result is a written go/no-go and a follow-up feature spec, not shipped code.

## Problem

Every spec needs a CLI agent that someone starts by hand in a tab. A spec that
turns up new work mid-phase specs it in the same agent, which holds the first
spec up. And starting work from the hub isn't possible: with no agent running,
someone has to open a terminal, start one and point it at the spec. The aim is
for the hub to start, list and talk to a session per spec, scaling up and
down with the work. Four unknowns stand in the way: whether the SDK can run on
a subscription login, whether a hosted session keeps skitterspec's hooks and
skills, whether its questions can reach the hub, and whether the review gate
works with no terminal attached.

## Acceptance criteria

- A hosted session runs `/spec-next` on a toy spec in its own worktree, and
  that worktree's commit carries the phase (proven by `node
  scripts/spikes/hub-host/run.js <spec> next` and `git log` in that worktree).
- Login and billing are known: subscription or API key, with the measured cost
  of one phase run (proven by the Findings row, with the SDK's usage output
  quoted).
- Each hosted session appears in the hub as its own agent, and the main guard
  refuses an edit on the base branch from inside one (proven by `skitterspec
  hub` agents output listing two ids, and the guard's refusal quoted in
  Findings).
- A question raised in a hosted session is answered on the hub page, from a
  phone, and the session carries on with that answer (proven by phase 2's
  manual step result).
- A spec started from the spike page with no terminal open reaches its phase 1
  review page, and the verdict pressed there resumes it (proven by phase 3's
  manual step result).
- The same works on Windows, or the gap is named (proven by phase 4's Findings
  row from the VM run).
- A follow-up `feat-` spec exists, or the Findings say why there is none
  (proven by `ls specs/backlog`).

## Decisions

1. **Chore spike, not the feature.** Throwaway code plus written findings. The
   real hub feature is its own `feat-` spec, written from them. Code written to
   find out is never code shipped by accident.
2. **The spike lives in `scripts/spikes/hub-host/`, on loopback only.** It is a
   separate process bound to `127.0.0.1`, reusing skitterspec's existing
   `spec-env` commands and the ask/answer routes. No hub package code changes.
   The hub is reachable over LAN and tailnet, and a route that starts an agent
   must not ride along in a shipped package before its security is designed.
3. **Hosted sessions, not sub-agents.** Each spec gets its own SDK session
   with its own cwd and session id. Sub-agents share their parent's id, can't
   keep a `cd`, and report only to the parent, which is everything the hub
   needs to avoid.
4. **A fixed set of commands, never free text.** The spike page offers
   `start`, `next` and `resume` for a spec name the project knows. The
   follow-up feature keeps this rule over the network.
5. **If login needs an API key, record it and keep going.** Finish the phases,
   record the cost per phase run, and decide between option 4 (hosted) and
   option 1 (a terminal tab per spec) in the Findings with real numbers.
6. **Questions go through the existing ask channel.** `spec-env ask` and its
   claim already carry a question to the page and an answer back. The spike
   wires the SDK's question and permission callbacks into it rather than
   inventing a second channel.
7. **Rejected: option 1 first.** A hub button that opens a terminal tab is
   cheap, but it proves nothing about option 4, and option 4 is the target. It
   stays the fallback, named in the Findings if option 4 fails.

## Solution overview

`run.js <spec> <start|next|resume>` starts one Agent SDK session with its cwd
in the spec's worktree, the project's settings loaded (so `.claude/` skills,
rules and hooks apply), and a prompt fixed by the verb. Its question and
permission callbacks post through `spec-env ask` and block on the claim.
`server.js` is a loopback page listing the project's specs, with three buttons
that call `run.js` and a list of the sessions running. Each phase writes its
results into **Findings** below.

## Impact

_No external surface changes — a throwaway spike under scripts/spikes; the
follow-up feature owns any hub change._

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | One hosted session: login, hooks, skills, session id | ⬜ | [01-one-hosted-session.md](01-one-hosted-session.md) |
| 2 | Questions and permissions reach the hub | ⬜ | [02-questions-to-hub.md](02-questions-to-hub.md) |
| 3 | Start from a page, review gate, two at once | ⬜ | [03-launch-and-gate.md](03-launch-and-gate.md) |
| 4 | Windows, findings, follow-up spec | ⬜ | [04-windows-and-findings.md](04-windows-and-findings.md) |

## Findings

| Question | Answer | Evidence |
|----------|--------|----------|
| Login: subscription or API key? | — | — |
| Cost of one phase run | — | — |
| Project skills, rules and hooks load? | — | — |
| Distinct session id per hosted session? | — | — |
| Guards fire inside a hosted session? | — | — |
| Questions and permissions reach the page? | — | — |
| Review gate and wait work hosted? | — | — |
| Two sessions at once? | — | — |
| Windows | — | — |
| Verdict: option 4, option 1, or neither | — | — |

## Open questions

- None

## Changelog

- 2026-12-09 — Spec created.
