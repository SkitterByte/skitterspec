---
github_identifier: "#496"
github_url: "https://github.com/SkitterByte/skitterspec/issues/496"
---

# A spec that needs you opens on your turn

> **Type:** Feature
> **Name:** feat-turn-page (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/496
> **Area:** packages/common/src/env/specpage.js, packages/common/src/hub/{page,data}.js, packages/common/assets/hub/hub.css, packages/common/assets/review/{page.html,spec.css}
> **Epic:** epic-hub
> **Waits on:** feat-turn-engine
> **Docs:** review, hub

## Summary

Opening a spec that needs you shows one ordered list of what the agent needs,
one item at a time, with the agent's own message on top, instead of six tabs
and no order. After each answer the page shows the agent reading it, says
when it has not been picked up, and shows the new plan when the agent changes
it. The hub's card names the current item and how many follow.

## Problem

The spec page opens on the first tab that needs the reader, but Steps,
Questions and Review sit side by side, so a reader can review before doing
the steps the review depends on, or leave with an item undone. Once an answer
is sent from a phone, nothing says whether an agent took it. The design of
2026-12-09 (`design/`, epic-hub decision 8) fixes both; `feat-turn-engine`
supplies the data.

## Acceptance criteria

- A spec with a posted turn opens on it: the agent's message, the TurnBar,
  the current item open, done items folded to one line, later items one grey
  line each (proven by `node --test packages/common/test/spec-page.test.js`).
- Summary, Spec, History and Reviews sit behind "About this spec", with a bar
  back to the turn; a spec with no turn opens as it does today (proven by
  `spec-page.test.js`, the no-turn case as its stays-silent pair).
- After an answer the page shows the Waiting box (Sent, Picked up, Replying),
  later items marked "may change", and moves on by itself when the agent
  re-posts; with script off a Refresh link does the same (proven by
  `spec-page.test.js` for each state's markup, and the manual check in
  phase 2).
- Not picked up shows the amber box with the `/spec-resume <spec>` line, plan
  changed shows the reply on top with New items, and a finished turn shows
  "That's everything for now" (proven by `spec-page.test.js`).
- The hub card reads "<type>, then N more", "Reading your answer" under
  Running and "Answer not picked up" under Needs you, and the phone's arrows
  and a notification link open at the current item (proven by
  `node --test packages/common/test/hub-page.test.js`).

## Decisions

1. **The design in `design/` is what is built**: `TURN.md`, `turn.css` and
   the 13 screens (`T…` desktop, `TP…` phone). Its rules join
   `assets/hub/hub.css`, as the design system's bundle does. The pages are
   drawings: take markup and classes, never ship them.
2. **A posted turn decides where a spec opens.** This overrides
   `feat-spec-page-questions` decision 22 while a turn is posted. Steps,
   Questions and Review stop being tabs and become items, built from the
   parts they already have (ScriptBox, QuestionCard, MessageStep, WaitStep,
   ProofStep, ReviewBar).
3. **No turn means today's page.** A spec whose agent predates the turn, or
   that needs nothing, opens on Summary or its first tab as now.
4. **Only the current item is a form.** Done and later items carry no
   controls, matching the server's refusal in `feat-turn-engine` decision 4.
5. **Both pages poll the turn while an answer is in flight**, every few
   seconds, and swap in the new state; polling stops when nothing is in
   flight. With script off the Waiting box has a Refresh link. This widens
   the spec page's script past Copy, Paste and drafts
   (`feat-spec-page-questions` decision 26), still dependency-free.
6. **The page words what the engine reports.** Stage names, the heartbeat's
   reason and the resume command come from `turnStatus`; the page never
   guesses a state the engine called cannot-tell.

## Solution overview

`specpage.js` gains a turn view drawn from `spec-env turn show`'s data: the
message, the TurnBar, the current item rendered by the existing item parts,
and folded done and later lines. The old tabs move to an About view. A small
script polls the served turn and status while an answer is in flight.
`hub/page.js` takes the current item's type and count for the card, and the
groups `feat-turn-engine` phase 2 adds.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | spec page opens on its turn; About view holds Summary, Spec, History, Reviews |
| Route/UI | update | hub card: "<type>, then N more", "Reading your answer", "Answer not picked up" |
| Route/UI | update | phone arrows and notification links open at the current item |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The turn view and About, on a desktop | ✅ | [01-turn-view.md](01-turn-view.md) |
| 2 | Waiting, not picked up, plan changed, done | ✅ | [02-states.md](02-states.md) |
| 3 | The phone, and the hub card | ✅ | [03-phone-and-hub.md](03-phone-and-hub.md) |

## Open questions

- None.

## Changelog

- 2026-12-09 — Spec created from the "your turn" design handoff, copied into
  `design/`. Its links to `../pages/` and `../hub.css` point at the second
  handoff in `tmp/hub-design/`, which is git-ignored.
- 2026-12-09 — Phase 1: the branch forked before `feat-turn-engine` landed,
  so it was rebased onto main (two spec-only commits, never pushed) to get
  `env/turn.js`. Built with four deviations from the drawings:
  - About's four views follow **Your turn** in the tab strip rather than
    sitting behind a header button; each still carries BackToTurn.
  - The review item links to the diff page, where the verdict buttons
    are, rather than drawing the diff inside the turn.
  - The turn's rules sit between markers in `hub.css`, and the spec page
    loads that section alone, since the rest of `hub.css` is the hub's shell.
  - A turn with nothing left opens today's page until phase 2 draws `TDone`.
- 2026-12-09 — Phase 2: `<spec>/turn` now carries `status` and `unread`
  beside the turn, since that is what the page polls. The poll reloads the
  page when the turn number or the stage changes, rather than patching it in
  place. "Next for you" on `TDone` names the next spec on this project's
  review server whose turn is open; the hub's cross-project pick is phase 3.
  Once the agent has replied, its first message folds under the reply.
- 2026-12-09 — Phase 3: the spec page's turn view was already one column,
  so the phone needed only its narrow rules (`.spec .agm`, `.spec .stp`).
  The hub has no notifications of its own, so "a notification link" is
  read as any `?row=` link: every way into an item opens the spec's page
  at `?tab=turn`. Only Now polls, swapping its list and leaving the opened
  item alone. Epic warning at the start: `feat-hub-address` also edits
  `hub.css` and `hub/page.js`.
- 2026-12-09 — Folded into phase 3, at the reader's choice: phase 3's own
  step page showed Send result and Done side by side, and its `Result:` cut
  off at "then back to". A step that asks for a result now has no Done, and
  a result judged pass ticks it on the next apply. A step with nothing to
  run asks "Say what you saw". `Where:` and `Result:` fields read their
  wrapped lines. The turn view reuses that screen, so a turn would have
  carried the same confusion.
- 2026-12-09 — Phase 3, from the phone check: the hub's item drew its own
  question form above the spec's page, which drew the same question in the
  turn view. With a turn posted and the page served, the hub now draws no
  question, verdict or steps panel of its own. Its old form still has no
  sign that a tap was taken, and shows a repeat tap's refusal over the
  success; with no turn posted that form remains. Raised as a follow-up.
- 2026-12-09 — Phase 3, second phone pass: the question sat below two
  headers, a tab strip, a squeezed bar and three-row done lines. Framed in
  the hub, the page now hides its own header; done lines carry a short
  time on a second line; on a phone only the bar's current segment keeps
  its words; the "N of M" chip over the item is gone, as the bar says it.
- 2026-12-09 — Follow-up surfaced: the turn view framed in the hub on a
  phone is not clear enough yet, even after the second pass; it wants a
  design pass with Claude design before more is built on it.
- 2026-12-09 — Follow-up surfaced: the engine has no rule that a posted
  turn's current item needs the reader, so a spec whose tree is dirty shows
  as "being built" under Running while it waits on you. Not decided here.
- 2026-12-09 — Follow-up surfaced: the hub's own question form (specs with
  no turn) gives no sign a tap was taken, and a repeat tap's refusal hides
  the success. Being specced on its own.
- 2026-12-11 — Completed; all phases done, tests green. Deferred as
  follow-ups: a design pass on the turn in the hub on a phone, and a
  posted turn reading as needing you while the tree is dirty.
