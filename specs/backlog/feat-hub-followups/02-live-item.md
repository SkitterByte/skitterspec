---
github_issue_id: "#549"
---

# Phase 2 — Hub items update themselves ➖

> Spec: [00-overview.md](00-overview.md) · **Status:** Cancelled — `feat-hub-live-updates` owns live updates (SSE, with a poll fallback)

**Goal:** an open hub item shows a started session, a new question or an armed gate within about 5 s, with no reload.

## Tasks

- [ ] Add hub `GET /<token>/_state/<project>/<spec>`: token-admitted, returns `{hash}` over the row's group, hosted state, gate and open-question count
- [ ] Add an item script that polls every 5 s while visible, and on a changed hash fetches the item and swaps its row section, leaving the frame alone unless the page itself changed
- [ ] Stop polling while the document is hidden
- [ ] Add `hub-live.test.js` (hash changes on session start, question and gate; unchanged otherwise); `pnpm build` and `pnpm test` green
