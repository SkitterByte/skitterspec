---
github_issue_id: "#418"
---

# Phase 2 — Document the limit ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** the docs say when a session's title changes and when it cannot, and
the suite carries no test for a fix that cannot be built. Phase 1 measured
that no hook can change a title mid-turn in a way that holds.

## Tasks

- [x] Remove the `todo` test `a tool call in a spec worktree sets the tab
      title the prompt could not` from
      `packages/common/test/session-title-hook.test.js`
- [x] Add a test that a background task's notification, as a prompt in a spec
      worktree, retitles the session: it is what ends the stale window, and
      nothing pins it today
- [x] `docs/reference.html`, the `spec-env title` row: a title changes on a
      typed prompt or a background task finishing, never in the middle of a
      turn, so a session that enters a spec mid-turn shows it from the next
      of either. Run `node scripts/docs-freshness.js verify reference`
- [x] Say the same in the `ON EVERY PROMPT` paragraph of
      `packages/common/assets/hooks/session-title.cjs`
- [x] Add a stays-silent test: a tool call, the end of a turn and a
      notification set nothing
- [x] Sync this repo's installed copy, `.claude/hooks/session-title.cjs`
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done
