---
github_issue_id: "#465"
---

# Phase 3 — Skills ask through the page ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the lifecycle skills post their decision points and wait, proven
by the asset tests and one real question answered from a phone.

## Tasks

- [ ] Write `packages/common/assets/skills/spec-diff/ask-wait.md`: post, the
      banner, the wait, the claim, recording a tab reply, re-arming
- [ ] Route the offered unblock through it in
      `assets/rules/offered-unblocks.md`, keeping once-per-obligation
- [ ] Route the follow-up offer in `assets/rules/spec-reports.md`
- [ ] Route an autonomous run's stop in `assets/skills/spec-next/autonomous.md`
- [ ] Route the grill's batched questions in `assets/skills/spec/SKILL.md`
- [ ] Say in each place that a `file://` page starts no wait, as the review
      wait does
- [ ] Extend the asset tests for the new file and the changed wording; run
      `pnpm build` first
- [ ] Update `docs/reference.html` and run
      `node scripts/docs-freshness.js verify reference`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Start an autonomous run that will stop on a question, answer it from
      the phone, and check the run carries on with that answer
