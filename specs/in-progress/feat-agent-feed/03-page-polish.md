# Phase 3 — Agent page: feedback, cards, verdict bar ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a press on the agent page is seen at once, each need reads as one
card, and the verdict is as hard to miss as on the review page.

Raised on the phone check of phase 2 (2026-12-11): nothing showed after a
press until a slow reload; the needs ran together; a Done-only step showed a
Result box and Send result beside Done; Commit & Continue was a plain second
button that scrolled away.

## Tasks

- [ ] Every press shows `Sending…` at once and disables its form's buttons;
      the need fades until the page comes back, which says Sent or why not
- [ ] Measure a press end to end and the reload after it; bring both under
      a second where the hub is the cost (cache what it re-reads)
- [ ] Each need is a card: its kind chip, title and `since` in one header
      line, then its body; nothing floats between cards
- [ ] A step with no script shows its good result as text and offers only
      Done and Didn't work: no Result box, no Send result
- [ ] The review need uses the review page's verdict bar, pinned to the
      bottom of the screen while a review is open
- [ ] Tests (`agent-page.test.js`): the Sending script is wired on every
      form, one card per need, no Result box on a script-less step, the
      verdict bar is drawn for a review need; `pnpm build && pnpm test` green

## Manual steps

- [ ] Open SKS 1's agent page on your phone, from the link SKS 1 gives in its chat
  - Where: your phone
  - Result: each need is its own card, and the review's verdict bar sits at the bottom of the screen

- [ ] Press Done on a step
  - Where: your phone, the agent page
  - Result: `Sending…` shows at once, then the page says Sent within a second

- [ ] Press Commit on the verdict bar
  - Where: your phone, the agent page
  - Result: `Sending…` shows at once, then Sent, and SKS 1 commits phase 3
