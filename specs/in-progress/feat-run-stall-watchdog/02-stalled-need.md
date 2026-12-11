---
github_issue_id: "#583"
---

# Phase 2 — The stalled need, on every page, with Resume ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a stalled run is a need you can see and resume from the hub, on a hosted session and on a CLI tab.

## Tasks

- [ ] Add the `stalled` kind to `env/needs.js`, from the host's session record (hosted) or from an idle bound agent with an active run and nothing owed for 2 minutes (CLI tab, decision 4)
- [ ] Count it in the roster's `needs-you`, the hub's Needs-you rows and `status --board`
- [ ] Render it on the agent page and the spec page: "Stopped early", the reason, how long ago, and Resume; escape the reason
- [ ] Resume, paired only: a hosted session through the host's `/run` resume carrying its session id; a CLI tab through an inbox message `/spec-next`
- [ ] Show a `failed` session under the same kind with its error (decision 6)
- [ ] Update `docs/hub.html` and `docs/reference.html`, then `node scripts/docs-freshness.js verify hub reference`
- [ ] Add `needs-stalled.test.js`: both sources, the 2 minute threshold with a fake clock, unpaired Resume refused, escaping, and stays-silent cases (a working agent, an idle agent with no run, a `cannot-tell` agent)
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Stall a hosted run twice and resume it from the phone
  - Where: any terminal, then the hub on your phone

  ```sh
  pkill -f "claude -p --input-format stream-json"
  ```

  - Result: the first kill is resumed with no need shown; after the second, the spec shows "Stopped early" within 60s and Resume carries the run on
