---
github_identifier: "#467"
github_url: "https://github.com/SkitterByte/skitterspec/issues/467"
---

# Verdicts and answers given on the hub

> **Type:** Feature
> **Name:** feat-hub-verdicts (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/467
> **Area:** packages/common/src/hub/{server,page,forward}.js, packages/common/src/env/serve.js, docs/
> **Epic:** epic-hub
> **Waits on:** feat-spec-page-questions
> **Docs:** hub, review

## Summary

A verdict that needs no reading, and a question with listed options, can be
answered on the hub itself without opening the spec's page. The answer takes
the same path into the project as one given on that page.

## Problem

Once the hub lists what needs you, each item is still a click away on
another server. For a `Commit & Continue` on a phase already read, or a
yes/no question, that trip adds nothing.

## Acceptance criteria

- A verdict pressed on the hub is claimed by the waiting agent exactly as one
  pressed on the spec page (proven by
  `node --test packages/common/test/hub-forward.test.js`).
- With the project's review server down, the hub shows the command to start
  it and sends nothing (proven by `hub-forward.test.js`).
- A typed answer sent from the desktop pane reaches the project's server
  with the same validation as one sent from the spec page, and an oversized
  one is refused there (proven by `hub-forward.test.js`).
- On a phone-width hub, a row whose answer needs typing links to the spec
  page (proven by `hub-page.test.js`).
- "Next for you" steps through Needs you in list order, skipping what was
  skipped this visit (proven by `hub-page.test.js`).
- The hub still refuses every write but the forward route (proven by
  `hub-server.test.js`).

## Decisions

1. **The hub forwards; it never writes a project's files.** It POSTs to the
   project's own review server, so there is one write path and one
   validation. Rejected: writing the pending store directly, a second writer
   of a file whose claim logic assumes one.
2. **Server down means no write.** The hub starts nothing (epic decision 1).
3. **The desktop detail pane can answer in full**: a verdict, a listed
   option, or typed text in its note field (`design/DHubStatus.html`). This
   relaxes the first version of this decision, which kept free text to the
   spec page; the design's pane shows the question and its context beside
   the field, so the reading is not skipped. On a phone the hub has no pane:
   buttons answer inline and anything typed opens the spec page.
4. **The stable token now admits a write, typed text included.** That text
   is bounded and validated by the project's server exactly as on its own
   page; the hub forwards it and never interprets it. It is accepted on the same terms
   as the review server's token, and `hub rotate` is the answer to a leaked
   link. The forward route is the hub's only write.
5. **A press is confirmed in place**: the row shows what was sent and to
   whom, and the hub never reports a verdict as taken until the project's
   server said so.
6. **"Next for you"** (`design/IdeaNext.html`): after an answer, the hub
   offers the next Needs you row, in list order, skipping anything skipped
   this visit. What was skipped is kept in the browser only.
7. **The hub page gains script here**, for the pane and Next for you, on the
   terms `feat-spec-page-questions` decision 26 sets: dependency-free, and
   every answer still a plain form post with script off.

## Solution overview

`hub/forward.js` resolves a row to its project's server address and token
and relays the POST. `hub/page.js` adds the buttons the design allows for.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route | add | POST `/<token>/_forward/<project>/<spec>` on the hub |
| Route/UI | update | hub rows carry verdict and option buttons |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Verdicts on the hub | ✅ | [01-inline-verdicts.md](01-inline-verdicts.md) |
| 2 | Answers on the hub | ✅ | [02-inline-answers.md](02-inline-answers.md) |

## Open questions

None.

## Changelog

- 2026-12-07 — Spec created.
- 2026-12-07 — Design handoff applied: decision 3 relaxed so the desktop
  pane can send typed text (Reuben chose the design over the first
  decision); Next for you added (decision 6). Screens in `design/`.
- 2026-12-09 — Phase 1 built. The hub's page forward from
  feat-hub-restyle already carried a page's own POST; the new
  `_forward/<project>/<spec>` route is for the row's buttons, which are
  plain forms, so the hub builds the JSON pass (verdict, phase, press id)
  itself. The engine decides what a row offers (`hubVerdicts`): Commit,
  plus Commit & Continue only while a phase is left, Commit alone on a
  `manual` or `fix` page, nothing on any other button set or where notes
  are open or unreadable. The receipt on the row is kept in the hub's
  memory for 15 minutes; the project's pending store stays the record.
- 2026-12-09 — Phase 2 code built. Answers share the `_forward` route
  (a form naming `id` is an answer); its body bound is 64 KB, so an answer
  the project would refuse as too long reaches it and is refused there.
  The board's open questions now carry their options, `free` and detail.
  Next for you is server-drawn (`?flow=1`), with a small script that keeps
  skips in `sessionStorage`; with script off it walks the list in order.
- 2026-12-09 — Phase 2's manual step rewritten as two concrete steps: the
  first wording named no question or verdict to use, and nothing existed
  to press. The run now posts a real question (q1, on the receipt wording)
  and arms a phase 2 verdict before the check.
- 2026-12-09 — Phase 2 closed as built. Tested from a phone: the answer
  went through from the hub item; the Commit was pressed on the embedded
  spec page, so the item's own button was not exercised there. Reuben
  found the experience unpleasant: the hub and spec page read as a SaaS
  product for finding information, when they should drive the spec on by
  showing the one thing to do next, in one place. That redesign has gone
  to Claude design and will be its own spec; these screens are expected
  to change.
- 2026-12-09 — Follow-up surfaced: a phase stopped at its manual steps,
  with its code committed, shows on the board as "Continue: phase N is
  ready to build"; not in scope here.
- 2026-12-09 — Completed; all phases done, tests green. The hub item's own Commit button was tested but not pressed on a phone; the screens go to the driver redesign.
