---
github_issue_id: "#651"
---

# Phase 1 — Correct hub.html and guard it ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `hub.html` matches the bare-address hub, and a test keeps it so.

## Tasks

- [ ] Write `scripts/hub-docs.test.js`: fails on `/&lt;token&gt;/` before a
      hub route, `host pair` or `paired device` in `docs/hub.html`; passes on
      `docs/review.html`'s review-server tokens; names its blind spot
- [ ] Fix the tailnet HTTPS URL and the `?row=`, `p/`, `_events`,
      `_fragment` and `agent/` paths to the bare address
- [ ] Rewrite the link-cookie / `host pair` lines, the ⋯ menu's "pair a
      device" and "on a paired device" against the code's one access rule
- [ ] Leave relay pairing as it is
- [ ] `node scripts/docs-freshness.js verify hub`; `pnpm test` green
