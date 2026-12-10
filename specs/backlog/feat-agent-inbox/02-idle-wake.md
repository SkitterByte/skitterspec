---
github_issue_id: "#539"
---

# Phase 2 — Idle wake: one agent wait ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** an idle CLI tab wakes on a message, a verdict or an answer.

## Tasks

- [ ] `skitterspec agent wait --since <t>`: watch inbox, review and ask stores;
      exit naming what arrived; refuse a second wait for the same session
- [ ] Stop hook: if no wait is armed for this session, block once asking for it
- [ ] Update the turn-end wait in the rules and review-wait docs so an agent
      session arms `agent wait` in place of `review wait`
- [ ] Tests (`agent-wait.test.js`): each wake source, a duplicate refused, a
      verdict before a message wins by order; `pnpm build && pnpm test` green

## Manual steps

- [ ] Leave a tab idle, then send it a message from the agent page
  - Where: phone + any terminal
  - Result: the tab starts a turn within 5s with your text
