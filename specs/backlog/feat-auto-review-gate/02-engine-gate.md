---
github_issue_id: "#590"
---

# Phase 2 — The engine's gate on an auto commit ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** in an auto run with the gate on, the commit is refused over a blocking finding or an unrun review. Proven by in-process tests.

## Tasks

- [ ] Resolve `auto.gate` in `run.js` (decision 8) and carry it on the run record; `run status --json` prints it
- [ ] After reviewers run, write `gate: { diffHash, blocking, ran, outcomes }` beside the checks and print it in `spec-env review … --json`
- [ ] `spec-env review gate <spec> --json` reports the auto gate too: `clear`, `blocking` (with the findings), `not-run`, or `stale` when the tree's diff hash differs from the reviewed one
- [ ] `review-gate.cjs`: for a spec whose run is auto with the gate on, refuse `git commit` on `blocking`, `not-run` and `stale`; on `not-run` declare the bypass offer (decision 7) and record it when taken
- [ ] `run phase <spec> <n> --commit <sha>` records `review: { outcome, rounds }`; add the stop reason `review`
- [ ] Add `auto-gate.test.js`: each state, the offer present only on `not-run` and only once, and stays-silent cases (no reviewers, supervised run, `auto.gate: "off"`, a spec with no run record, an unreadable record)
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.
