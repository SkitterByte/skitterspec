---
github_issue_id: "#551"
---

# Phase 4 — The hub finds every skitterspec project ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a project the skitterspec CLI has touched shows on the hub, even if Claude Code never ran there.

## Tasks

- [ ] Add a registry (`record(dir)`, `list()`) at `~/.skitterspec/projects.json`, with atomic writes and deduped by real path
- [ ] Record the project from `init`, `update`, `spec-env` and `host`, best-effort and silent
- [ ] Union the registry with `knownDirs` wherever the hub or `--all-projects` lists projects; skip a missing path and keep its entry (comment the blind spot)
- [ ] Add `project-registry.test.js` (recorded project listed with no Claude entry, missing path skipped and kept, no duplicates); `pnpm build` and `pnpm test` green
- [ ] Update `docs/hub.html` and `docs/reference.html`, then `verify` both
