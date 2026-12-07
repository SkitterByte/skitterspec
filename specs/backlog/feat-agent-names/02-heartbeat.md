---
github_issue_id: "#460"
---

# Phase 2 — The heartbeat ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** each session leaves a small state file the hub can read, proven by
the hook's tests.

## Tasks

- [ ] Add `agent-beat.cjs` to `packages/common/assets/hooks`: write
      `agents/<session>.json` with name, project, cwd, state and time
- [ ] Map events to states: prompt submitted is `working`, `Stop` and
      `Notification` are `waiting`, `SessionEnd` is `ended`
- [ ] Wire the hook in `env/hooks.js` for the five events, only where
      `session.title` is `agent`
- [ ] Keep it fast and silent: no engine spawn, one file write, every failure
      swallowed
- [ ] Return a name to the pool on `ended`, or when its file is a day old
- [ ] Add `packages/common/test/agent-beat.test.js`: each event's state, a
      read-only state dir stays silent
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
