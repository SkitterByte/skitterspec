---
github_issue_id: "#499"
---

# Phase 3 — The phone, and the hub card 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** the turn works on a phone, and the hub's card and links lead to the
current item; proven by `spec-page.test.js` and `hub-page.test.js`.

## Tasks

- [x] Phone screens (`TPTurn.html`, `TPTurn2.html`, `TPWait.html`,
      `TPChanged.html`, `TPDone.html`): the opened item is the screen
- [x] Hub card: the current item's type and "then N more"; "Reading your
      answer" under Running; Look, "Answer not picked up" under Needs you
- [x] The phone's next and previous arrows, a notification link and Now open
      a spec at its current item; About's Go back does too
- [x] Poll the hub's rows while any answer is in flight, as the spec page does
- [x] Tests: card text for each type and count, both groups, links carry the
      current item; `pnpm build && pnpm test` green
- [x] Docs: the card and groups in `hub`; run
      `node scripts/docs-freshness.js verify hub`
- [x] A step that asks for a result has no Done beside Send result; a
      passed result ticks it on apply; a step with nothing to run asks
      "Say what you saw" (found reading this phase's own step page)
- [x] Read a `Where:` or `Result:` field wrapped over several lines
- [x] Tests for both; docs in `review`
- [x] A served spec with a posted turn opens as its page alone: no hub
      question, verdict or steps panel beside it (found on the phone: two
      forms for one question, the hub's with no sign a tap worked)
- [x] Fit the turn on a phone: the page's own header hidden when framed
      in the hub, short times on a done item's second line, words only on
      the bar's current segment, no position chip over the item

## Manual steps

- [x] Answer from the phone through the hub
  - Where: the hub on a phone, a spec in Needs you
  - Result: the card moves to Running, "Reading your answer", then back to
    Needs you with the next item's type, or off the list when done
  - 2026-12-09: failed in part, on a branch hub (7792). Pass: the card
    read "Question …, then 1 more" under Needs you, and "Reading your
    answer" while the agent had it. Fail: after the reply it showed under
    Running, "Phase 3 of 3 is being built", not Needs you as Steps. The
    worktree was dirty, and the engine reads a dirty tree as building
    before anything else; it has no rule that a posted turn's current item
    needs the reader. The screen itself was judged not clear enough: a
    design pass is wanted.

  - Sent from the page, 2026-12-09 13:51 UTC:

  ```result
  Here's my answer
  ```

  - Judged problem: Not a fail, but it doesn't say what the card showed, and the hub running now is the installed engine, which can't show the new card words. A hub running this branch is needed to check it.
