---
github_issue_id: "#583"
---

# Phase 2 — The stalled need, on every page, with Resume 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** a stalled run is a need you can see and resume from the hub, on a hosted session and on a CLI tab.

## Tasks

- [x] Add the `stalled` kind to `env/needs.js`, from the host's session record (hosted) or from an idle bound agent with an active run and nothing owed for 2 minutes (CLI tab, decision 4)
- [x] Count it in the roster's `needs-you`, the hub's Needs-you rows and `status --board`
- [x] Render it on the agent page ("Stopped early", the reason, how long ago, and Resume), on the hub's hosted row (the reason and Resume), and as a notice on the spec page saying where Resume is; escape the reason
- [x] Resume, paired only: a hosted session through the host's `/run` resume carrying its session id; a CLI tab through an inbox message `/spec-next`
- [x] Show a `failed` session under the same kind with its error (decision 6)
- [x] Update `docs/hub.html` and `docs/reference.html`, then `node scripts/docs-freshness.js verify hub reference`
- [x] Add `needs-stalled.test.js`: both sources, the 2 minute threshold with a fake clock, unpaired Resume refused, escaping, and stays-silent cases (a working agent, an idle agent with no run, a `cannot-tell` agent)
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] 1. Restart the host on this branch's code
  - Where: any terminal. The running host was started before this spec and resumes nothing

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/run-stall-watchdog && pnpm exec skitterspec host stop && pnpm exec skitterspec host start
  ```

  - Result: `skitterspec host: running` with a new pid

- [ ] 2. Start a hosted auto run on a spec with a phase left
  - Where: the same terminal. Replace `<spec>` with a spec set to `Run: auto`

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/run-stall-watchdog && pnpm exec skitterspec host run <spec> next && pnpm exec skitterspec host status
  ```

  - Result: the spec's line reads `working`

- [ ] 3. Kill the working session once
  - Where: the same terminal, while the line still reads `working`

  ```sh
  pkill -n -f "claude -p --input-format stream-json"; cd /Users/reubengreaves/code/skitterspec-wt/run-stall-watchdog && sleep 20 && pnpm exec skitterspec host status
  ```

  - Result: the line reads `working` again and the hub shows no need: the host resumed it

- [ ] 4. Kill it a second time
  - Where: the same terminal

  ```sh
  pkill -n -f "claude -p --input-format stream-json"; cd /Users/reubengreaves/code/skitterspec-wt/run-stall-watchdog && sleep 20 && pnpm exec skitterspec host status
  ```

  - Result: the line reads `stopped early (...)`, never `ended`

- [ ] 5. Open the hub on your phone and open that spec
  - Result: a "Stopped early" card with the reason, within 60s of the second kill

- [ ] 6. Press Resume on the card
  - Result: the card goes, the session reads `working`, and the run carries on
