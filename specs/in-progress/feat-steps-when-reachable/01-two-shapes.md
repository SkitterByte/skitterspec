---
github_issue_id: "#506"
---

# Phase 1 — The two shapes in spec-next and the report contract ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `/spec-next` lists manual steps only when they can be done as
things stand. Otherwise it ends on the one action they need. The report
contract says the same.

## Tasks

- [ ] `spec-next/SKILL.md` *Manual steps*: add the reachability question
      (decision 1) and its cannot-tell rule (decision 4).
- [ ] Rewrite "The first listing ends the turn" and "End `⚠️`" into the two
      shapes (decision 2). The `live.refusedReach` routing stays as it is,
      but is used only in the needs-an-action shape.
- [ ] `rules/spec-reports.md` *Open manual steps are rows*: the steps and the
      engine output print only when they can be done now. Otherwise `Next`
      is the single action. Keep the worked example and add the second shape.
- [ ] Update `assets-manual-steps.test.js`. Replace "Next names how to reach
      the work before the steps" and "Next commits the built code before it
      reaches for the work" with tests for each shape. Add a stays-silent
      test that a report with no open steps keeps its one-row `Next`.
- [ ] Run `pnpm build`, then `pnpm test`: green before the phase is done.
