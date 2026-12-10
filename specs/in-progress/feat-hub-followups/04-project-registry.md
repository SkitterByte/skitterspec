---
github_issue_id: "#551"
---

# Phase 4 — The hub finds every skitterspec project ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a project the skitterspec CLI has touched shows on the hub, even if Claude Code never ran there.

## Tasks

- [x] Add a registry (`record(dir)`, `list()`) at `~/.skitterspec/projects.json`, with atomic writes and deduped by real path
- [x] Record the project from `init`, `update`, `spec-env` and `host`, best-effort and silent
- [x] Union the registry with `knownDirs` wherever the hub or `--all-projects` lists projects; skip a missing path and keep its entry (comment the blind spot)
- [x] Add `project-registry.test.js` (recorded project listed with no Claude entry, missing path skipped and kept, no duplicates); `pnpm build` and `pnpm test` green
- [x] Update `docs/hub.html` and `docs/reference.html`, then `verify` both

## Notes

- `src/projects.js` records the project's primary-anchor folder on `init`, `update`, `spec-env` and `host`, at most once a day per project. `status --board --all-projects` (what the hub reads) adds the recorded projects; category scope does not, since a recorded project's category is unknown until its config is read.
- A recorded folder counts only while it exists and holds a skitterspec manifest. An absence is skipped and kept.
- Under `node --test` (NODE_TEST_CONTEXT) the registry is off unless `SKITTERSPEC_PROJECTS_FILE` names one, so the suite neither writes temp projects into the real file nor reads real projects onto its boards.
- The board now dedupes projects by real path, since a recorded folder and a transcript can spell one folder two ways.
