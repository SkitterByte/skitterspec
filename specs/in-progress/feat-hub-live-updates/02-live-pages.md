---
github_issue_id: "#533"
---

# Phase 2 — Live pages: hub and spec page ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** no page needs a reload, and none loses what you were typing.

## Tasks

- [ ] Small client: subscribe, swap `data-live` sections, keep focus and input
- [ ] Reconnect banner with "last heard <time>", and a 10s poll fallback
- [ ] Spec page: replace the 5s reload loop with the client
- [ ] Update `docs/hub.html` and `docs/review.html`; `docs-freshness verify`
- [ ] Tests (`specpage-live.test.js`): a draft answer survives a new question,
      and the banner shows when the stream is dropped; `pnpm build && pnpm test` green

## Manual steps

- [ ] Open the hub on your phone, then start and stop a turn in a terminal tab
  - Where: phone + any terminal
  - Result: the agent's state changes on the phone within 2s, with no reload
