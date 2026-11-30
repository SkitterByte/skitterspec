---
github_issue_id: "#379"
---

# Phase 2 — Clear mark in the engine, the hook entry, docs ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a cleared session is retitled by the hook on its next prompt (or at
the clear, per decision 4), proven by engine and hook tests.

## Tasks

- [ ] `title.js`: on `cleared`, reset the session's entry and mark it;
      `decideTitle` takes the current title as the default while marked, and
      the first answer consumes the mark
- [ ] `spec-env title --cleared` in the CLI, documented in
      `docs/reference.html`
- [ ] Hook: handle `SessionStart` with `source: clear` (call the engine with
      `--cleared`; relay `sessionTitle` only if phase 1 showed it works);
      every other event and source stays inert
- [ ] `hooks.js`: add the `SessionStart` entry with matcher `clear`, so
      `init`/`update` register it and `removeHooks` removes it
- [ ] Tests: a hand rename before a clear is replaced; a `/rename` after it is
      kept; a session in a spec keeps its title; `session.title: false` and no
      engine both stay silent; a `SessionStart` with another source does
      nothing
- [ ] Update `docs/reference.html` for the hook and run
      `node scripts/docs-freshness.js verify reference`
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a fresh session in this worktree with the built hook registered,
      `/rename` the session, run `/clear`, send a prompt, and confirm the tab
      reads `skitterspec · <that prompt's first 40 characters>`
