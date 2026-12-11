---
github_identifier: "#557"
github_url: "https://github.com/SkitterByte/skitterspec/issues/557"
---

# Name a session when it starts

> **Type:** Feature
> **Name:** feat-agent-names-at-start (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/557
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/assets/hooks/agent-beat.cjs, packages/common/src/env/agents.js, packages/common/src/hub/agents.js, packages/common/src/host/roster.js
> **Epic:** epic-hub-agents
> **Waits on:** feat-agent-liveness
> **Docs:** hub

## Summary

A new Claude tab gets its agent name (`SKS 3`) the moment it starts, so the
hub shows it by name straight away, not by a session id until its first
prompt.

## Problem

Names are given only by the session-title hook, and that hook only runs on a
prompt. A tab that has been opened but not typed in shows on the hub by its
session id (`ea9e83ca`), which is what `feat-agent-liveness` phase 2's manual
run showed for both of its tabs. The hub is meant to be where you find an
agent by name, and a fresh, idle tab is exactly the one you are looking for
to give a spec to.

## Acceptance criteria

- A session that starts and types nothing is named within 5s: `skitterspec
  host agents` lists it as `SKS N` (proven by `node --test
  packages/common/test/agent-names-start.test.js`, which runs the hook on a
  SessionStart payload and reads the name back, and by phase 1's manual step).
- The hub and `host agents` show the name from `agents.json` whenever a beat
  has none yet (proven by `agent-names-start.test.js`).
- The tab title still changes at the first prompt, as today (proven by the
  existing `session-title` tests, unchanged).
- A session start never waits on the engine: the hook returns at once and
  the name lands in the background (proven by `agent-names-start.test.js`,
  where the hook returns in under 900ms against a fake engine that takes a
  full second, and the engine's call lands after it).

## Decisions

1. **The heartbeat hook asks for the name, in the background.** It already
   runs on SessionStart in agent mode. On that event it starts the engine's
   title command detached, which hands out the name and records it in
   `agents.json`. Rejected: registering the session-title hook for every
   start, which means migrating the `clear`-only registration in every
   installed project's settings.json.
2. **Readers fall back to `agents.json`.** The beat written at start carries
   no name yet, so the roster and the hub look the session up in
   `agents.json` when a beat's name is empty. The next beat carries it anyway.
3. **The tab title is unchanged.** Claude Code applies no title from
   SessionStart, so the title still arrives at the first prompt. Only the
   hub's name moves earlier.
4. **The allocation rules are the engine's, unchanged** (`env/agents.js`):
   the lowest free number for the project's code, kept across `/clear`.

## Solution overview

On `SessionStart` (startup or resume), `agent-beat.cjs` spawns
`skitterspec agent name --session <id>` detached, through the same engine
lookup the session-title hook uses. `agent name` calls the same allocation
as the title command and nothing else. `host/roster.js` and `hub/agents.js` read `<hub state>/agents.json`
once per read and use `code number` for any beat whose `name` is null.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Hook | update | agent-beat: SessionStart starts the name allocation, detached |
| Business rule | update | a session is named at start, not first prompt |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Name at start, read back by the roster and hub | ✅ | [01-name-at-start.md](01-name-at-start.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created, a follow-up of `feat-agent-liveness` phase 3.
- 2026-12-10 — Phase 1: the hook runs a new `skitterspec agent name`, not
  `spec-env title`. The title command records the title it hands out, and
  one handed out at start, where Claude Code applies none, could leave the
  first prompt thinking the tab was already titled. The timing criterion
  reads under 900ms, not 500ms: the hook's own node start and process lookup
  take most of that on a cold start.
- 2026-12-11 — Phase 1: the second manual run found the host's roster frozen
  at its first read (`refresh()` cleared its in-flight marker before setting
  it whenever nothing awaited). A `feat-agent-liveness` bug, fixed here
  because this phase's check runs through it; `host-specs.test.js` holds
  the regression test.
- 2026-12-11 — Completed; all phases done, tests green. Follow-up surfaced:
  a fresh tab with nothing typed reads `working`, since SessionStart maps
  to working in `agent-beat.cjs`; it should read idle. Not in scope here.
- 2026-12-10 — The first manual run named nobody: `agent name` read agent
  mode from the primary checkout, not the session's tree. It now takes
  `--dir`, which the hook passes, as `spec-env title --dir` does.
