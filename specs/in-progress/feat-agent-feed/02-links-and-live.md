---
github_issue_id: "#536"
---

# Phase 2 — Cross links and live wiring ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the spec page and the agent page lead to each other and stay current.

## Tasks

- [x] Spec page header: "Agent: <name> →" or "No agent"
- [x] Agent page: `data-live` sections for the header, activity and each need
- [x] Update `docs/hub.html` and `docs/review.html`; `docs-freshness verify`
- [x] Tests (`specpage-agent-link.test.js`); `pnpm build && pnpm test` green
- [x] Turn agent mode on for skitterspec (`session.title: "agent"`, heartbeat hooks registered by `update`), so its sessions have agent pages

## Manual steps

- [x] Open SKS 1's agent page on your phone, from the link SKS 1 gives in its chat
  - Where: your phone
  - Result: SKS 1 · feat-agent-feed · Phase 2, with these steps listed as what it needs

- [x] Press Done on this step, on the agent page
  - Where: your phone, the agent page
  - Result: the page says Sent; this step folds to its title, and the Review need appears a few seconds later without a reload

- [x] Press Commit on the Review need
  - Where: your phone, the agent page
  - Result: the page says Sent, and SKS 1 commits phase 2
