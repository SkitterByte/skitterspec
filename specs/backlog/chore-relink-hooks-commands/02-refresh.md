---
github_issue_id: "#376"
---

# Phase 2 — Refresh this repo with the fixer ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** this checkout's `.claude/` matches what ships, and the suite asserts
it — proven by `pnpm test` green and a second fixer run changing nothing.

## Tasks

- [ ] Run `node scripts/claude-relink.js`; review the diff to
      `.claude/hooks`, `.claude/commands` and `.claude/settings.json`
- [ ] Remove `.claude/commands/epic.md` and `.claude/commands/spec-connect.md`
- [ ] Add the repo-level assertions to `claude-links.test.js`: this repo's
      hooks, commands and registrations are current
- [ ] Confirm a refreshed guard still refuses: an Edit in the primary checkout
      on `main` is blocked by `main-guard.cjs`, from a `--docs` worktree too
- [ ] Run `node scripts/claude-relink.js` again: nothing to do, no file changed
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
