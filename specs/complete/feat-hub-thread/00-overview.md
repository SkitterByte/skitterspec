---
github_identifier: "#567"
github_url: "https://github.com/SkitterByte/skitterspec/issues/567"
---

# Hub thread: the spec page as one thread with one reply box

> **Type:** Feature
> **Name:** feat-hub-thread (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/567
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/env/ (specpage.js, turn.js, ask.js, steps.js, manual.js, review.js, needs.js, new thread.js), packages/common/src/hub/ (page.js, server.js, forward.js, agentpage.js, inbox.js, names.js), packages/common/assets/review/ (spec.css, page.html), packages/common/assets/hub/hub.css, packages/common/assets/skills/spec-diff/ (turn.md, ask-wait.md, review-wait.md), docs/hub.html, docs/review.html
> **Docs:** hub, review, reference

## Summary

A spec's page becomes one thread, read top to bottom like the CLI, with one
reply box at the foot. Every answer, verdict, step result and note goes
through that box. Every message you send shows a live receipt. A step that
fails can be answered from the page, with pasted output or a screenshot. The
changes are always one press away, beside the thread.

## Problem

The CLI is a stream with one input. The hub turns every turn into tabs, step
boxes, a progress strip, a three-panel "sent" box and buttons (Done, Send,
Refresh, Go on) that seem to contradict each other. A step that fails has
nowhere to be answered, so you go back to the terminal. Once you send
something you cannot tell whether anything picked it up. The design handoff in
[design/README.md](design/README.md) (screens in `design/screens/`) is the
source of truth for the look.

## Acceptance criteria

- Every state with a question, step or verdict has exactly one Send (or Queue)
  button, and no Done buttons, radio lists or verdict bar anywhere (proven by
  `node --test packages/common/test/spec-thread.test.js`).
- A question's options, a step's outcomes and a review's verdicts render as
  chips in the reply box; a chip, a note or both send as one message, and the
  button names what it sends (proven by `spec-thread.test.js`).
- Turns from before the latest finished phase, answered questions and done
  steps fold to one line each with Show; every turn since stays open and new
  messages are added below it, read from the spec's thread log (proven by
  `node --test packages/common/test/thread-log.test.js`).
- After Send the receipt shows Sent within 1s, then Picked up and replying,
  without a reload (proven by `node --test packages/common/test/thread-receipt.test.js`
  and phase 2's manual step).
- With the agent stopped, an amber stall box appears at 2 min, says the answer
  is kept, and gives the hand-over command with Copy (proven by
  `thread-receipt.test.js` with a fake clock).
- While the agent is working the box reads "Message SKS 1 — or ask it
  something", and a message is queued to its inbox, not interrupting (proven by
  `thread-receipt.test.js`).
- A step answered "It didn't work" with pasted output reaches the agent with
  both, and a screenshot sent from a phone reaches it as a file path (proven by
  `node --test packages/common/test/thread-steps.test.js` and phase 4's manual
  step).
