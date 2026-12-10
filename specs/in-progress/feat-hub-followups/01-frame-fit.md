---
github_issue_id: "#548"
---

# Phase 1 — The framed spec page fits on a phone ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

> **Note:** a stopgap. `feat-agent-feed` and `feat-hub-agents-home` remove the framed item.

**Goal:** a hub item's framed spec page shows its full height on a phone, Send and verdict buttons included, and keeps fitting as it grows.

## Tasks

- [ ] Reproduce: render a hub item with an open question and a verdict bar, and find what `FIT_JS` measures short (the frame's layout, the observed element, or load order)
- [ ] Write a failing test for the cause, then fix it (observe `documentElement` or use a `MutationObserver`, re-fit after `QUESTIONS_SCRIPT` adds cards, drop any `100vh`/fixed layout inside a frame)
- [ ] Make sure the phone bottom bar leaves the frame's last control reachable (bottom padding equal to the bar's height)
- [ ] Add or extend the hub page tests; run `pnpm build` and `pnpm test`, green before the phase is done

## Manual steps

- [ ] Open a spec with an open question in a hub item on the phone, scroll to the bottom, and press Send
  - Where: phone, the hub link
  - Result: the answer is accepted without opening the review page directly
