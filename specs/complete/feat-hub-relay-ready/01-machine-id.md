---
github_issue_id: "#485"
---

# Phase 1 — Machine id in every heartbeat ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** every beat carries a stable `machine: { id, label }`, carried into
the hub model and drawn nowhere, proven by `agent-beat.test.js`.

## Tasks

- [x] Add `machineIdentity(stateDir)` to the `agent-beat` hook: read
      `<hub state dir>/machine.json`, or mint `{ id, label }` by temp file +
      link, so the first writer wins a race. An unreadable file is kept,
      never overwritten: the beat then goes out with no `machine`
- [x] Write `machine` into each beat from the `agent-beat` hook
- [x] Carry `machine` on each agent in `hub/agents.js` `agentOf`, null when
      the beat has none
- [x] Tests: minted once and reused; a label edit is honoured; an unreadable
      `machine.json` is not overwritten; a race agrees on one id; an old beat
      with no `machine` is still listed; the hub page renders unchanged
- [x] Update `docs/hub.html` (the heartbeat fields) and run
      `node scripts/docs-freshness.js verify hub`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

The identity lives in the hook, not `env/agents.js`: the hook is copied into
each project and can require nothing of the engine, and nothing else in the
engine needs the id yet. A relay that does can read `machine.json` itself.
