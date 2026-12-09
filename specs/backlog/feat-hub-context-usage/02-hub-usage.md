---
github_issue_id: "#518"
---

# Phase 2 — The hub shows limits and agents' context ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the hub's main page always shows the 5h and 7d donuts, and every
agent carries its context donut.

## Tasks

- [ ] Add `hub/usage.js`: read `<hub>/usage/` (ok / unreadable / none), pick
      the freshest limits, treat a passed `resetsAt` or a snapshot over 2h
      old as cannot-tell; comment what would fool it
- [ ] Join context to agents by session id in `hub/agents.js`/`hub/data.js`
- [ ] Add a donut renderer (SVG, neutral / amber at 60 / red at
      `hub.usageWarnAt`) shared by the hub and the spec page
- [ ] Draw the strip at the top of the hub main page, with reset times, and
      "cannot tell" with the reason when there is no fresh snapshot
- [ ] Draw the context donut on agent rows and on the agent badge of spec rows
- [ ] Update `docs/hub.html` and `docs/reference.html`; run
      `node scripts/docs-freshness.js verify hub reference`
- [ ] Extend the hub tests: fresh, stale, missing and unreadable snapshots;
      an agent with no snapshot draws no donut
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done
