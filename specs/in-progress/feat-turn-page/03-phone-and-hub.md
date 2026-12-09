---
github_issue_id: "#499"
---

# Phase 3 — The phone, and the hub card ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the turn works on a phone, and the hub's card and links lead to the
current item; proven by `spec-page.test.js` and `hub-page.test.js`.

## Tasks

- [ ] Phone screens (`TPTurn.html`, `TPTurn2.html`, `TPWait.html`,
      `TPChanged.html`, `TPDone.html`): the opened item is the screen
- [ ] Hub card: the current item's type and "then N more"; "Reading your
      answer" under Running; Look, "Answer not picked up" under Needs you
- [ ] The phone's next and previous arrows, a notification link and Now open
      a spec at its current item; About's Go back does too
- [ ] Poll the hub's rows while any answer is in flight, as the spec page does
- [ ] Tests: card text for each type and count, both groups, links carry the
      current item; `pnpm build && pnpm test` green
- [ ] Docs: the card and groups in `hub`; run
      `node scripts/docs-freshness.js verify hub`

## Manual steps

- [ ] Answer from the phone through the hub
  - Where: the hub on a phone, a spec in Needs you
  - Result: the card moves to Running, "Reading your answer", then back to
    Needs you with the next item's type, or off the list when done
