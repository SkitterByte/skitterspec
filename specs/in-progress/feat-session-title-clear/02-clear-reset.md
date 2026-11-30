---
github_issue_id: "#379"
---

# Phase 2 — Clear mark in the engine, the hook entry, docs 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** a cleared session is retitled by the hook on its next prompt,
proven by engine and hook tests.

## Tasks

- [x] `title.js`: on `cleared`, reset the session's entry and mark it;
      `decideTitle` takes the current title as the default while marked, and
      the first answer consumes the mark
- [x] `spec-env title --cleared` in the CLI, documented in
      `docs/reference.html`
- [x] Hook: handle `SessionStart` with `source: clear` (call the engine with
      `--cleared`, print nothing, per decision 4);
      every other event and source stays inert
- [x] `hooks.js`: add the `SessionStart` entry with matcher `clear`, so
      `init`/`update` register it and `removeHooks` removes it
- [x] Tests: a hand rename before a clear is replaced; a `/rename` after it is
      kept; a session in a spec keeps its title; `session.title: false` and no
      engine both stay silent; a `SessionStart` with another source does
      nothing
- [x] Update `docs/reference.html` for the hook and run
      `node scripts/docs-freshness.js verify reference`
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a new terminal tab, start a session in this worktree. Its
      `.claude/settings.local.json` (uncommitted) registers the new hook on
      `SessionStart` with matcher `clear`

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/session-title-clear && claude --remote-control
  ```

- [ ] Send `say hi`, then `/rename before clear`, then send `hello`
- [ ] Run `/clear`, send `hi again`, and confirm the tab reads
      `skitterspec · feat-session-title-clear · 2/2`, not `before clear`
- [ ] `/rename mine now`, send one more prompt, and confirm the tab keeps
      `mine now`
