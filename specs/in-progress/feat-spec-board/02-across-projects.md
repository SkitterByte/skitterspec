---
github_issue_id: "#438"
---

# Phase 2 — Across projects, and the `/spec-board` command ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** one command shows the board for every project in scope; proven by
CLI tests over two fixture projects.

## Tasks

- [x] Reuse the tada digest's project discovery and category scoping to list
      the projects for `--here`, the default, and `--all-projects`
- [x] Collect each project's rows with `inFlightRows(<its checkout>)` and
      prefix each with the project name, `(here)` first
- [x] Fill Done today from the digest's finished specs for today
- [x] Print `cannot tell: <project> — <reason>` for a project whose checkout
      or config cannot be read, and never count it as empty
- [x] Strip commands from rows of other projects (Decision 7)
- [x] Add `packages/common/assets/commands/spec-board.md`, shaped like
      `spec-epic.md`, and list it in `spec-planning.md` and `/spec-commands`
- [x] Update `docs/reference.html` and run
      `node scripts/docs-freshness.js verify reference`
- [x] Extend `cli-spec-env-status.test.js` with two fixture projects, one
      unreadable; run `pnpm build` then `pnpm test` — green before the phase
      is done
