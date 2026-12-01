---
github_identifier: "#402"
github_url: "https://github.com/SkitterByte/skitterspec/issues/402"
---

# /spec-start always builds phase 1

> **Type:** Feature
> **Name:** feat-spec-start-always-builds
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/402
> **Author:** Reuben Greaves
> **Raised:** 2026-12-01
> **Area:** packages/common/assets/skills/spec-start/SKILL.md, packages/common/assets/skills/spec/SKILL.md, packages/common/seams/worktree-bootstrap.md, packages/common/test/assets-spec-start-always-builds.test.js, packages/common/test/assets-kickoff-surfaces.test.js, packages/common/test/assets-autonomous-run.test.js, packages/common/test/assets-fences.test.js, packages/common/assets/skills/spec-start/isolation.md, packages/*/assets/seams/spec-tracker-start.md, packages/common/README.md, docs/reference.html
> **Docs:** reference

## Summary

`/spec-start` now always moves into the spec's worktree and builds phase 1,
without asking first. Pressing `Commit & Start` on a new spec's page does the
same: it commits the spec, puts it in flight and builds phase 1 in one go.

## Problem

In `worktree` mode a supervised `/spec-start` provisions the worktree, moves
the session there, and then asks "build phase 1 now?". That question is a
leftover. It dates from when the session could not move into the worktree, so
the skill had to park and hand off to `/spec-next`. The move is now a plain
`cd`, `checkout` mode and autonomous runs already carry straight on, and the
skill's own description says "then build phase 1". The person who typed
`/spec-start`, or pressed `Commit & Start`, has already said to start.

## Acceptance criteria

- A supervised `/spec-start <name>` in `worktree` mode ends on phase 1's
  review page, with no question asked between provisioning and the build.
- `Commit & Start` on a new spec's page ends on phase 1's review page, with
  no further prompt after the press.
- `/spec-start --plan` still prints the plan and changes nothing.
- `/spec-start` on an epic still builds nothing and names the members to
  start.
- When the move into the worktree cannot be confirmed, `/spec-start` still
  stops, prints the path and builds nothing.
- `/spec-start` never tells the reader to type `/add-dir` before it carries
  on.

## Decisions

1. **`/spec-start` always carries on into `/spec-next`**, in both modes and
   both run modes. The "build phase 1 now?" offer and its **Stop here** ending
   are removed. Rejected: keeping the question for supervised runs, which is
   the behaviour this spec exists to remove.
2. **No flag to provision without building.** `--plan` stops before
   provisioning, and that is the only opt-out. Rejected: a `--no-build` flag,
   which would bring the question back as an option nobody asked for.
3. **Stopping without a build is kept only where building would be wrong.**
   Three cases: the `cd` could not be confirmed, the operator cancelled an
   epic-wait bypass (step 4c), and an epic (it has no phase 1). Each ends with
   the report block and `Next: /spec-next`.
4. **`commit-start` runs `/spec-start` and lets it finish.** The `/spec`
   skill's "and stop there" goes. `/spec-start` then carries into `/spec-next`,
   whose block is the only one emitted.
5. **`/add-dir` is never a step.** Claude cannot type it, so a step that
   demands it is a stop in disguise. Where `spec-env up` prints the `trusted:`
   root as already present, nothing is said. Where the root is new this run,
   the skill carries on and says so once in `Notes`, naming `/add-dir <root>`
   as the way to stop write prompts. The same wording goes into the shared
   seam that `/spec-bug` and `/spec-hotfix` use.
6. **Skill text and tests only.** The engine and the review page already
   treat `commit-start` as "put it in flight and build phase 1", so no engine
   code changes.

## Solution overview

`spec-start/SKILL.md` step 6 loses its `worktree`-mode offer. In its place is
one rule for both modes: carry straight on into a bare `/spec-next`, passing
any run flags through. The paragraph for autonomous runs shrinks to the flag
pass-through, because not asking is no longer special. Step 3's failed-`cd`
fallback and step 4c's Cancel point at a short "stop without building" ending
that replaces **Stop here**. Section 7 reports only for those stops, `--plan`
and epics.

`spec/SKILL.md` drops "and stop there" from `commit-start` and says the run
ends on phase 1's page.

The tests that pin the offer are rewritten to pin its absence and the
three remaining stops.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Skill | update | `/spec-start` step 6: always builds phase 1, offer removed |
| Skill | update | `/spec` `commit-start`: runs through to phase 1 |
| Seam | update | `worktree-bootstrap.md`: `/add-dir` is advice, not a step |
| Docs | update | `reference.html` `/spec-start` row; `packages/common/README.md` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | `/spec-start` always builds phase 1 | ✅ | [01-spec-start-always-builds.md](01-spec-start-always-builds.md) |
| 2 | `Commit & Start` runs through to phase 1 | ✅ | [02-commit-start-runs-through.md](02-commit-start-runs-through.md) |

## Open questions

None.

## Changelog

- 2026-12-01 — Spec created.
- 2026-12-01 — Phase 1: `docs/rationale/spec-planning.md` is left unchanged.
  It is a verbatim copy of the last pre-split rule, and
  `init-rules-budget.test.js` hashes it to migrate old installs.
- 2026-12-01 — Phase 1: also updated `spec-start/isolation.md`,
  `packages/common/README.md` and the four provider `spec-tracker-start.md`
  seams, which described the question or a delayed `/spec-next`. Renamed the
  offer test to `assets-spec-start-always-builds.test.js`.
- 2026-12-01 — Phase 2: `spec-diff` and `spec-reviewed` carry no
  `commit-start` routing of their own, so only `spec/SKILL.md` changed. Its
  waiting banner now reads "puts it in flight and builds phase 1".
- 2026-12-01 — Completed; all phases done, tests green.
