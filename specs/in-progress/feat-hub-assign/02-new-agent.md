---
github_issue_id: "#543"
---

# Phase 2 — No free agent: + Agent and the new-tab command ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** when every agent is busy, the hub shows how to get another.

## Tasks

- [ ] "+ Agent" starts a hosted session with no verb (under `host.maxSessions`)
- [ ] Show the `claude` command for a new tab in this project
- [ ] Update `docs/hub.html` and `docs/reference.html`; `docs-freshness verify`
- [ ] Tests: no idle agent shows both, and the cap is respected; `pnpm build && pnpm test` green
