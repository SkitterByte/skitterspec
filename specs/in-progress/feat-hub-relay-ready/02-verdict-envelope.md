---
github_issue_id: "#486"
---

# Phase 2 — Verdict envelope: phase, head, passId ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a repeated pass returns its first code and a stale pass is refused
at claim time, proven by `env-review-envelope.test.js`.

## Tasks

- [x] Put `head` (the commit the page was rendered from, own worktree only)
      and `phase` (the render's `--phase`, else the armed gate's, else null)
      in the page data, from the CLI and the server renders alike
- [x] Have every pass `page.html` sends carry `phase`, `head` and a fresh
      `passId`, and resend the same `passId` on a retry of that press
- [x] Accept the three fields as optional in `validateNotesBlob`, refusing a
      malformed one by name
- [x] In `receivePass`, return the existing code for a `passId` already
      pending, and `spent` for one claimed or replaced; mint nothing
- [x] Record `passId` on each decision a claim writes
- [x] Refuse a claim (by code or `--claim-since`) whose `phase` or `head`
      differs from the spec's current state. Leave it pending, and name both
      values and the re-render command. A pass without the fields claims as
      before
- [x] Tests: repeat receipt (pending, spent); a replaced press resent late;
      stale phase; stale head; legacy pass; supersede by render unchanged
- [x] Update `docs/review.html` and run
      `node scripts/docs-freshness.js verify review`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

What would fool the staleness check: a mid-phase page re-rendered over
uncommitted edits has the same `head`, so a pass from the earlier render
still reads as current. This is acceptable, because supersede by render
already replaces it when the same page sends again. It is said beside the
check (`passStale`).
