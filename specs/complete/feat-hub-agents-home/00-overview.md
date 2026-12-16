---
github_identifier: "#544"
github_url: "https://github.com/SkitterByte/skitterspec/issues/544"
---

# Hub home: Needs you, then projects → agents and specs

> **Type:** Feature
> **Name:** feat-hub-agents-home (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/544
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/src/hub/page.js, packages/common/src/hub/server.js, packages/common/src/hub/data.js, packages/common/assets/hub/ (css), docs/hub.html
> **Epic:** epic-hub-agents
> **Waits on:** feat-agent-feed, feat-hub-followups
> **Docs:** hub

## Summary

The hub opens on what needs you across every project, then each project's
agents (working, idle, needs you) and its specs by status. Every agent is
one tap from its feed page, and every spec from its spec page. The five
places the hub has today go away.

## Problem

The hub has five places (Now, Today, Parked, Projects, Agents), each a
different cut of the same board, and finding a given agent or spec means
guessing which one to open. None of them starts from the question you
actually have: what is running, and does anything need me?

## Acceptance criteria

- The home page has a Needs-you strip (every agent with an open need, across
  projects, oldest first), then one section per project: agents, then specs
  grouped Running / In progress, no agent / Backlog / Parked / Done today,
  then its Ideas with "Spec it" (proven by `node --test packages/common/test/hub-home.test.js`).
- Every project in the registry from `feat-hub-followups` is listed, and every
  spec in every bucket, from the host's spec index. A
  project whose host doesn't answer says so and lists no guesses (proven by
  `hub-home.test.js`).
- The tab title and favicon carry the Needs-you count, and update live
  (proven by `hub-home.test.js` and phase 2's manual step).
- The old places' URLs redirect to home (or to the agent or spec they named),
  so saved links keep working (proven by `node --test
  packages/common/test/hub-routes.test.js`).
- It is usable one-handed on a phone: no horizontal scroll at 375px, and
  tap targets of at least 44px (proven by phase 2's manual step).

## Decisions

1. **One home, two other pages.** Home, the agent feed and the spec page.
   Today and Parked become filters on a project's spec list. Rejected:
   adding an agents place beside the old five, which keeps the clutter.
2. **Needs you is the top of everything.** It is the reason you open the
   hub. Each entry names the agent, the spec and the need, and opens the
   agent page.
3. **No data from guesses.** Agents and specs come from the host roster and
   spec index (`feat-agent-liveness`). The board read is only a labelled
   fallback.
4. **The restyle's visual language is kept** (`feat-hub-restyle` tokens and
   icons). This changes what is shown and where, not the palette.

## Solution overview

`renderHubPage` is replaced by a home renderer with live sections from
`feat-hub-live-updates`: `needs`, and per project `agents:<p>` and
`specs:<p>`. Project sections collapse, and a project with a need opens
first. The old view routes redirect. The day digest (`todo`) stays a CLI
command, and its hub view is dropped.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub `/`: Needs you, then projects → agents and specs |
| Route/UI | remove | Now, Today, Parked, Projects and Agents places (redirected) |
| Route/UI | update | tab title and favicon carry the Needs-you count |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Home renderer and old-route redirects | ✅ | [01-home.md](01-home.md) |
| 2 | Live badges, phone layout, docs | ✅ | [02-badges-phone-docs.md](02-badges-phone-docs.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created.
- 2026-12-10 — Waits on `feat-hub-followups`. Projects come from its registry, and its Ideas list and "Spec it" move into each project's section here.
- 2026-12-16 — Phase 1: the branch was rebased onto `main` before building, since `feat-agent-feed` and `feat-hub-followups` had landed after it forked.
- 2026-12-16 — Phase 1: a spec's page in the hub is the existing item at `?row=<project>/<spec>` (the spec's page framed in the hub, with a Check's answers beside it), so `?row=` is kept, not redirected. Projects with no specs come from a new `projects` list on `status --board --json`; an older engine falls back to the projects its rows name.
- 2026-12-16 — Phase 1: products are a badge on each spec inside its project, replacing the per-product sidebar and filters. "In progress, no agent" stays folded, as `feat-agent-liveness` had it. The phone's bottom bar is gone with the places; phase 2 owns the phone layout. Today shows Running and Done today; Parked shows Parked.
- 2026-12-16 — Phase 2: the manual steps were written out in full (restart the hub, then three phone checks), since the hub runs the primary checkout's engine and needs the branch live first. All five passed on the phone.
- 2026-12-16 — Completed; all phases done, tests green apart from `specpage-live.test.js`'s sidecar-watcher test, which fails the same way on `main`.
