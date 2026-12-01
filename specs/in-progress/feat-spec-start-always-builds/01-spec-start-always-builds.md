---
github_issue_id: "#403"
---

# Phase 1 — `/spec-start` always builds phase 1 ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a supervised `/spec-start` in `worktree` mode carries straight on
into `/spec-next`. Proven by the rewritten asset tests.

## Tasks

- [ ] In `packages/common/assets/skills/spec-start/SKILL.md` step 6, replace
      the `worktree`-mode offer ("offer it, then do what they say", **Build it
      here**, **Stop here**, "Ask rather than deciding") with one rule for both
      modes: carry on into a bare `/spec-next`, passing `--auto`,
      `--supervised` and `--then` through
- [ ] Add a short "stop without building" ending for the three cases in
      Decision 3, and point step 3's failed-`cd` fallback and step 4c's Cancel
      at it
- [ ] Update the skill's intro, step 5 of the worktree path, section 7
      (verdicts, `Next`) and the closing "Why this skill…" section, which
      still say `/spec-next` "can be hours away or never come"
- [ ] Reword step 2 and `packages/common/seams/worktree-bootstrap.md` per
      Decision 5: `/add-dir` is never a step
- [ ] Rewrite `packages/common/test/assets-spec-start-offer.test.js` to pin
      the absence of the question and the three remaining stops. Update
      `assets-kickoff-surfaces.test.js`, `assets-autonomous-run.test.js` and
      `assets-fences.test.js` where they quote the offer, and
      `assets-spec-start-one-path.test.js` and `assets.test.js` where they
      quote the `/add-dir` step
- [ ] Update the `/spec-start` row in `docs/reference.html` and the workspace
      modes paragraph in `docs/rationale/spec-planning.md`, then run
      `node scripts/docs-freshness.js verify reference`
- [ ] Run `pnpm build`, then `pnpm test`. Green before the phase is done

## Notes

The offer's own tests record why it existed ("one yes should not cover both",
"context budget"). Decision 1 overrules that on purpose, so delete those
assertions and do not soften them.
