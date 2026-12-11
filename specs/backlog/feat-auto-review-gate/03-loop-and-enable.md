---
github_issue_id: "#591"
---

# Phase 3 — The loop fixes, re-reviews and stops; this repo turns it on ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** an auto run works a blocking finding, stops when it cannot clear one, and shows what the reviewer said for every phase.

## Tasks

- [ ] Rewrite `autonomous.md` step 2: render with `--run-reviewers --snapshot`, read the gate, and while it is `blocking` and rounds are under `maxFixAttempts`, fix the findings and render again; then commit, or stop with reason `review`
- [ ] Add "a blocking finding after the fix limit" and "the reviewer did not run" to its stop conditions; on a stop, the phase's page is the need, with the findings as its checks
- [ ] Scope `SKILL.md`'s "Findings never gate" to supervised phases, and point at `autonomous.md` for auto
- [ ] Show the reviewer outcome and rounds per phase on the run page and the final page (`runpage.js`); a run with no reviewer says "unreviewed"
- [ ] Add the `claude` reviewer to this repo's `specs/.core/env.config.json` (decision 10)
- [ ] Update `docs/review.html` and `docs/reference.html`, then `node scripts/docs-freshness.js verify review reference`
- [ ] Extend `assets-autonomous.test.js` (the step and the stop conditions are present) and `runpage.test.js` (outcome per phase, "unreviewed")
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Build a one-phase toy spec on auto whose task asks for a function that its own test does not cover
  - Where: a hosted session started from the hub
  - Result: the run page shows the reviewer's blocking finding, at least one fix round, and then a commit or a stop on the finding
