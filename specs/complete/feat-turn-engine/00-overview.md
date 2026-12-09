---
github_identifier: "#492"
github_url: "https://github.com/SkitterByte/skitterspec/issues/492"
---

# The agent's turn: one ordered list the page can read

> **Type:** Feature
> **Name:** feat-turn-engine (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/492
> **Area:** packages/common/src/env/{turn,review,ask,steps}.js (new `turn.js`), packages/common/src/env/serve.js, packages/common/src/hub/{data,agents}.js, packages/common/src/cli.js, packages/common/assets/skills/{spec-next,spec-diff}, packages/common/assets/rules
> **Epic:** epic-hub
> **Waits on:** none
> **Docs:** reference, review, hub

## Summary

When an agent stops and needs you, it posts its turn: a message and an
ordered list of what it needs, which the spec page and hub can read. Only the
current item can be answered, the agent takes its turn again after every
item, and the page can tell whether your answer was picked up or is sitting
unread.

## Problem

A spec that needs you offers six tabs and no order, so a reader can review
before doing the steps the review depends on, or leave with something undone.
In the terminal the agent says what it needs and in what order. The design of
2026-12-09 (epic-hub decision 8) has the page do the same, but nothing in the
engine says what the agent needs in what order, nor whether an answer sent from
a phone has reached a live agent. This spec is the data side; `feat-turn-page`
draws it.

## Acceptance criteria

- `spec-env turn post <spec> --file t.json` writes the turn sidecar beside the
  rendered page, with each item's state derived from the answer files, and
  `spec-env turn show <spec> --json` reads it back (proven by
  `node --test packages/common/test/turn.test.js`).
- An item the previous turn did not have is marked new, and an unchanged
  re-post marks nothing new (proven by `turn.test.js`).
- While a turn is posted, the review server refuses a page or forwarded answer
  to any item but the current one, and accepts one typed in the tab (proven by
  `node --test packages/common/test/turn-serve.test.js`).
- An answer moves sent → picked up → replying, and shows not picked up at once
  when no wait is running; a running wait with an unclaimed answer stays sent
  (proven by `node --test packages/common/test/turn-status.test.js`, the
  stays-silent case included).
- With no wait stamp it cannot read, the status falls back to 2 minutes and
  never accuses sooner (proven by `turn-status.test.js`).
- The hub groups a spec with an answer in flight under Running, "Reading your
  answer", and one not picked up under Needs you as Look (proven by
  `node --test packages/common/test/hub-agents.test.js`).
- `/spec-next`, the question wait, the steps wait and an autonomous run's
  pause post a turn at every stop and re-post it after every item (proven by
  `node --test packages/common/test/assets-turn.test.js` after `pnpm build`).

## Decisions

1. **The turn is a sidecar, `<spec>.turn.json`, beside the rendered page and
   `.pending.json`.** Never in the tracked spec folder: it is rewritten after
   every item, which would keep the worktree dirty while the review gate
   blocks commits. Served by the project's review server; the hub shows it
   through its shell (`feat-hub-restyle` decision 3).
2. **An item points at its answer; answers keep their routes.** Each item
   carries a `ref`: a question id (`.questions.json`), a phase and step
   (`.steps.json`, covering steps, message, wait and proof), or a review
   (`.pending.json`). Rejected: an item id on every answer, the same link
   held twice.
3. **The agent posts the message and the order; the engine derives the rest.**
   `turn post` takes `{message, items: [{type, title, ref}]}` and fills each
   item's state (done, current, later) from the answer files, `new` by
   comparing with the previous turn, and the turn number. Rejected: the agent
   hand-writing the full schema of `TURN.md` after every item.
4. **Only the current item can be answered from a page.** While a turn is
   posted the server refuses a page or hub answer to any other item, so two
   answers never cross. An answer typed in the tab (`spec-env ask answer`
   and its kin) always goes through: the agent is the one asking.
5. **The agent takes its turn after every item.** Each answer wakes it, as a
   verdict does today, and it posts the whole turn again with the next item
   current, even when nothing changed, with a reply saying whether the plan
   changed. That re-post is what the page waits for.
6. **Picked up is the existing claim.** A held answer is sent; once claimed
   (decision log, steps claim, question claim) it is picked up; after that,
   until the next post, the agent is replying.
