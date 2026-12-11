---
github_issue_id: "#536"
---

# Phase 2 — Cross links and live wiring ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the spec page and the agent page lead to each other and stay current.

## Tasks

- [ ] Spec page header: "Agent: <name> →" or "No agent"
- [ ] Agent page: `data-live` sections for the header, activity and each need
- [ ] Update `docs/hub.html` and `docs/review.html`; `docs-freshness verify`
- [ ] Tests (`specpage-agent-link.test.js`); `pnpm build && pnpm test` green

## Manual steps

- [ ] Run a spec in a tab, and on your phone open its agent page
  - Where: phone + any terminal
  - Result: it shows working, then the review need when the phase ends;
    pressing a verdict there wakes the tab
