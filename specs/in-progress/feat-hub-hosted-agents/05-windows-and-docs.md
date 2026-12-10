---
github_issue_id: "#525"
---

# Phase 5 — Windows and docs ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the host runs on Windows, and the docs describe hosting, pairing
and the Questions tab.

## Tasks

- [ ] Run the host's tests in the Windows CI suite; fix what differs
- [ ] Update `docs/hub.html`, `docs/review.html`, `docs/reference.html` and
      `docs/runbook.html`; stamp each with `node scripts/docs-freshness.js
      verify <page>`
- [ ] Remove the `host` entry from `TOP_LEVEL_UNDOCUMENTED` in
      `scripts/docs-claims.test.js` once a page names `skitterspec host`
- [ ] `pnpm test` green

## Manual steps

- [ ] Start and finish a toy spec from the hub with the host in the Windows VM
  - Where: `vm skitterspec host start` in an npm-installed project in the VM;
    the hub on your phone
  - Result: the session runs, its question and verdict round-trip, and the
    main guard refuses a write on the base branch
