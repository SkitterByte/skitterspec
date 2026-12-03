---
github_issue_id: "#424"
---

# Phase 2 — `--version` names its commit ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `skitterspec --version` prints `<version> (<short-sha>[+dirty])` for a stamped build, proven by a CLI test and a run after `pnpm build`.

## Tasks

- [ ] Make `scripts/build-dist.js` write the short sha and a dirty flag into each distribution (gitignored, built output only)
- [ ] Make `--version` read the stamp; print the bare version when it is missing or unreadable
- [ ] Tests: stamped clean, stamped dirty, no stamp (stays-silent case)
- [ ] Update `docs/reference.html` and stamp it (`node scripts/docs-freshness.js verify reference`)
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done
