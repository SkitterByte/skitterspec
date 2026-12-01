---
github_issue_id: "#404"
---

# Phase 2 — `Commit & Start` runs through to phase 1 ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the `commit-start` verdict commits the spec, puts it in flight and
builds phase 1 with no further prompt. Proven by asset tests.

## Tasks

- [ ] In `packages/common/assets/skills/spec/SKILL.md` Phase C2, drop "and
      **stop there**" from `commit-start` and say the run carries through
      `/spec-start` into phase 1 and ends on that phase's page. Keep the rule
      that it never completes or tears anything down
- [ ] Make the same skill's Report section say that after `commit-start` the
      only block is `/spec-next`'s
- [ ] Check `spec-reviewed/SKILL.md` and `spec-diff/SKILL.md` route
      `commit-start` to the same wording, and fix any that still stop after
      `/spec-start`
- [ ] Add a test that the `/spec` skill's `commit-start` ending names phase 1
      and carries no "stop there"
- [ ] Run `pnpm build`, then `pnpm test`. Green before the phase is done
