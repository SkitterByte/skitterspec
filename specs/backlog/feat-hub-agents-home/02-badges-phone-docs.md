---
github_issue_id: "#546"
---

# Phase 2 — Live badges, phone layout, docs ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** you can tell from the tab whether anything needs you, and use it
on a phone.

## Tasks

- [ ] The tab title and favicon count update from the `needs` event
- [ ] Phone layout: no horizontal scroll at 375px, 44px targets
- [ ] Rewrite `docs/hub.html` for the new home; `docs-freshness verify hub`
- [ ] Tests; `pnpm build && pnpm test` green

## Manual steps

- [ ] Open the hub on your phone while an agent runs to a review
  - Where: phone
  - Result: the Needs-you strip and tab count appear without a reload; one tap
    reaches the verdict