- Scripts in a step card wrap, with no horizontal scrollbar (proven by
  `thread-steps.test.js` asserting `pre-wrap`, and phase 6's manual step).
- The changes button is in the reply box on every turn and opens the diff
  beside the thread; line notes made there ride with the Request changes reply
  (proven by `node --test packages/common/test/thread-changes.test.js`).
- On a phone the thread and reply box are usable at 390px, targets are ≥ 44px
  and the textarea is 16px (proven by phase 6's manual step).
- The agent page answers its spec's current item through the same reply box
  (proven by `node --test packages/common/test/agent-page.test.js`).
- All agent, spec and pasted text is escaped (proven by an escaping case in
  each test file above).

## Decisions

1. **The thread is the spec page, not a hub view.** `specpage.js` renders it;
   the hub frames it as now and drops its own question, verdict, sent, next
   and start panels. The CLI banner's link and the hub show the same thread.
   Rejected: a native hub thread, which leaves two surfaces to keep in step.
2. **History is an append-only thread log**: `<spec>.thread.jsonl` beside the
   other sidecars. Every posted turn, every reply, every delivery event is a
   line. The thread is a read of it, and `turn.json` stays the current item's
   gate (feat-turn-engine decision 4). Rejected: current turn only, which
   cannot fold "4 earlier turns". A line that will not parse is shown as
   "1 entry could not be read", never dropped silently.
3. **One reply = one message.** Chip (0..1), note, attachments. It maps onto
   the existing stores rather than replacing them: a question's answer
   (`ask.js`), a step's press or problem (`steps.js`), a verdict pass
   (`review.js`), or an inbox message (`inbox.js`) when no item is open or the
   agent is working. Free text is always allowed: with no chip, a verdict
   reply is Discuss and a step reply is a message.
4. **Receipts are derived, never asserted.** Sent = the reply's own `at`.
   Picked up = its `claimedAt` (or the inbox's `deliveredAt`). Replying = the
   bound agent working since the pick-up (liveness roster). Replied = a newer
   agent entry in the thread log. Stalled = sent, not picked up after 2 min.
   A state the page cannot read shows nothing past Sent, never a guess.
5. **The name shown is the agent bound now.** Where a different session takes
   the spec over, the thread says so in one line (`SKS 4 picked this up`) and
   the stall box names that session's tab. This departs from the handoff's
   rule 10 on purpose: the stall box tells you which tab to type in, so the
   name must be a real tab.
6. **Screenshots are in scope.** A phone's "It didn't work" offers
   Screenshot. The image is stored beside the sidecars, bounded in size and
   type, never served back as anything but an image, and delivered to the
   agent as a file path with the reply.
7. **Steps say where and how they can end.** A step with a script is "at the
   desk", otherwise either. Default outcomes are Done / It didn't work / Skip
   for now; an optional `- Outcomes:` bullet under a manual step names its
   own. The short title is the existing step label, cut to 50 chars.
8. **Line notes stay**, made in the changes panel and sent with Request
   changes as part of one reply.
9. **The agent page joins last.** It shows its spec's current item through
   the same reply box, so no page keeps Done buttons or a second form.
10. **Standalone, not in epic-hub-agents.** `feat-hub-agents-home` rewrites
    the hub list and sidebar; this rewrites the spec pane. Whichever lands
    second rebases over `hub/page.js`.
11. **The thread grows; it never re-lays out.** Only turns from before the
    latest finished phase fold. A turn's question sits inside its message,
    new entries are appended by id and the reply box is pinned. Rejected:
    folding everything before the latest turn (phase 1), which made every
    turn read as a new page.

## Solution overview

`env/thread.js` owns the log: append, read with folding, and derive each
reply's receipt. Turn posts, answers, step presses, verdict passes and inbox
sends each append one line. `specpage.js` renders, oldest first: folded
history, agent messages and report tables, the current question or step card,
the Next line, your messages with receipts, then the reply box. Summary, Spec,
History and Reviews move under "About this spec". The reply box posts one form
to the existing forward route; the engine routes it to the right store. Live
updates (`feat-hub-live-updates`) redraw the thread and receipts; the reply
box sits outside the swapped region so a half-typed note survives. The diff
page's file list and hunks become the changes panel, opened beside the thread.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Sidecar | add | `<spec>.thread.jsonl` (turns, replies, delivery events) |
| Sidecar | add | `<spec>.attachments/` (pasted output, screenshots) |
| Route/UI | update | spec page: tabs → thread + reply box + About this spec |
| Route/UI | update | hub item pane: own panels removed, header meta line, ⋯ menu |
| Route/UI | update | hub list card: receipt on its second line |
| Route/UI | add | changes panel beside the thread (`j`/`k`, Phase/Whole spec) |
| Route/UI | update | agent page: needs answered through the reply box |
| Endpoint | update | `_forward/<project>/<spec>` accepts one reply (chip, note, attachments, line notes) |
| Spec format | add | manual step `- Outcomes:` bullet |
| Skill/rule | update | spec-diff turn.md / ask-wait.md: posts carry Next, replies carry attachments |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Thread log, thread render and the reply box for questions and verdicts | ✅ | [01-thread-and-reply.md](01-thread-and-reply.md) |
| 2 | Receipts, the stall box and queued messages | ✅ | [02-receipts.md](02-receipts.md) |
| 3 | The thread reads as a chat | ✅ | [03-chat-flow.md](03-chat-flow.md) |
| 4 | Step cards that can fail, with pasted output | ✅ | [04-steps.md](04-steps.md) |
| 5 | Screenshots as attachments | ✅ | [05-screenshots.md](05-screenshots.md) |
| 6 | The changes panel beside the thread | ✅ | [06-changes-panel.md](06-changes-panel.md) |
| 7 | Hub chrome, phone and removals | ✅ | [07-hub-and-phone.md](07-hub-and-phone.md) |
| 8 | The agent page through the same reply box | ✅ | [08-agent-page.md](08-agent-page.md) |

## Open questions

- None

## Changelog

- 2026-12-11 — Spec created from the hub-thread design handoff (kept in
  `design/`). Rule 10 (one fixed agent name) replaced by decision 5.
- 2026-12-11 — Phase 1: the TurnBar and numbered later items went with the
  old turn view, ahead of phases 3 and 6. The diff page keeps its verdict
  bar until phase 5 makes it the changes panel.
- 2026-12-11 — Phase 2: the stall box hands an answer or step over with
  `/spec-resume <spec>`, since `/spec-reviewed` only claims verdicts.
- 2026-12-15 — Phase 2 manual check: a turn posted with no items (the
  agent replying) dropped the page back to the old tabs, hiding the
  thread. A turn that was read now always opens the thread.
- 2026-12-15 — Rebased onto feat-review-link-pairs: a link grant now
  admits the thread's reply too, as it does an answer, verdict or step.
- 2026-12-15 — Phase 2 checked by eye: Sent, Picked up, replying and the
  reply moved with no reload. The operator found the move between layouts
  stark (question and receipt on top, the box far below); phase 6 gained
  a Flow task. Going live needs `pnpm build` before the server serves the
  branch's pages.
- 2026-12-15 — Decision 11 added and phase 3 inserted (the thread reads as
  a chat); phases 3–7 became 4–8. Phase 7's Flow task moved into it.
- 2026-12-15 — Phase 3: a reply is sent in place as JSON instead of a form
  post, since the 303 reload was itself a "new page". A step keeps its own
  card with no box below it until phase 4. Each earlier turn shows what it
  asked as one "Asked:" line inside its message.
- 2026-12-15 — Phase 4: only plain steps moved into the reply box; a step
  that sends a message or waits on someone, and a proof, keep their own
  card. Skip for now is a new problem reason, `skip`, so the agent reads it
  through the steps store and nothing is ticked. The Steps tab stays on a
  page with no turn posted, where it is still the only way to the steps.
  The header now stays pinned (operator, 2026-12-15).
- 2026-12-15 — Phase 5: a screenshot is sent as base64 JSON to its own
  `<spec>/attach` route (the hub forwards bodies as text) after the page
  shrinks it to a JPEG at most 1600px across; the reply carries only its id.
  Only a step's reply takes one for now. The relay forwards verdicts and
  answers, not replies, so it has nothing to pass on.
- 2026-12-15 — Phase 6: the panel is the diff page itself in an iframe at
  `?tab=review&panel=1`, which drops its verdict bar and tabs, folds checks
  to a line and steps files with j/k; the thread reads its marks through
  `reviewMarks()` when a verdict is sent. The button counts uncommitted work
  (`specSummary`), so a committed phase shows `Changes`. Its tests joined
  `spec-thread.test.js` rather than a new file. Inside the hub's fitted frame
  the panel and the pinned header do not stick; phase 7 reworks that chrome.
- 2026-12-15 — Phase 7: the hub's header reads its phase from the engine's
  "phase N of M" words, as the card's strip does, since a hub row carries
  no phase list. The pair command in the ⋯ menu is `skitterspec host pair`.
  A different single test failed on alternate full runs (grants, live
  frames); each passed alone and on the rerun.
- 2026-12-15 — Phase 8: the agent page shows its spec's thread in a frame
  rather than drawing the item itself, so the one renderer is the thread
  page; its Messages box is the reply box in queue mode, and the message
  route takes `note` as well as `text`. Without a served spec it keeps its
  need cards, as before.
- 2026-12-15 — Completed; all phases built, tests green. Deferred, by the
  operator's Complete: phase 5's phone screenshot check and phase 7's 390px
  phone check stay open under their Manual steps.
