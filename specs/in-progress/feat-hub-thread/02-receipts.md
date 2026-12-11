---
github_issue_id: "#569"
---

# Phase 2 — Receipts, the stall box and queued messages 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** every sent message shows Sent → Picked up → replying → replied live, a stall is said at 2 min, and the box queues messages while the agent works (screens 2 and 7).

## Tasks

- [x] Derive each reply's receipt in `thread.js` (decision 4): sent, picked up (`claimedAt` / `deliveredAt`), replying (bound agent working since pick-up), replied (newer agent entry); unknown stays at Sent
- [x] Render the receipt line under your message, right-aligned, `role="status" aria-live="polite"`, with elapsed time ticking client-side; it folds into the message once replied
- [x] Render the amber stall box after 2 min unpicked: "Not picked up after 2m. SKS 1 may have stopped. Your answer is kept." plus the hand-over command for that item kind (`/spec-reviewed` for a verdict, `/spec-resume <spec>` for an answer or step, which `/spec-reviewed` cannot claim) with Copy, naming the bound agent's real tab (decision 5)
- [x] Show one line when a different session takes the spec over (`SKS 4 picked this up`)
- [x] While the agent works: no chips, label "Message SKS 1 — or ask it something", secondary Queue button; the message goes to the agent's inbox and shows "Queued, not interrupting"
- [x] Render the dashed "what happens next" box while waiting
- [x] Remove the Sent / Picked up / Replying three-panel box and its Refresh button
- [x] Add `thread-receipt.test.js` with a fake clock: each state, stall at 2 min not before, unreadable roster stays at Sent, queued message lands in the inbox
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Send an answer from the page and watch the receipt move without a reload
  - Where: a spec waiting on a question, with its agent running
  - Result: Sent within 1s, then Picked up, then replying, then the agent's reply

## Notes

- Picked up comes from each store's own claim: a question's `claimedAt`, a
  step entry's, the decision carrying a pass's code, a wait that woke on the
  code, an inbox delivery mark. Picked up counts as replying unless the agent
  is gone, since the claim is the agent at work.
- The reload poll is gone: the live stream redraws the thread, and a small
  clock script ticks the elapsed time and shows the stall box when due.
