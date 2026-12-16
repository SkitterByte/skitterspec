---
github_issue_id: "#631"
---

# Phase 1 — List and set update.detect ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `/spec-settings` lists, explains and sets `update.detect`, proven
by `settings.test.js`.

## Tasks

- [ ] Add the `update.detect` entry to `ENTRIES` in
      `packages/common/src/settings/registry.js` (group Project, team,
      plain, env, `['update', 'detect']`, `bool`, `values: 'true, false'`).
- [ ] Add `settings.test.js` cases: listed with default `true`; set to
      `false` writes the file and reads back; a non-boolean is refused and
      writes nothing; not among the uncovered read-only keys.
- [ ] Name it in `docs/reference.html`'s settings row, then
      `node scripts/docs-freshness.js verify reference`.
- [ ] Run `pnpm build && pnpm test`: green before the phase is done.
