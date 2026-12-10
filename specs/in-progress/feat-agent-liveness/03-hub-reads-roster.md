---
github_issue_id: "#530"
---

# Phase 3 — Hub reads the roster ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the existing hub stops showing anything as running that is not.

## Tasks

- [ ] `hub/data.js` asks each project's host for agents and specs, falling back
      to the board read only when no host answers (and saying so)
- [ ] Running group = specs with a live bound agent; add `In progress, no agent`
- [ ] Agents view drops the beat-age rules for local beats
- [ ] Name a session when it starts, not at its first prompt: in the manual
      run both tabs were listed by id (`ea9e83ca`) because neither had typed a
      prompt, so the name the hub shows was missing
- [ ] Update `docs/hub.html` and `docs/reference.html`; `docs-freshness verify`
- [ ] Tests: hub model with a dead-pid agent, an unbound in-progress spec,
      and no host running; `pnpm build && pnpm test` green
