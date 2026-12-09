---
github_issue_id: "#493"
---

# Phase 1 — The turn file, its verbs and its order rule ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** an agent can post a turn and anyone can read it with each item's
state derived, and the server refuses an answer out of order; proven by
`turn.test.js` and `turn-serve.test.js`.

## Tasks

- [ ] Add `env/turn.js`: `turnPath`, read/write through `sidecar.js`, and
      `validateTurn` (message and titles bounded and escaped like a question,
      up to 12 items, types `question · steps · message · wait · proof ·
      review`, each with a `ref` the spec can resolve)
- [ ] Derive state from the answer files: an item is done once its answer is
      claimed and judged where judging applies, the first not done is
      current, the rest later; `new` by id against the previous turn; `turn`
      counts up
- [ ] Add `spec-env turn post <spec> --file` and `spec-env turn show <spec>
      [--json]` to `cli.js`, with `--reply <text> --changed` on post
- [ ] Serve the turn read-only on the review server, beside the spec page
- [ ] Refuse a page or forwarded answer to a non-current item while a turn is
      posted (questions, steps, review), saying which item is current; leave
      the tab's `ask answer` and its kin untouched
- [ ] Tests: derivation for each item type, new on a changed plan and none on
      an identical re-post, a ref that resolves to nothing refused at post,
      order refused and tab allowed, no turn posted means today's behaviour
      unchanged (the stays-silent case); `pnpm build && pnpm test` green
- [ ] Docs: the verbs in `reference`, the rule in `review`; run
      `node scripts/docs-freshness.js verify reference review`

## Notes

The refs reuse the keys the sidecars already use: question id, `phase.step`
as `steps.js` `targetOf` resolves it, and the review's phases.
