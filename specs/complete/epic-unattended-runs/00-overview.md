---
github_identifier: "#580"
github_url: "https://github.com/SkitterByte/skitterspec/issues/580"
---

# Unattended runs: start a spec, leave it, and trust what comes back

> **Type:** Epic
> **Name:** epic-unattended-runs (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/580
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/host/, packages/common/src/hub/, packages/common/src/env/{run,reviewers,needs,specpage}.js, packages/common/assets/skills/spec-next/autonomous.md, packages/common/assets/hooks/agent-inbox.cjs, packages/relay/
> **Lanes:** 2
> **Docs:** none: an epic holds no code; each member names its own pages

## Summary

A spec started on auto runs to its end without anyone watching a terminal.
A run that stops early says so, a need reaches your phone, each phase is
checked by a reviewer that did not write it, and you can pause, stop or
redirect a run from the hub.

## Problem

`epic-hub-agents` made the hub show what is really running. It did not make a
run safe to leave. Reviewed against the code on 2026-12-11:

- A hosted session whose turn ends with nothing owed is recorded `ended`
  (`host/server.js` `afterTurn`), so a usage limit, an error or a model that
  simply stopped reads as finished.
- Nothing reaches you unless the hub page is open. The only push is the CLI's
  `PushNotification` in `spec-next/autonomous.md`.
- An auto run commits whatever its own tests pass. Reviewer findings are
  "recorded on the snapshot and never acted on", and this repo configures no
  reviewers.
- The hub can message an agent but cannot pause or stop one, short of killing
  a hosted process.
- Every test is in-process with stubs. No test drives a real session through
  start, auto, stop and wake, so hub regressions are found by hand on a phone.

## Acceptance criteria

- A run that stops early with phases left is a need within 60s, never
  `ended` (proven by `feat-run-stall-watchdog`).
- A new need reaches a paired phone with the hub page closed (proven by
  `feat-needs-push`).
- An auto run does not commit a phase while an independent reviewer holds a
  blocking finding against it (proven by `feat-auto-review-gate`).
- A run can be paused, stopped and resumed from the spec's page, on a hosted
  session and on a CLI tab (proven by `feat-hub-run-controls`).
- One command builds a toy spec end to end with a real session and reports
  each state it passed through, with stall and kill drills (proven by
  `feat-run-canary`).
- An auto run stops only for what a person alone can do, and asks for it
  once, at its end (proven by `feat-run-self-checks`).
- Every answer goes through one reply box with a live receipt (proven by
  `feat-hub-thread`), and the hub, review servers and relay come up with one
  command (proven by `feat-one-command-up`).

## Decisions

1. **A second epic, not more members of `epic-hub-agents`.** That epic is
   about seeing; it has two members left (`feat-hub-assign`,
   `feat-hub-agents-home`) and closes on them. This one is about leaving a run
   alone. Rejected: one epic for everything outstanding, which would reopen a
   nearly finished epic and blur what each proves.
2. **The epic is the priority list.** Members are numbered in the order to
   work them, and `/spec-epic-next` names what can start. No list is kept
   outside the repo. `Waits on:` is written only where one member really needs
   another, so where two members are independent the number is the tiebreak.
3. **The order is about trust, cheapest first.** The watchdog is first: every
   other member assumes a run that is not working is asking for something.
   Push is second, since a need nobody hears is a stall by another name. The
   review gate is third: it is what makes the output worth trusting, and it is
   the largest. Controls follow the thread's reply box. The canary is last
   because it tests the others.
4. **Hosted sessions are the default substrate for unattended runs.** A CLI
   tab's permission prompt cannot be answered from the hub; a hosted session's
   can. Members support both where they can, and say so where only hosted
   works.
5. **`feat-hub-thread` and `feat-one-command-up` join as they are.** Both were
   written standalone on 2026-12-11 and are already in flight or ready. Each
   gains an `Epic:` header on its own branch, by its own session.
6. **New members run auto, ending on pause.** This is the mode the epic is
   making trustworthy, so its own members exercise it.

## Members

| # | Spec | Waits on |
|---|------|----------|
| 1 | `feat-run-self-checks`: runs check their own work; a person's steps are asked once, at the end | none |
| 2 | `feat-run-stall-watchdog`: a run that stops early becomes a need | none |
| 3 | `feat-run-canary`: a real end-to-end run with stall and kill drills | `feat-run-self-checks phase 3`, `feat-run-stall-watchdog` |
| 4 | `feat-auto-review-gate`: an independent reviewer gates each auto phase | none |
| 5 | `feat-needs-push`: Web Push from the relay when a need appears | none |
| 6 | `feat-hub-thread`: the spec page as one thread with one reply box | none |
| 7 | `feat-hub-run-controls`: pause, stop and resume from the reply box | `feat-hub-thread phase 2` |
| 8 | `feat-one-command-up`: one command brings everything up | none |

Its progress is its members'. This epic has no phases of its own.

## Open questions

- None

## Changelog

- 2026-12-11 — Epic created from the project review of the same day. Grilled:
  Web Push through the relay; a blocking finding is fixed and re-reviewed up
  to the fix limit, then stops the run; a stalled hosted run is resumed once,
  then asked about; new members run auto and pause at the end.
- 2026-12-14 — Reordered after a second review. Every stop on record (4 of
  4) was "stopped at its manual steps", and most of those steps were commands
  an agent could run. `feat-run-self-checks` is added as member 1. The canary
  moves to 3 and takes over the watchdog's live drill, which had been a
  manual step. The review gate is 4 and push is 5: push matters less once a
  run stops less. The hub members (6 to 8) and `epic-hub-agents` are paused
  until members 1 to 4 are complete. Decision 3's order is replaced by this.
- 2026-12-21 — Completed; all six members complete. `feat-needs-push`'s two phone steps are still to be checked once a relay with that build is running.
