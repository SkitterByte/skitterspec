---
github_issue_id: "#529"
---

# Phase 2 — Host roster and spec index ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the project's `skitterspec host` knows every live agent and every
spec, and answers in under a second.

## Tasks

- [ ] Roster in the daemon: watch `<hub state>/agents/`, check each pid and
      its start time every 5s, and compute `working`/`idle`/`needs-you`/`gone`
- [ ] Join open asks, armed review gates and open manual steps per spec to
      mark `needs-you`
- [ ] A beat from another machine → `cannot tell` with age; never `working`
- [ ] Spec index: every spec in every bucket (and spec branches under
      `land.specDocs: "branch"`), refreshed by fs watch, with
      `running` / `in-progress, no agent` derived from the roster
- [ ] `skitterspec host agents|specs [--json]` and the daemon routes
- [ ] Tests (`agent-roster.test.js`, `host-specs.test.js`): dead pid →
      gone, reused pid → gone, foreign machine → cannot tell, in-progress
      unbound → no agent; plus a stays-silent test for a healthy idle agent
      with a day-old beat; `pnpm test` green

## Manual steps

- [ ] Open two Claude tabs in this project, bind one to a spec, close the other
  - Where: any terminal
  ```sh
  skitterspec host agents --json
  ```
  - Result: the closed tab is `gone` within 10s; the bound one names its spec
