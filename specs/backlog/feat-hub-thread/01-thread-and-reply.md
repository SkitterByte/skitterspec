---
github_issue_id: "#568"
---

# Phase 1 — Thread log, thread render and the reply box for questions and verdicts ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the spec page is a thread with one reply box; questions and verdicts are answered through chips in it (screens 1 and 3, without the panel).

## Tasks

- [ ] Add `env/thread.js`: append a line to `<spec>.thread.jsonl` (kind, at, by, body), read it oldest first, fold finished turns, and report unreadable lines as a count (decision 2)
- [ ] Append from the existing writers: turn post (message, items, report rows, Next line), question asked/answered, verdict pass, step press
- [ ] Render the thread in `specpage.js`: folded history line, agent message (agent tag + time + prose), report `<table>`, question (16/600 heading + context, asked once), Next line, your message bubble
- [ ] Render the reply box: label, chips (single-select, toggle off, `aria-pressed`), textarea whose placeholder follows the chip, Send naming what it sends (`Send "Spec it now"`), disabled with nothing chosen, ⌘⏎ sends
- [ ] Chips from a question's options; verdict chips from the page's button set (Commit / Commit & continue / Request changes, or Commit & Start / Commit when authoring); no chip + note = free-text answer or Discuss (decision 3)
- [ ] Route one reply through `_forward` and the review server to the right store; keep the first-answer-wins and window rules of `ask.js` and passes
- [ ] Move Summary, Spec, History and Reviews under "About this spec"; remove the Questions and Review tabs and the separate verdict bar (Steps tab stays until phase 3)
- [ ] Keep the reply box outside the live-swapped region so a half-typed note survives a swap
- [ ] Update `spec-diff/turn.md` and `ask-wait.md`: a post carries one Next line
- [ ] Add `thread-log.test.js` and `spec-thread.test.js`: fold counts, unreadable line reported, one Send per state, button label, chip routing, escaping of agent and reply text
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.
