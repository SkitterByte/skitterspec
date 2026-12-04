---
github_issue_id: "#430"
---

# Phase 1 — Wait grammar and state in the engine ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the engine parses the extended line, says whether a wait is
`waiting`, `ask` or `due`, and rewrites its dates; proven by unit and CLI tests.

## Tasks

- [ ] Extend `parseBlockedOn` in `packages/common/src/env/resume.js` to return
      `kind`, `afterDays` and `check` beside `text` and `until`
- [ ] Read a `Proven by:` header next to each `Blocked on:` line and return it
      as `provenBy`
- [ ] Add a pure `waitState(blocker, today)` returning `waiting`, `ask` or
      `due` (Decision 5), with a comment naming what would fool it
- [ ] Add `spec-env wait happened <spec> [--phase N] [--on D]`: rewrite
      `(after Nd)` to `(until D+N)`, keep the text and any kind, print the line
- [ ] Add `spec-env wait check <spec> [--phase N] --in Nd|--on D`: set or
      replace the `(check D)` part
- [ ] Refuse both verbs, writing nothing, when the spec or phase has no
      `Blocked on:` line or `--on` is not a calendar date
- [ ] Add `kind`, `provenBy` and `state` to `spec-env resume --json` and its
      text form
- [ ] Add stays-silent tests: a line with no kind, a line whose text holds a
      colon, an unknown kind word, a malformed date (all parse as today, all
      `waiting`)
- [ ] Add tests for each verb and each state; run `pnpm test` — green before
      the phase is done
