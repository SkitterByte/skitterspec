---
github_issue_id: "#486"
---

# Phase 2 — Verdict envelope: phase, head, passId ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a repeated pass returns its first code and a stale pass is refused
at claim time, proven by `env-review-pending.test.js`.

## Tasks

- [ ] Put `head` (the commit the page was rendered from) and `phase` (the
      armed gate's, or null) in the page data in `review.js`
- [ ] Have every pass `page.html` sends carry `phase`, `head` and a fresh
      `passId`, and resend the same `passId` on a retry of that press
- [ ] Accept the three fields as optional in `validateNotesBlob`
- [ ] In `receivePass`, return the existing code for a `passId` already
      pending, and `claimed` for one in the decisions log; mint nothing
- [ ] Record `passId` on each decision a claim writes
- [ ] Refuse a claim (by code or `--claim-since`) whose `phase` or `head`
      differs from the spec's current state. Leave it pending, and name both
      values and the re-render command. A pass without the fields claims as
      before
- [ ] Tests: repeat receipt (pending, claimed); stale phase; stale head;
      legacy pass; supersede by render unchanged
- [ ] Update `docs/review.html` and run
      `node scripts/docs-freshness.js verify review`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

What would fool the staleness check: a mid-phase page re-rendered over
uncommitted edits has the same `head`, so a pass from the earlier render
still reads as current. This is acceptable, because supersede by render
already replaces it when the same page sends again. Say so beside the check.
