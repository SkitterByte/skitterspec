---
github_identifier: "#581"
github_url: "https://github.com/SkitterByte/skitterspec/issues/581"
---

# Stall watchdog: a run that stops early becomes a need

> **Type:** Feature
> **Name:** feat-run-stall-watchdog (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/581
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/host/ (server.js, roster.js), packages/common/src/env/ (needs.js, run.js, specpage.js), packages/common/src/hub/ (agentpage.js, page.js, data.js), docs/hub.html, docs/reference.html
> **Run:** auto
> **Epic:** epic-unattended-runs
> **Waits on:** none
> **Docs:** hub, reference

## Summary

A run that stops with phases left and nothing asked of you is no longer shown
as ended. The host resumes a hosted session once on its own. If it stops
again, the spec shows a "Stopped early" need with the reason and a Resume
button.

## Problem

`host/server.js` `afterTurn` sets a session to `ended` whenever its turn ends
with no review, question or steps owed. A usage limit, an error result, or a
model that ended its turn half-way through a phase all look the same as a
finished run. `lastResult` is stored and never shown. A CLI tab has the same
hole: it goes idle with its run still active, and the roster calls it idle.
So the only way to know a run died is to look at its terminal.

## Acceptance criteria

- A hosted session whose turn ends with an active run record, phases left and nothing owed is `stalled`, never `ended` (proven by `node --test packages/common/test/host-stall.test.js`).
- The host resumes that session once with a fixed prompt; a second stall in the same run is not resumed (proven by `host-stall.test.js`).
- A stalled spec is a need of kind `stalled` on the roster, the agent page and the spec page, carrying the session's last result in one line (proven by `node --test packages/common/test/needs-stalled.test.js`).
- Resume on that need continues the same session, hosted or CLI tab, and needs a paired device (proven by `needs-stalled.test.js`, phase 2's self-checks and its phone step).
- An idle CLI tab bound to a spec with an active run and nothing owed for 2 minutes is the same need (proven by `needs-stalled.test.js` with a fake clock).
- A run that ended, a session waiting on a verdict, and a supervised spec with no run record raise nothing (proven by stays-silent cases in both test files).

## Decisions

1. **The run record is the positive signal.** A stall is "the record says active, phases remain, nobody is working and nothing is owed". Rejected: reading the result subtype alone, which cannot tell a clean early stop from a finished run.
2. **Resume once, then ask.** One automatic resume per run, recorded on the session. A usage limit fails the resume at once, which is the second stall and becomes the need. Rejected: back-off retries (can loop and spend tokens unseen), and always asking (most early stops are a model ending its turn).
3. **The resume prompt is fixed text**: `/spec-next`, plus one sentence saying the run stopped early. No page text reaches the session, as with every hosted verb.
4. **A CLI tab is never resumed automatically.** The host does not own it. Its need appears after 2 idle minutes, and Resume sends `/spec-next` through its inbox, which its `agent wait` wakes on.
5. **Cannot-tell stays quiet.** An unreadable run record, or a roster entry with no proven process, raises no stall. It is shown as it is today.
6. **A `failed` session is the same need.** A session that could not start (`claude` not found) shows its error under the same kind.

## Solution overview

`afterTurn` asks `spec-env run status <spec> --json` when nothing is owed. An
active record with an unfinished phase makes the session `stalled`, with
`stall: { reason, at, resumed }`. The first time, the host enqueues a resume
of the same session id. `env/needs.js` gains a `stalled` kind, raised from the
host's session record or from an idle bound agent past the threshold. The
agent and spec pages render it as a card: the reason, when, and Resume, which
posts to the host's existing `/run` with `resume`, or queues the inbox
message for a CLI tab.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Host state | add | session state `stalled`, `stall { reason, at, resumed }` |
| Business rule | add | one automatic resume per run; none for a CLI tab |
| Need kind | add | `stalled` in `needs.js`, roster, agent page, spec page, hub rows |
| CLI command | update | `spec-env sandbox up --claude <path>`; `spec-env needs --host-state <dir>` |
| Endpoint | update | host `POST /run` resume carries the session id of a stalled or failed session |
| CLI command | update | `skitterspec host status` and `status --board` show `stopped early` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The host tells a stall from an ending, and resumes once | ✅ | [01-detect-and-resume.md](01-detect-and-resume.md) |
| 2 | The stalled need, on every page, with Resume | ✅ | [02-stalled-need.md](02-stalled-need.md) |

## Open questions

- None

## Changelog

- 2026-12-11 — Spec created. Grilled: resume once, then ask.
- 2026-12-11 — Phase 1: "phases left" is read as the run record still being
  active, since a run closes its record after its last phase. A stop the run
  recorded during the turn (a blocker, an epic wait) is not a stall.
  `status --board` reads no hosted sessions, so its line moves to phase 2,
  where the need reaches it.
- 2026-12-11 — Phase 2: the spec page shows a notice saying where Resume is,
  not a button. A write into a session goes through the hub, which checks
  the device is paired, and `feat-hub-thread` is rewriting that pane's forms.
  The run record gains `resumedAt`, so a stop recorded before the run was
  picked up again is not read as standing. The board files a stalled run as
  a Look, ahead of "building". The manual step's kill takes the newest
  hosted session only, so other projects' sessions are left alone.
- 2026-12-14 — Phase 2: the manual step became six. A kill run on its own
  matched nothing: no hosted session was working, and the running host had
  been started before this spec, so it would have resumed nothing either.
  The steps now restart the host on this branch and start a run first.
- 2026-12-15 — Reviewed vs codebase: every built task holds (stall
  detection, `stalled` need, agent/hub/spec-page renders, `resumedAt`, both
  test files). Main moved 41 commits and added `## Self-checks` and
  `spec-env sandbox`, which forbid `pkill` and the operator's own host in a
  drill. Phase 2's manual steps 1–4 became sandbox self-checks, steps 5–6 one
  phone step. New tasks: bring main in (stamp-only conflicts in hub and
  reference), write and run the self-checks.
- 2026-12-15 — Phase 2 finished. Rebased onto main (only the docs
  conflicted; main's text kept with this spec's additions). The drill runs
  no real `claude`: `sandbox up` gains `--claude <path>`, and the drill uses
  `scripts/stub-claude.cjs`. It lives outside `test/` because the runner
  would run it there and it never exits. The drill found a real gap:
  `spec-env needs` read the operator's host sessions, so a sandbox host's
  `/needs` missed its own stall. The host now passes `--host-state`. All 7
  self-checks pass. The phone step stays open.
- 2026-12-15 — Auto run ended (pause): phase 2 built, commit `ff537b82`.
  Compacted once, during phase 2. One phone step deferred.
- 2026-12-15 — Completed; all phases done, tests green (6385 passed).
  Deferred: phase 2's phone step (press Resume on a real "Stopped early"
  card), which needs a real run to stop early. Docs check: added the
  stopped-early line to review.html, re-read index.html.
