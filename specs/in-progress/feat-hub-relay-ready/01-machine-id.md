---
github_issue_id: "#485"
---

# Phase 1 — Machine id in every heartbeat ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** every beat carries a stable `machine: { id, label }`, carried into
the hub model and drawn nowhere, proven by `agent-beat.test.js`.

## Tasks

- [ ] Add `machineIdentity(root)` to `env/agents.js`: read
      `~/.skitterspec/machine.json`, or mint `{ id, label }` with an atomic
      write (temp + rename, as `writeAgents` does). An unreadable file is
      kept, never overwritten: the beat then goes out with no `machine`
- [ ] Write `machine` into each beat from the `agent-beat` hook
- [ ] Carry `machine` on each agent in `hub/agents.js` `agentOf`, null when
      the beat has none
- [ ] Tests: minted once and reused; a label edit is honoured; an unreadable
      `machine.json` is not overwritten; an old beat with no `machine` is
      still listed; the hub page renders unchanged
- [ ] Update `docs/hub.html` (the heartbeat fields) and run
      `node scripts/docs-freshness.js verify hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
