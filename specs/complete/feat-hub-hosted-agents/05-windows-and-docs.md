---
github_issue_id: "#525"
---

# Phase 5 — Windows and docs ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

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

- [x] Start and finish a toy spec from the hub with the host in the Windows VM
  - Where: `vm skitterspec host start` in an npm-installed project in the VM;
    the hub on your phone
  - Result: the session runs, its question and verdict round-trip, and the
    main guard refuses a write on the base branch
  - Done 2026-12-10 in `C:\Code\host-vmtest` with this build installed by
    `pnpm install:local --vm` and as a local devDependency: Start from the
    phone ran `claude.exe` as session `d21edae2`; its question was answered
    from the phone (`hooray`), the phase built with no prompts, and Commit
    woke the same session, which committed `a5dea29`. The main guard refused
    a Write on `main`. Found and fixed on the way: PowerShell sessions,
    Start on a backlog spec, pairing's landing place, a two-row phone bar
