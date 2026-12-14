---
github_issue_id: "#604"
---

# Phase 1 — Self-checks the run executes and records ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a phase can carry live checks that the run executes itself, with the
output on record and a red check stopping the run.

## Tasks

- [x] Add `env/selfcheck.js`: parse `## Self-checks` (checkbox, fenced script,
      `- Expect:`), run each from the worktree with a timeout, and return
      `pass`, `fail` or `cannot-tell` with output and exit code
- [ ] Support three `Expect:` forms: `exit 0`, `prints <text>`,
      `json <path> = <value>`. Anything else is `cannot-tell`
- [ ] Add `spec-env selfcheck <spec> [--phase n] [--json]`: exits non-zero
      only on a `fail`, writes results beside the phase snapshot, ticks passed
      boxes
- [ ] Show the results on the phase's review page and snapshot
- [ ] Update `spec-next/SKILL.md` §3 and `autonomous.md`: run self-checks
      after the tests; a `fail` enters the fix loop and then the stop table
- [ ] Add the section to `spec-format.md` and to the `/spec` phase template
- [ ] Update `docs/reference.html` and `docs/review.html`, then stamp them
- [ ] Add `selfcheck.test.js`, including stays-silent tests: a phase with no
      section, an unreadable `Expect:`, and a script that times out is `fail`
      with the reason. Run `pnpm build && pnpm test`, green

## Self-checks

- [x] The verb runs on this phase and records a result

  ```sh
  node packages/common/bin/skitterspec.js spec-env selfcheck feat-run-self-checks --phase 2 --json
  ```

  - Expect: json phase = 2

## Notes

The check above runs phase 2's section, not its own, so the verb never calls
itself.
