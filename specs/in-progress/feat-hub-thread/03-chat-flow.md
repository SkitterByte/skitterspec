# Phase 3 — The thread reads as a chat ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done · steps open

**Goal:** the thread reads top to bottom like a conversation that grows: new messages are added below the last one, nothing above them moves or vanishes, and the reply box stays where it is (operator, 2026-12-15: "it doesn't feel like a chat, it feels like random pages reloading").

## Tasks

- [x] Fold only what a finished phase closed: turns from before the latest phase boundary fold to one line; every turn since stays open (decision 11). `foldThread` takes the boundary; a thread with none folds nothing
- [x] Draw each turn as one agent message holding its question: the question's title and detail sit inside the message that asks it, above the reader's replies, never after them
- [x] Order the thread strictly by time: agent message, then the replies to it with their receipts, then the next agent message
- [x] Status lives in the receipt line only: drop the dashed "gets your message after…" and "has your answer…" panels; the stall box is the one panel, after its two minutes
- [x] Live updates append: the thread region merges new entries by id (`data-live-merge`) and redraws only receipts that changed, so the page never re-lays out what is already read
- [x] Scroll to the newest entry when one arrives, only when the reader was already at the bottom; otherwise show a "New message ↓" pill
- [x] The reply box is pinned to the bottom of the viewport and keeps its height: chips change in place, the button's word changes, the box does not swap layouts between reply and queue
- [x] Extend `spec-thread.test.js`: turns since the phase boundary stay open, the question sits inside its turn before the replies, no dashed status panel, entries carry stable ids for merging
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Answer a question on the page and read the thread as it grows
  - Where: a spec waiting on a question, with its agent running
  - Result: your reply and the agent's next message are added below what was there; nothing above moves or folds, and the reply box stays in place
  - Why a person: whether it reads as a chat is a judgment by eye
  - Blocks: phase 4
