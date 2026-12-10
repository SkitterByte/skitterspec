---
github_issue_id: "#532"
---

# Phase 1 — Event streams: host and hub ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a change in any project reaches every connected browser as an event.

## Tasks

- [x] Host: `GET /events` SSE emitting `roster`, `specs` and `needs` on change,
      with a 15s keep-alive comment
- [x] Hub: subscribe to each running host, re-subscribe on drop, and re-broadcast
      on its own `GET /events` (read token checked, same as pages)
- [x] Hub: `GET /fragment/<key>` returns one section's HTML
- [x] Tests (`hub-events.test.js`): event arrives under 2s, the token is
      required, a host that drops is re-subscribed, and a hub with no host
      emits nothing and stays quiet; `pnpm test` green
