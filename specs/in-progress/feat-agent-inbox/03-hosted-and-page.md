---
github_issue_id: "#540"
---

# Phase 3 — Hosted delivery and the message box ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the agent page can message any agent, CLI or hosted.

## Tasks

- [ ] Host: a live hosted session gets the message on stdin; an ended one gets
      it in its resume prompt
- [ ] Agent page: message box for paired devices, plus a queued/delivered list
- [ ] Update `docs/hub.html`, `docs/reference.html` and `docs/runbook.html`;
      `docs-freshness verify`
- [ ] Tests (`host-inbox.test.js`); `pnpm build && pnpm test` green
