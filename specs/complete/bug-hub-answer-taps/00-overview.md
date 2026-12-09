---
github_identifier: "#508"
github_url: "https://github.com/SkitterByte/skitterspec/issues/508"
---

# Bug: a hub answer tap shows nothing, and a repeat hides the success

> **Type:** Bug
> **Name:** bug-hub-answer-taps (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/508
> **Area:** packages/common/src/hub/page.js, packages/common/src/hub/server.js
> **Docs:** hub

## Symptom

Found on a phone during `feat-turn-page` phase 3, answering a question from
the hub's opened item (a spec with no posted turn):

1. Each option is a submit button drawn with a radio circle. One tap sends
   the answer at once, but nothing on screen changes: no checked state, no
   "Sending…", every button still live. So the reader taps again.
2. The repeat taps are refused by the project ("q3 is already answered"), and
   the item then shows "'Sent from the hub' was refused — q3 is already
   answered", though the first tap was recorded and picked up.

Repro: answer an open question from the hub, then post the same answer again;
open the item.

## Root cause

`render.answer` (`hub/server.js`, the `sent.set` after `sendAnswer`) keeps one
receipt per row and replaces it with every outcome, so a repeat's refusal
overwrites the first tap's success. Verdicts have a `spent` state for a repeat;
answers have none. And `answerHtml` (`hub/page.js`) draws each option with the
`.r` radio circle and ships no script to mark a tap, so the page gives no sign
until the redirect returns.

## Failing test (red)

- `hub-forward.test.js` — "a second tap on the same option does not turn the
  first tap's success into a refusal": two `render.answer` calls through the
  hub's real renderer to a real answer route, then the item must not say
  "was refused" and must say `Answered: “Keep them”`. Red:
  `AssertionError: the recorded answer is not reported as a failure`.
- `hub-page.test.js` — "a hub option looks like the button it is, and a tap
  marks it and holds the rest": no `.r` circle, a `data-one-tap` form, and
  the marking script on the page only where such a form is. Red:
  `AssertionError: no radio circle on a button that sends`.

Run: `node --test packages/common/test/hub-forward.test.js packages/common/test/hub-page.test.js`.

## Fix

- [x] Keep a success: a refusal after a successful answer to the same
      question never replaces it; where the answer on record is the one
      sent, the item says "Answered: <label>", and where another stood, it
      says which
- [x] Options look like buttons (no radio circle); a small dependency-free
      script marks the tapped one "Sending…" and disables the rest; with
      script off the form still sends
- [x] Failing tests now pass (GREEN); `pnpm build && pnpm test` green
- [x] Docs: the hub's question form in `hub`; run
      `node scripts/docs-freshness.js verify hub`

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub item: option buttons, "Sending…", "Answered: <label>" after a repeat tap |

## Decisions

1. **One tap still sends.** The hub is for answering fast; the options lose
   the radio look instead of gaining a Send step.
2. **The first answer's receipt wins.** The project already refuses a repeat;
   the hub stops reporting that refusal over the success it follows.

## Changelog

- 2026-12-09 — Bug reproduced; failing tests added (red). Raised from
  `feat-turn-page` phase 3's phone check, where the hub's form was replaced
  by the spec's page for specs with a posted turn.
- 2026-12-09 — Fixed: a repeat refusal keeps the first answer's receipt
  ("Answered: <label>", or which answer stood), and options are plain
  buttons marked "Sending…" with the rest held on tap; tests green. A
  refusal with no success before it is still shown, since the hub cannot
  tell which answer stood. `feat-turn-page` also edits `hub/page.js` and
  `docs/hub.html`, so whichever lands second rebases over the other.
- 2026-12-09 — Completed; fix green, suite green.
