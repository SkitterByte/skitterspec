---
github_issue_id: "#568"
---

# Phase 1 — Thread log, thread render and the reply box for questions and verdicts ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the spec page is a thread with one reply box; questions and verdicts are answered through chips in it (screens 1 and 3, without the panel).

## Tasks

- [x] Add `env/thread.js`: append a line to `<spec>.thread.jsonl` (kind, at, by, body), read it oldest first, fold finished turns, and report unreadable lines as a count (decision 2)
- [x] Append from the existing writers: turn post (message, items, reply, Next line), a page answer, verdict pass and step press (one `reply` line each, from the receivers, so the hub's posts are logged too)
- [x] Render the thread in `specpage.js`: folded history line, agent message (agent tag + time + prose), report `<table>`, question (16/600 heading + context, asked once), Next line, your message bubble
- [x] Render the reply box: label, chips (single-select, toggle off, `aria-pressed`), textarea whose placeholder follows the chip, Send naming what it sends (`Send "Spec it now"`), disabled with nothing chosen, ⌘⏎ sends
- [x] Chips from a question's options; verdict chips from the page's button set (Commit / Commit & continue / Request changes, or Commit & Start / Commit when authoring); no chip + note = free-text answer or Discuss (decision 3)
- [x] Route one reply through `_forward` and the review server to the right store; keep the first-answer-wins and window rules of `ask.js` and passes
- [x] Move Summary, Spec, History and Reviews under "About this spec"; the thread replaces the turn view's tabs, TurnBar and numbered later items (the diff page's own verdict bar goes in phase 5)
- [x] Keep the reply box outside the live-swapped region so a half-typed note survives a swap
- [x] Update `spec-diff/turn.md`: a post carries one Next line (`ask-wait.md` defers to it, unchanged)
- [x] Add `thread-log.test.js` and `spec-thread.test.js`: fold counts, unreadable line reported, one Send per state, button label, chip routing, escaping of agent and reply text
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Notes

- A question asked and an answer typed in the tab get no thread line: the
  turn already shows the question, and a tab answer is claimed on the spot.
- The report table under the latest message is the latest report written
  after the turn before it.
