---
github_issue_id: "#437"
---

# Phase 1 — Status reads waits and groups one project ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** `skitterspec status` stops offering `/spec-next` for a parked spec
and `--board` groups this project's specs; proven by unit tests.

## Tasks

- [ ] `readNextInputs`: read the spec's blockers and their `waitState` through
      `resume.js`; `null` when unreadable
- [ ] `nextAction`: before the `next` verb, return `parked`, `ask` or `due`
      when the spec, or its next unfinished phase, is blocked; an unreadable
      blocker is `cannot-tell`
- [ ] Read the run record so an active, unstopped autonomous run counts as
      running even with a clean tree
- [ ] Add pure `groupOf(row)` to `inflight.js` (Decision 4) and a board
      formatter with the four headings, empty groups omitted
- [ ] Add `--board` to `skitterspec status`, text and `--json`
- [ ] Add stays-silent tests: a spec blocked only on a later phase still says
      `next`; a done phase's stale `Blocked on:` line is ignored
- [ ] Extend `env-nextaction.test.js` and `env-inflight.test.js`; run
      `pnpm test` — green before the phase is done
