---
github_issue_id: "#430"
---

# Phase 1 — Wait grammar and state in the engine ✅

> **Status:** Done

> Spec: [00-overview.md](00-overview.md)

**Goal:** the engine parses the extended line, says whether a wait is
`waiting`, `ask` or `due`, and rewrites its dates; proven by unit and CLI tests.

## Tasks

- [x] Read `Blocked on:` and `Proven by:` from the header block only (before
      the first `## `), so a fenced example in the body is not a wait; add a
      stays-silent test for it
- [x] Extend `parseBlockedOn` in `packages/common/src/env/resume.js` to return
      `kind`, `afterDays` and `check` beside `text` and `until`
- [x] Read a `Proven by:` header next to each `Blocked on:` line and return it
      as `provenBy`
- [x] Add a pure `waitState(blocker, today)` returning `waiting`, `ask` or
      `due` (Decision 5), with a comment naming what would fool it
- [x] Add `spec-env wait happened <spec> [--phase N] [--on D]`: rewrite
      `(after Nd)` to `(until D+N)`, keep the text and any kind, print the line
- [x] Add `spec-env wait check <spec> [--phase N] --in Nd|--on D`: set or
      replace the `(check D)` part
- [x] Refuse both verbs, writing nothing, when the spec or phase has no
      `Blocked on:` line or `--on` is not a calendar date
- [x] Add `kind`, `provenBy` and `state` to `spec-env resume --json` and its
      text form
- [x] Add stays-silent tests: a line with no kind, a line whose text holds a
      colon, an unknown kind word, a malformed date (all parse as today, all
      `waiting`)
- [x] Add tests for each verb and each state; run `pnpm test` — green before
      the phase is done
