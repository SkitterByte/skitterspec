---
github_issue_id: "#498"
---

# Phase 2 — Waiting, not picked up, plan changed, done ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** after an answer the page follows the agent through its turn and
moves on by itself; proven by `spec-page.test.js` and a live check.

## Tasks

- [x] WaitingForAgent (`TWait.html`): Sent with the time, Picked up, Replying
      with how long; the agent's blue segment in the TurnBar; later items
      "may change"; "you can leave"
- [x] The one-line verdict when nothing changed, then the next item opens
- [x] NotPickedUp (`TNotPicked.html`): amber, the reason from `turnStatus`,
      "your answer is saved", the `/spec-resume <spec>` line; the start
      command when no agent is open
- [x] PlanChanged (`TChanged.html`): the reply on top, New items, renumbered
      later items
- [x] Turn done (`TDone.html`): "That's everything for now", done items, what
      the agent is doing, the next thing that needs you with Open it
- [x] Poll the served turn and status every few seconds only while an answer
      is in flight, and swap in the new state; a Refresh link with script off
- [x] Tests: markup for each state, polling present only while in flight, the
      Refresh link without script; `pnpm build && pnpm test` green

## Manual steps

- [x] Answer a question from the spec page and watch it through
  - Where: a spec with a turn posted and its agent waiting, on the desktop.
    Two things must be in place first, or there is nothing to answer: a
    review server started from this branch (the installed engine has no
    turn view), and a question the agent posted with `spec-env ask` as the
    turn's current item. The agent sets both up and says when they are.
  - Result: Sent, then Picked up within a second, then Replying, then the
    next item opens without a reload

  - Sent from the page, 2026-12-09 13:16 UTC:

  ```result
  is 42 the answer to everything
  ```

  - Judged problem: Not a fail: this spec has no question posted to answer, and the server running is the installed engine without the turn view. I've added the setup to the step.
- [x] Answer one with the agent's tab closed
  - Where: the same spec, its session ended
  - Result: the amber box at once, with `/spec-resume <spec>`
  - 2026-12-09: run on a branch server (port 7762). Step 1's answer went
    Sent 13:21:48.319, Picked up 0.18s later, then Replying once claimed,
    and the page moved on to the next question after the re-post. Step 2
    showed the amber box with `/spec-resume feat-turn-page`, confirmed by
    the reader.
