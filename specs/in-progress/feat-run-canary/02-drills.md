---
github_issue_id: "#597"
---

# Phase 2 — The stall and host drills ✅

> Spec: [00-overview.md](00-overview.md)
> **Status:** Done · steps open

**Goal:** the canary can break a run on purpose and check that it recovers.

## Tasks

- [x] `--drill stall`: after the first tool call of phase 1, end the session's process; expect `stalled`, one automatic resume, then the normal sequence
- [x] `--drill host`: on reaching the final wait, stop the host; restart it; expect `waiting` restored, then press `complete` and expect the wake
- [x] A drill that recovers by a path other than the expected one fails, naming both
- [x] Extend `canary.test.js`: each drill passing, the stall drill failing when no resume happens, the host drill failing when the wake does not come
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Run both drills with a real session
  - Where: any terminal in this repo
  - Why a person: each drill spends a real claude session's tokens, and only the operator decides that

  ```sh
  skitterspec canary run --drill stall && skitterspec canary run --drill host
  ```

  - Result: both end `complete`, the first showing one resume and the second one host restart