7. **A running wait leaves a stamp with its pid**, `<spec>.wait.json`
   (`pid`, `kind`, `since`), written when it starts and removed when it ends.
   Stamp present and pid alive means a wait is running, and the hub can check
   the pid because it runs on the same machine. Rejected: a faster heartbeat,
   which still needs a guess at how old is too old.
8. **Not picked up comes from the wait, not a timer.** An unclaimed answer
   with a wait running stays sent; with no wait running it is not picked up
   at once, and the `feat-agent-names` heartbeat picks the words: `working`
   means busy and will read it when it stops, `waiting` or stale means stuck,
   type `/spec-resume <spec>`. A stamp the engine cannot read is cannot-tell,
   and only then does 2 minutes apply (`.claude/rules/negative-checks.md`).
9. **A turn covering several phases has one review item.** It only happens at
   an autonomous run's pause, which already ends in one choice for the run.
   The item refers to every phase's kept page.
10. **The card text is the page's business.** This spec supplies the current
    item's type and the count after it; `feat-turn-page` words the card.

## Solution overview

A new `env/turn.js` holds validation, state derivation from the three answer
files, and the status read (sent, picked up, replying, not picked up). `cli.js`
gains `spec-env turn post|show`, and each of the three waits writes and removes
the stamp around `waitForPass`. `serve.js` serves the turn and refuses
out-of-order answers. `hub/data.js` joins the status to a row's group. The
skills that stop post a turn at every stop and after every item. Shape, from
the design brief:

```json
{ "turn": 7, "by": "LSC 1", "posted": "…", "message": "…",
  "items": [{ "id": "rg", "type": "question", "title": "…", "ref": { "question": "q3" },
              "state": "done", "new": false }],
  "reply": { "text": "…", "changed": true, "at": "…" } }
```

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `spec-env turn post <spec> --file`, `spec-env turn show <spec> [--json]` |
| State file | add | `<spec>.turn.json`, `<spec>.wait.json` beside the rendered page |
| Route/UI | add | GET the turn on the review server |
| Business rule | add | answers to a non-current item refused from page and hub |
| Route/UI | update | hub rows: Running "Reading your answer", Needs you Look "Answer not picked up" |
| Skill/rule | update | `spec-next`, `spec-diff/ask-wait.md`, `review-wait.md`, steps wait, `autonomous.md` post turns |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The turn file, its verbs and its order rule | ✅ | [01-turn-file.md](01-turn-file.md) |
| 2 | Picked up, the wait stamp and the hub groups | ✅ | [02-picked-up.md](02-picked-up.md) |
| 3 | The skills post their turn | ✅ | [03-skills.md](03-skills.md) |

## Open questions

- None.

## Changelog

- 2026-12-09 — Spec created from the "your turn" design brief
  (`tmp/hub-design/turn/TURN.md`), with its three open points settled.
  Answers keep their own routes (decision 2), which replaces the brief's
  item id on every answer.
- 2026-12-09 — Phase 1: an item's id defaults to its ref (`q3`,
  `p2s1-2`, `review-5`), and a steps item may name several steps. The order
  rule reads the turn as posted, so once the current item is answered nothing
  opens until the agent posts again; an unreadable turn refuses nothing. The
  turn is served at `<spec>/turn`.
- 2026-12-09 — Phase 2: one stamp per kind of wait,
  `<spec>.wait-<kind>.json`, not one `<spec>.wait.json`, because a run
  stopped at its steps waits on the steps and the review at once. Picked up
  is a wait waking on the answer, before the claim, which follows seconds
  later; the claim is replying (amends decision 6). An answer under 5
  seconds old is never accused. The board's verbs are `reading` (Running)
  and `unread` (Needs you, Look). The hub's board is cached, so a card can
  lag a state by its cache time; `feat-turn-page`'s polling reads the turn
  directly.
- 2026-12-09 — Phase 3: the rule lives in one shared file,
  `spec-diff/turn.md`, which `ask-wait.md`, `review-wait.md`, `spec-next`
  and `autonomous.md` point at, rather than being restated in each. A
  manual-steps stop's turn holds the steps alone; the phase's review joins
  only once the phase has ended.
- 2026-12-09 — Completed; all phases done, tests green.
