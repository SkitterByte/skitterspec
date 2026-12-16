---
github_issue_id: "#596"
---

# Phase 1 — The canary run ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** one command runs the toy spec end to end in a scratch project and reports each state, or the one that did not arrive.

## Tasks

- [ ] Add `assets/canary/`: a minimal project and a two-phase toy spec (decision 3); ship it in the distribution (`scripts/build-dist.js`)
- [ ] `canary.js` build step: temp directory, `git init`, local install, the spec committed, hub and host state inside the scratch directory (decision 1)
- [ ] Let a hosted `start` carry `--auto --then pause` (a flag on the verb, checked by `parseRun`; no free text)
- [ ] Run step: start the host, post `start`, follow the expected sequence with a limit per state (decision 4), press `complete` through the page's route (decision 2)
- [ ] Report: one line per state with its duration; on a failure the expected and seen states and the transcript path; `--json`; exit 1 on a failure
- [ ] Always tear down; `--keep` leaves the scratch project; a failure keeps the transcript
- [ ] Write the result under `canary/` and keep the last 30; `canary status` prints the last one
- [ ] Wire `canary` into `cli.js`, its help and `commandsref.js`
- [ ] Add `canary.test.js` with a stub `claude`: the happy sequence, a state that never arrives, every write under the scratch directory, teardown on failure
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Run the canary with a real session
  - Where: any terminal in this repo

  ```sh
  skitterspec canary run
  ```

  - Result: every state listed with a duration, ending `complete`, and the scratch project gone
