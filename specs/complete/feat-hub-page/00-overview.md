---
github_identifier: "#454"
github_url: "https://github.com/SkitterByte/skitterspec/issues/454"
---

# The hub page: every project's work on one read-only page

> **Type:** Feature
> **Name:** feat-hub-page (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/454
> **Area:** packages/common/src/hub/ (new), packages/common/src/cli.js, packages/common/src/env/{board,inflight,serve}.js, packages/common/src/tada/{todo,serve,page}.js, packages/common/assets/{review,commands}, docs/
> **Epic:** epic-hub
> **Waits on:** none
> **Docs:** hub, reference

## Summary

`skitterspec hub` starts one server per machine. Its page lists every spec in
flight across projects as Needs you, Running, Waiting and Done, with
yesterday's recap and today's pick-up. The link stays the same across
restarts. It is read-only.

## Problem

The board, the morning to-do and the due waits each answer part of "what is
going on", in a terminal, per run. Each project's review server has a link of
its own that changes when it restarts, so nothing can be bookmarked. See
`epic-hub` for the wider picture.

## Acceptance criteria

- With two projects holding specs in flight, the hub page lists both
  projects' rows in the board's four groups (proven by
  `node --test packages/common/test/hub-page.test.js`).
- The hub's URL is the same after `skitterspec hub stop` and
  `skitterspec hub start` (proven by `hub-server.test.js`: start, read url,
  restart, compare).
- A wait that is `due` or `ask` appears under Needs you, and one that is not
  yet due appears under Waiting with its date (proven by
  `hub-page.test.js`).
- A project that cannot be read is named as such and contributes no rows
  (proven by `hub-page.test.js`, the stays-silent pair included).
- Every non-GET request is refused (proven by `hub-server.test.js`: POST
  to any path answers 405).
- The page opens from a phone on the LAN or tailnet (proven by
  `skitterspec hub url` printing `local`, `network` and `remote`, and the
  phase 3 manual step).

## Decisions

1. **State lives in `~/.skitterspec/hub/`.** The engine has no machine-level
   directory today; every state file sits in a project's `.spec-env/`. A hub
   that belongs to no project needs one.
2. **The token is minted once and kept**, 16 random bytes, in the hub's
   settings file. `skitterspec hub rotate` mints a new one. Rejected: a token
   per start, as the review server does, because a bookmark is the point.
   The longer token pays for the longer life.
3. **Nothing is stored on disk, and the page says when it was read.** The
   plan was a render per request, as `env/serve.js` does. The reads proved
   too slow for that (see phase 3's notes), so the last answer is kept in
   memory and refreshed in the background.
4. **The data is the CLI's own answer.** The hub runs
   `skitterspec status --board --all-projects --json` and
   `skitterspec todo --all-projects --json`, as `tada/serve.js` runs the
   digest. The page and the terminal then cannot disagree. The board already
   carries the due waits.
5. **Projects are found the way the board finds them.** No registry of
   projects is added.
6. **A row links to its project's review page only when that server is up.**
   Otherwise it names the command to start it. The hub starts nothing.
7. **Design first.** Phase 1 is a static mock-up of the hub and of the
   per-spec page (`feat-spec-page-questions` builds the latter). It is
   reviewed before any page is built. Rejected: plain first, design later.
8. **Bound and guarded as the review server is**: the token is the first path
   segment, a wrong one is `notfound`, and LAN and tailnet tiers are offered
   the same way.

## Solution overview

`packages/common/src/hub/` holds `server.js` (routing, token, tiers; pure
functions plus a `require.main` entry the CLI supervises), `data.js` (runs
the three CLI reads and merges them into one model) and `page.js` (renders
it). `skitterspec hub <start|stop|status|url|rotate>` drives it.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `skitterspec hub <start\|stop\|status\|url\|rotate>` |
| State dir | add | `~/.skitterspec/hub/` (settings, pid, log) |
| Route/UI | add | `/<token>/` hub page |
| Slash command | add | `/spec-hub` prints the hub's URLs |
| Docs page | add | `docs/hub.html` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Design the hub and the per-spec page | ✅ | [01-design.md](01-design.md) |
| 2 | The hub server | ✅ | [02-hub-server.md](02-hub-server.md) |
| 3 | The hub page | ✅ | [03-hub-page.md](03-hub-page.md) |

## Open questions

None.

## Changelog

- 2026-12-07 — Spec created.
- 2026-12-07 — Completed; all phases done, tests green.
- 2026-12-07 — Phase 3 manual step done: the page was read on a phone and
  looked right.
- 2026-12-07 — A full design came back after phase 1 (session numbers, a
  desktop layout, one step per screen). It supersedes layout choices 1 and 5
  in 01-design.md. This spec ships the one-column page as built;
  `feat-hub-restyle` applies the design.
- 2026-12-07 — Phase 3: decisions 3 and 4 and one acceptance criterion
  changed after measuring the reads (board 26s, to-do 249s): the page serves
  the last read from memory, and due waits come from the board. Backlog specs
  moved to their own group.
- 2026-12-07 — Phase 2: the reference page documents `skitterspec hub` now,
  ahead of phase 3, because the docs-claims test requires every top-level
  command to be named on the site.
- 2026-12-07 — Phase 1: the hub is tabs over one list and the spec page is
  tabs, with steps as an accordion (01-design.md, Notes). The spec page's
  Steps tab was added to the design after `feat-spec-page-questions` gained
  its manual-steps phase.
