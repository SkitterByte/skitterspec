---
github_issue_id: "#495"
---

# Phase 3 — The skills post their turn ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** every skill that stops for the reader posts its turn first and posts
it again after every item, so the page always has one; proven by
`assets-turn.test.js`.

## Tasks

- [ ] `spec-diff/ask-wait.md` and `review-wait.md`: post the turn before the
      banner, with the message in the agent's words and the items in order;
      wait on the current item only
- [ ] After each claimed answer, take the turn: re-post with `--reply`, and
      `--changed` when items were added, dropped or reordered, then wait on
      the new current item or end the turn when none is left
- [ ] `spec-next` (end-of-phase review and manual-steps stops) and the steps
      wait post the same way
- [ ] `spec-next/autonomous.md`: a pause posts one review item covering every
      phase the run built (decision 9)
- [ ] Tests over the built assets: each stopping skill names `turn post`, the
      after-every-item re-post, and one review item at an autonomous pause;
      `pnpm build && pnpm test` green
- [ ] Docs: the agent's side in `review`; run
      `node scripts/docs-freshness.js verify review`
