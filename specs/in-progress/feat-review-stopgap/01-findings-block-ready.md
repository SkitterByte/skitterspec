---
github_issue_id: "#423"
---

# Phase 1 — Reviewer findings block a ready PR ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** an open `ERROR` finding keeps `/spec-pr` from readying the PR until it is disposed, proven by `disposition.test.js`.

## Tasks

- [ ] Extend `collectDisposition` with `findings` (open `flag` checks, each with a short id from source, file and message) and `reviewerProblems` (outcomes `failed`, `timeout`, `missing`); drop anything a `Finding disposed: <id>` Changelog line names; fold both into `clean`
- [ ] Add `--reviewers` to `spec-env disposition`: run the configured reviewers over the branch diff, reusing the `--final` page's checks cache keyed on diff hash; with none configured, print one note and leave `clean` alone
- [ ] Print findings (with ids), `confirm` notes and reviewer problems in text and `--json` output
- [ ] Update `/spec-pr`'s ready path: pass `--reviewers`, and dispose findings as tick (fixed, gone on re-run), spin off, or drop, each recorded as `Finding disposed: <id> — <how>`
- [ ] Tests: open flag blocks; disposed id is excluded; `confirm` does not block; failed reviewer is an item; no reviewers configured stays clean (stays-silent case); id is stable across a line move
- [ ] Update `docs/review.html` and stamp it (`node scripts/docs-freshness.js verify review`)
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done
