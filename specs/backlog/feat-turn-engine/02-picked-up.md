---
github_issue_id: "#494"
---

# Phase 2 — Picked up, the wait stamp and the hub groups ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the page and hub can say whether an answer is sent, picked up,
being replied to, or not picked up, without a timer where a positive signal
exists; proven by `turn-status.test.js` and `hub-agents.test.js`.

## Tasks

- [ ] Write `<spec>.wait.json` (`pid`, `kind`, `since`) when each of the three
      waits (review, question, steps) starts, and remove it when it ends; a
      comment names what could make the stamp lie (a killed wait leaves it,
      which the pid check covers)
- [ ] Add `turnStatus` to `turn.js`: sent, picked up (claimed), replying
      (claimed, no newer post, with how long), not picked up (unclaimed, no
      wait running), and cannot-tell (stamp unreadable or pid unknowable),
      which falls back to 2 minutes
- [ ] Join the `feat-agent-names` heartbeat for not picked up: `working` →
      busy, `waiting` or stale → stuck, with the `/spec-resume <spec>` line;
      no agent at all → the start command, as today
- [ ] Join it in `hub/data.js`: an answer sent, picked up or replied to puts
      the row in Running, "Reading your answer"; not picked up puts it in
      Needs you as Look, "Answer not picked up"; a row carries the current
      item's type and the count after it
- [ ] Tests: each state; a wait running with an unclaimed answer stays sent
      (stays silent); a stale stamp from a dead pid reads as no wait; an
      unreadable stamp waits 2 minutes before accusing; hub grouping for each;
      `pnpm build && pnpm test` green
- [ ] Docs: the groups in `hub`; run `node scripts/docs-freshness.js verify hub`
