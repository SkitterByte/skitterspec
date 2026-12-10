---
github_issue_id: "#530"
---

# Phase 3 — Hub reads the roster ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the existing hub stops showing anything as running that is not.

## Tasks

- [x] The hub proves this machine's agents itself, from the same heartbeat
      files the host reads (`hub/agents.js` `proofFor`, over `host/roster.js`),
      rather than asking each project's host; the age rules stay for beats
      nothing can prove
- [x] Running = rows with a live agent (bound, or standing in the worktree)
      or a live hosted session; every other running row moves to a new
      `In progress` group, folded on Now and a column on the board
- [x] Agents view drops the beat-age rules for local beats with a pid
- [x] Update `docs/hub.html` and `docs/reference.html`; `docs-freshness verify`
- [x] Tests (`hub-liveness.test.js`): a week-old proven beat stays, a dead
      pid is gone at once, an unprovable beat keeps its age rules, binding
      beats working directory, a hosted session keeps its row running, and a
      project whose sessions do not beat moves to In progress without a "no
      agent" claim; `pnpm build && pnpm test` green

## Notes

- **The hub reads the files, not the host.** Every project's beats sit in
  one folder the hub already reads, and most projects run no host. Asking
  hosts would have left the hub no better wherever none runs, which today
  is everywhere.
- **Naming a session at start moved out of this spec.** Claude Code applies
  no title from `SessionStart`, and allocating the name there means changing
  the installed `session-title` hook's `clear` matcher, which existing
  installs keep. That is a migration of its own (a follow-up).
