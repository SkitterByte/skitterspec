---
github_issue_id: "#432"
---

# Phase 3 — Due waits in `/spec-todo` and at session start ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a wait that is `ask` or `due` reaches the person without them
looking for it; proven by the todo and hook tests.

## Tasks

- [ ] `todo.js` `blockedText`: say `due — ready to resume` or
      `ask — has <text> happened?` with the `/spec-resume` to type, and list
      those before `waiting` lines
- [ ] Add `skitterspec spec-env wait due [--json]`: this project's `ask` and
      `due` waits, read from each spec's own worktree, exit 0 in every state
- [ ] Add `packages/common/assets/hooks/wait-due.cjs` on SessionStart: one
      line naming the count and the first wait, nothing when there are none
- [ ] Route an unreadable spec or a failed engine call to silence, with a
      comment saying why (`negative-checks.md` rule 4)
- [ ] Wire the hook in `spec-init` and the managed-files manifest
- [ ] Update `/spec-todo`'s `blocked:` description
- [ ] Update `docs/reference.html` for the header forms, the verbs and the
      hook, and run `node scripts/docs-freshness.js verify reference`
- [ ] Add `hook-wait-due.test.js` with a stays-silent case for a healthy
      project with only `waiting` lines; run `pnpm build` then `pnpm test` —
      green before the phase is done
