---
github_identifier: "#428"
github_url: "https://github.com/SkitterByte/skitterspec/issues/428"
---

# Wait states: gates, reminders, a board, proof phases

> **Type:** Epic
> **Name:** epic-wait-states (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/428
> **Area:** packages/common/src/env/{resume,nextaction,inflight,phases}.js, packages/common/src/tada/todo.js, packages/common/src/cli.js, packages/common/assets/{skills,rules,commands,hooks}
> **Lanes:** 2
> **Docs:** none: an epic holds no code; each member names its own pages

## Summary

A spec that is waiting on a release, a deploy or a soak period stays in view.
The wait says what kind it is, what proves it passed and when to ask again.
One board lists every spec across projects as Needs you, Running, Waiting or
Done. Post-deploy verification becomes a phase with a query and a human
sign-off.

## Problem

Real days include waits that autonomous mode does not model. A run stops at a
free-text `Blocked on:` line and nothing brings it back: `skitterspec status`
does not read the line, so a parked spec looks ready to build, and only
`/spec-todo` mentions it, on the mornings it is run. A wait on "five days after
the Prod deploy" has no clock, because nobody records the deploy. ereqs has
five such lines in flight today, all release or deploy waits. Post-deploy
checks are written as loose manual steps, and work that crosses two services
gets no push towards agreeing the contract first.

## Decisions

1. **An epic of four specs, not one spec.** Each member ships on its own, and
   the last two do not depend on the board. Rejected: one five-phase spec,
   where nothing ships until all of it does.
2. **Reminders are part of the wait, not a system beside it.** A reminder is a
   date on a `Blocked on:` line. A second store of reminders would disagree
   with the line it is about. So `feat-wait-reminders` carries both.
3. **`Blocked on:` is extended; no `gate:` field is added.** The line already
   stops `/spec-next` and an autonomous run, and `/spec-resume` already
   resumes from it. A second mechanism would have to be kept in step with it.
4. **Order.** `feat-wait-reminders` goes first because the board groups by
   the wait's state and the contract-first grill writes the wait's kind.
   `feat-proof-phases` needs neither and can start at once.
5. **Two lanes.** Three members edit `packages/common/assets/skills/spec/SKILL.md`,
   so at most two run together and `epic status` names the clashing pairs.
6. **Slot.** This goes into the weekly slot after the reject loop, not this
   week's bundle.

## Members

Progress is the members'. This epic has no phases of its own.

| Spec | Delivers | Waits on |
|------|----------|----------|
| `feat-wait-reminders` | Wait kind, `Proven by:`, event anchors, check-in dates, due reminders | none |
| `feat-proof-phases` | `## Proof` phase section, run by the agent, passed by a person | none |
| `feat-spec-board` | `/spec-board`: every spec across projects in four groups | `feat-wait-reminders` |
| `feat-contract-first-grill` | Grill asks for a contract phase across a service boundary | `feat-wait-reminders` |

## Open questions

None.

## Changelog

- 2026-12-03 — Epic created with four members.
- 2026-12-04 — Completed; all four members complete.
