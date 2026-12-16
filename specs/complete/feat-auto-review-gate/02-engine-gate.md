---
github_issue_id: "#590"
---

# Phase 2 — The engine's gate on an auto commit ✅

> **Status:** Done
> Spec: [00-overview.md](00-overview.md)

**Goal:** in an auto run with the gate on, the commit is refused over a blocking finding or an unrun review. Proven by in-process tests.

## Tasks

- [x] Resolve `auto.gate` in `run.js` (decision 8) and carry it on the run record; `run status --json` prints it
- [x] After reviewers run, write `gate: { diffHash, blocking, ran, outcomes }` beside the checks and print it in `spec-env review … --json`
- [x] `spec-env review gate <spec> --json` reports the auto gate too: `clear`, `blocking` (with the findings), `not-run`, or `stale` when the tree's diff hash differs from the reviewed one
- [x] `review-gate.cjs`: for a spec whose run is auto with the gate on, refuse `git commit` on `blocking`, `not-run` and `stale`; on `not-run` declare the bypass offer (decision 7) and record it when taken
- [x] `run phase <spec> <n> --commit <sha>` records `review: { outcome, rounds }`; add the stop reason `review`
- [x] Add `auto-gate.test.js`: each state, the offer present only on `not-run` and only once, and stays-silent cases (no reviewers, supervised run, `auto.gate: "off"`, a spec with no run record, an unreadable record)
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.
