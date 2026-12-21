---
github_identifier: "#653"
github_url: "https://github.com/SkitterByte/skitterspec/issues/653"
---

# A day-to-day runbook: what runs where, a day, and what to do when stuck

> **Type:** Chore
> **Name:** chore-daily-runbook
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/653
> **Author:** Reuben Greaves
> **Raised:** 2026-12-21
> **Area:** docs/runbook.html, docs/hub.html, docs/README.md
> **Docs:** runbook, hub

## Summary

The runbook page gains three sections: a picture of which processes run on a
machine and per project, a template for a working day driven from the hub,
and a triage table that maps every "is this stuck?" signal to the command
that confirms it and the action that clears it.

## Problem

`runbook.html` explains the autonomous approach and `hub.html` documents every
detail of the hub page, but neither says how the pieces run together. A
reader expects one process per project that spawns the agents. In fact there
is one hub per machine and, per project, a review server and a host that
starts lazily. Because of that gap, the hub looks inconsistent: `skitterspec
up` starts the hub and review servers but no host, and a project's host
appears only when a verb is pressed. Nothing tells a reader how to spend a
day with this, or how to tell a stuck run from a quiet one and what to do
about it.

## Acceptance criteria

- `runbook.html` has a "What runs where" section with a diagram naming the
  hub (one per machine), and for each project the review server, the host,
  the hosted `claude` sessions and the CLI tabs. For each it says who starts
  it, what it writes and where (proven by reading the page; the self-check
  in phase 1 greps for each process name).
- The section says plainly that `skitterspec up` does not start hosts, and
  what does (proven by `skitterspec up --json` showing no host key, quoted
  in the phase notes).
- `runbook.html` has an "A day" template: start of day, check-ins and end of
  day, each a short list of actions with the command or hub control
  (proven by reading the page).
- `runbook.html` has an "Is it stuck?" table where each row is a signal, the
  command that confirms it and the action. Every command the table names
  exists (proven by the phase 2 self-check, which runs each one's `--help` or
  a harmless read and expects no "unknown command").
- `hub.html` links to the new sections, and `node --test
  scripts/docs-freshness.test.js` passes (proven by that command).

## Decisions

1. **Rework `runbook.html`; add no new page.** It already owns "the day" and
   the board groups, so the new sections sit next to them. hub.html stays the
   reference and links across. Rejected: a separate `daily.html`, which would
   split "the day" across two pages.
2. **Docs only. `up` starting hosts is a follow-up spec.** This spec documents
   what happens today. Changing `up` is a behaviour change that needs its own
   grill.
3. **The stale host entry is a separate `/spec-bug`.** On 2026-12-21, `host
   status` listed the completed `feat-hub-thread` as "stopped early" because
   its run record still read active. The triage table lists it as a known
   false signal until that bug lands.
4. **Generic, with one VM variant.** The page is public, so the template
   assumes one machine, several projects and a phone on the tailnet or relay.
   A short note covers a checkout that lives in a VM.
5. **The triage table describes, it does not diagnose.** Each row is a signal
   as the hub or CLI words it, the read-only command that confirms it, then
   the action. A cannot-tell signal sends the reader to look, never to a
   destructive action (`.claude/rules/negative-checks.md` rule 4).

## Solution overview

New sections in `runbook.html`, in this order, after the hero and before "Set
up once":

- **What runs where.** An inline SVG with three layers. The machine layer is
  the hub, `~/.skitterspec/hub/`, the board read and the event relay. The
  project layer is the review server (tokenised link) and the host (loopback,
  control secret, `.spec-env/host/`). The session layer is hosted `claude`
  sessions (max `host.maxSessions`) and CLI tabs (heartbeat only). A table
  under the diagram gives, for each process: what starts it, what stops it,
  and where its state and log live. Then a short "why `up` starts no host"
  paragraph.
- **A day** (replaces the current "The day" lead-in and keeps its five
  groups): start of day (`skitterspec up --all`, `/spec-todo`, open the hub),
  check-ins (Needs you only, plan-limit rings, context rings), end of day
  (`/spec-tada`, park what waits, leave hosted runs running). Plus a VM note.
- **Is it stuck?** Signal → confirm → act, covering: Look / stopped early,
  not seen since, cannot tell, Answer not picked up, a review nobody is
  waiting on (Pick up), red context ring, a held spec, a canary failure, a hub
  showing an old read, and a host that isn't running. Finished with "when in
  doubt" steps: read the transcript, `skitterspec restart`, `/spec-resume`.

## Impact

_No external surface changes — documentation only._

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | What runs where, and the day template | ✅ | [01-what-runs-where.md](01-what-runs-where.md) |
| 2 | Is it stuck? triage, cross-links, freshness stamps | ✅ | [02-stuck-triage.md](02-stuck-triage.md) |

## Open questions

- None

## Changelog

- 2026-12-21 — Spec created.
- 2026-12-21 — Follow-ups surfaced at the grill: `skitterspec up` could start
  this project's host (a feature spec), and `host status` keeps a completed
  spec as "stopped early" (a `/spec-bug`). Both are out of scope here.
- 2026-12-21 — Auto run: phase 1 (7c52596) and phase 2 (00d8db2), each
  cleared review in two rounds. Ended on pause, with no compactions.
- 2026-12-21 — Completed; all phases done, tests green.
