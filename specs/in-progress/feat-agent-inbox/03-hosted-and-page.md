---
github_issue_id: "#540"
---

# Phase 3 — Hosted delivery and the message box ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the agent page can message any agent, CLI or hosted.

## Tasks

- [x] Host: a live hosted session gets the message on stdin; an ended one gets
      it in its resume prompt
- [x] Agent page: message box for paired devices, plus a queued/delivered list
- [x] Update `docs/hub.html`, `docs/reference.html` and `docs/runbook.html`;
      `docs-freshness verify`
- [x] Tests (`host-inbox.test.js`); `pnpm build && pnpm test` green

## Notes

- 2026-12-11 — A hosted session's messages are queued under its claude
  session id, like a CLI session's. Mid-turn, its own PostToolUse hook
  delivers them where agent mode is on. When a turn ends, the host writes them
  to the session's stream-json input. A waiting session is woken by them, the
  host checking every 2s. An interrupted one finds them in its resume prompt
  and is not woken.
- 2026-12-11 — The message box sits outside the live body, so a live swap
  never takes a half-typed message with it.
