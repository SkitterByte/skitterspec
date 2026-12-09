---
github_identifier: "#505"
github_url: "https://github.com/SkitterByte/skitterspec/issues/505"
---

# Manual steps only when they can be done

> **Type:** Feature
> **Name:** feat-steps-when-reachable (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/505
> **Area:** packages/common/src/cli.js, packages/common/assets/skills/spec-next/SKILL.md, packages/common/assets/rules/spec-reports.md, packages/common/assets/skills/spec-diff/{SKILL,ask-wait}.md, packages/common/test/assets-manual-steps.test.js
> **Docs:** reference

## Summary

When a phase stops for steps only a person can do, the report shows the steps
only when they can be done right now. If something has to happen first, such
as a commit or putting the work live, the report ends on that one action, and
the steps appear once that action is done.

## Problem

When `/spec-next` stops at a phase's manual steps, it prints every step and
script above the report, and `Next` reads "`/commit`, then `/spec-live`, then
steps 1–N". The reader can't do any step until the first action is done.
Doing it streams more output and lists the steps again, so the first listing
is noise that pushes the one useful action off screen. Sometimes the action
isn't needed at all. In feat-hub-address phase 2 (2026-12-09), the hub ran
straight from the worktree, so the phone checks needed no commit, yet `Next`
put `/commit` first.

## Acceptance criteria

- A stop whose steps can be done as things stand lists them, with no
  prerequisite in front of them (proven by `assets-manual-steps.test.js`
  asserting the skill text).
- A stop that needs an action first prints no steps and ends on that action
  alone. Its `Why` row says why the action is needed (proven by
  `assets-manual-steps.test.js`).
- Pressing that action on the page (Commit) wakes the run, which commits and
  then lists the steps once under the steps banner (proven by
  `assets-manual-steps.test.js` on `spec-diff` routing, and a manual run).
- The report contract states the rule, so every skill's block follows it
  (proven by `assets-manual-steps.test.js` on `spec-reports.md`).

## Decisions

1. **Judgment, stated out loud.** The agent asks one question: would the
   step see this run's code as things stand? It writes the answer in the
   `Why` row, for example "the hub runs from the worktree, so the steps need
   nothing first". Rejected: a `Reach:` header in the phase file. It would be
   one more field to write, and it would still need judgment whenever it is
   missing.
2. **Two shapes, never both.** *Reachable now:* print the engine's step list
   above the block, with `Next` starting at step 1. *Needs an action first:*
   print no steps, and `Next` is that action alone, with a closing line that
   the steps follow once it is done.
3. **The page press carries the hand-off.** The stop's page (`--buttons
   manual`) already offers Commit. A Commit press wakes the run, which commits
   and then lists the steps once, under the steps banner. A run that needs
   `/spec-live` or a restart, which only a person can do, ends on that action,
   and the next `/spec-next` lists the steps.
4. **When the agent can't tell, list nothing.** The run ends on the action
   alone. A cannot-tell never prints steps that may not work
   (`.claude/rules/negative-checks.md` rule 4).

## Solution overview

- `spec-next/SKILL.md`, *Manual steps*: add the reachability question before
  the first listing. Split "The first listing ends the turn" into the two
  shapes. Replace "Next first names how to reach the work, then the steps"
  with the either/or.
- `rules/spec-reports.md`, *Open manual steps are rows*: the steps and the
  engine output are printed only when they can be done from the state the run
  leaves. Otherwise `Next` is the single action.
- `spec-diff/SKILL.md` (the Commit routing) and `ask-wait.md`: after a Commit
  pressed on a manual stop's page, list the steps once and start the steps
  wait.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Skill/rule | update | `/spec-next` manual-steps stop: two shapes |
| Skill/rule | update | `spec-reports.md` *Open manual steps are rows* |
| Skill/rule | update | `/spec-diff` Commit on a manual page → list the steps once |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The two shapes in spec-next and the report contract | ✅ | [01-two-shapes.md](01-two-shapes.md) |
| 2 | A Commit press on the page lists the steps | ✅ | [02-press-then-steps.md](02-press-then-steps.md) |

## Open questions

- None

## Changelog

- 2026-12-09 — Spec created from feat-hub-address phase 2 feedback.
- 2026-12-09 — Phase 1: the always-loaded rules for skitterspec-github came
  2 characters over the 30000 budget, so the new rule text was tightened to
  fit. No content was cut.
- 2026-12-09 — Phase 2: the claim JSON had no button set, because the claim
  re-renders the page and rewrites the render record first. The claim now
  reports `claimed.buttons`, read from the record before that re-render
  (`src/cli.js`, `env-review-claim-buttons.test.js`). The skill routes on it.
- 2026-12-09 — `Docs:` changed from none to reference: the docs check at
  completion found `reference.html` describing the old stop. index and review
  were re-read and are still right.
- 2026-12-09 — Completed. Both phases are built and the tests pass. Phase 2's
  manual check is deferred: it can only run once this lands and the skills are
  updated. The first manual-steps stop after that is the check.
