---
github_issue_id: "#525"
---

# Phase 5 — Windows and docs 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress
> **Blocked on:** release: the next @skitterbyte/skitterspec release with `skitterspec host`, for the Windows VM run
> **Proven by:** the manual step below, run against that release in an npm-installed VM project

**Goal:** the host runs on Windows, and the docs describe hosting, pairing
and the Questions tab.

## Tasks

- [x] Run the host's tests in the Windows CI suite; fix what differs.
      68 of 68 pass in the Windows VM (2026-12-10); the state-directory test
      now compares paths portably
- [x] Update `docs/hub.html`, `docs/review.html`, `docs/reference.html` and
      `docs/runbook.html`; stamp each with `node scripts/docs-freshness.js
      verify <page>`
- [x] Remove the `host` entry from `TOP_LEVEL_UNDOCUMENTED` in
      `scripts/docs-claims.test.js` once a page names `skitterspec host`
- [x] `pnpm test` green

## Manual steps

- [ ] Start and finish a toy spec from the hub with the host in the Windows VM
  - Where: `vm skitterspec host start` in an npm-installed project in the VM;
    the hub on your phone
  - Result: the session runs, its question and verdict round-trip, and the
    main guard refuses a write on the base branch
