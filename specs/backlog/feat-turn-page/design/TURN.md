# Hub design: your turn (9 December)

This adds to the second handoff in `tmp/hub-design/` and changes one thing in it. It is what `feat-hub-restyle` is parked on, along with that handoff. Reuben has agreed it, apart from the points under "To settle".

- Canvas: https://claude.ai/artifact/F3vMndKgAindbwJfq5s8z8. The "Your turn" row is the top of the canvas.
- Design system: https://claude.ai/artifact/VYdTQQDCtTeSjaoT5w7YdH, the "Your turn" group.
- Here: `turn.css`, which loads after `../tokens.css` and `../hub.css`, and `pages/`, one static page per screen. `TP…` is phone, the other `T…` pages are desktop. Links to the other screens go to `../pages/`.

The pages are drawings with invented data and no script. Use their markup and classes, but don't ship the pages.

## Why

Opening a spec that needs you gave you six tabs (Steps, Questions, Review, Summary, Spec, History) and no order. You might wander into the review before doing the steps it depends on. You could also leave with one of three things still undone. In the terminal this never happens: the agent stops, says what it needs and in what order, and waits.

The spec page now does the same. **A spec that needs you opens on your turn:** one ordered list of what the agent needs from you, done one item at a time. **After every item the agent takes its turn,** because an answer or a result can change what comes next.

## What changes in the second handoff

- **Tabs and SectionMenu** no longer decide where a spec opens. A spec that needs you opens on its turn. Summary, Spec, History and Reviews move behind "About this spec" (`TAbout`), with a bar back to the turn. A spec that doesn't need you opens on Summary as before.
- **Steps, Questions and Review** stop being tabs while it is your turn. Each is an item in the turn, with the same parts as before: ScriptBox, QuestionCard, MessageStep, WaitStep, ProofStep, ReviewBar.
- **The Needs you card** shows the current item's action type and how many follow: "Question, then 2 more". The type is still one of the eight.

Everything else in the second handoff stands.

## The turn

When an agent stops, it posts its turn, which has two parts:

1. **A message** in its own words: what it did, why it stopped, and the items in order (`AgentMessage`).
2. **Ordered items.** Each is a question, a set of steps, a message to send, a wait, a proof or a review.

The page draws one turn as follows:

- **TurnBar:** one segment per item, with the current item in orange and done items in green.
- **The current item, open.** Nothing after it can be answered yet.
- **Done items** fold to one line each: what you gave, and when.
- **Later items** are one grey line each, with "after step 1".

The link from a notification, Now or the phone's next/previous arrows opens at the current item. "Go back" on About goes there too.

## After every item

Sending an answer or a result ends your part of that item. Then:

1. **The answer goes back to the agent** (`TWait`, `TPWait`).
   - The card moves from Needs you to Running, with a live dot and "Reading your answer". The Needs you count drops by one.
   - The TurnBar adds the agent as its own blue segment after the item you finished.
   - The Waiting box (`WaitingForAgent`) shows three stages:
     - **Sent**, with the time.
     - **Picked up**, when the agent took it.
     - **Replying**, with how long the agent has been at it.
   - Later items show "may change". The page says you can leave.
2. **The agent replies**, in one of two ways:
   - **Nothing changes.** A one-line verdict ("LSC 1 has your answer. Nothing changes for the next step.") and the next item opens (`TTurn2`).
   - **The plan changes** (`TChanged`, `TPChanged`). The reply goes at the top (`PlanChanged`). Items it adds are marked New in the TurnBar, and the later items are numbered again. The card goes back to Needs you with the new current type ("Steps: Ask the CTO, then 2 more").
3. **Nobody picks it up** (`TNotPicked`). After 2 minutes with no pick-up, the box turns amber: "Sent, but not picked up". It explains why that may be (the agent is busy, or stuck at a prompt in its tab), says the answer is saved, and gives what to type in that tab: `/spec-resume <spec>`. The card shows in Needs you as Look, "Answer not picked up". If no agent is open at all, the start command from the second handoff applies.
4. **The turn ends** (`TDone`, `TPDone`). "That's everything for now", with the done items listed, a line on what the agent is doing, and the next thing that needs you, with Open it.

While the agent is replying nothing in the turn can be answered, so two answers can never cross.

## Engine changes

1. **A turn the page can read.** At each stop the agent writes its turn through an engine verb, as a sidecar beside the rendered page and its `.pending.json` (see Settled, point 1), for example `<spec>.turn.json`:

   ```json
   {
     "turn": 7, "by": "LSC 1", "posted": "2026-12-09T10:40:00Z",
     "message": "Phase 5 is built, but I can't finish it without you. …",
     "items": [
       {"id": "rg", "type": "question", "title": "Which resource group…", "state": "done", "answer": "rg-tendering-prod", "at": "…"},
       {"id": "fd", "type": "message", "title": "Ask the CTO…", "state": "current", "new": true},
       {"id": "hc", "type": "steps", "title": "Run two checks on Demo", "state": "later"},
       {"id": "rv", "type": "review", "title": "Phase 5, 4 files", "state": "later"}
     ],
     "reply": {"text": "rg-tendering-prod has no Front Door profile yet…", "changed": true, "at": "…"}
   }
   ```

   It builds on the question and step formats in `feat-spec-page-questions` and doesn't replace them. Each item points at the question, step or phase it is about.
2. **The agent wakes after every item.** An answer is written and forwarded as `feat-hub-verdicts` already does for a verdict. The agent then writes the whole turn again, with the next item as current, even if nothing changed. That write is what the page waits for.
3. **Picked up.** The agent marks the answer as read the moment it takes it, before it starts thinking. This is what moves "Sent" to "Picked up". With the heartbeat from `feat-agent-names`, the page can also show "Replying for 40s".
4. **The group.** An answer that hasn't been picked up, or that the agent is replying to, puts the spec in Running ("Reading your answer"). After 2 minutes with no pick-up it moves to Needs you as Look ("Answer not picked up"). The card's text comes from the current item.

## Settled (9 December)

1. **Where the turn lives, and who writes it.** The shell question is settled: `feat-hub-restyle` decision 3 (2026-12-07) has the hub show a spec's pages from the project's review server inside its own shell, with every write on the project's side. The turn is **not** a file in the spec's folder. That folder is tracked, and a rewrite after every item would keep the worktree dirty while the review gate blocks commits. It is a sidecar next to the rendered page, beside the existing `.pending.json` (`reviewPendingPath`, `env/review.js`). The agent writes it through an engine verb (e.g. `spec-env turn post`), never by hand. Answers go into the pending store as now, carrying the item id.
2. **When to say "not picked up".** Neither a fixed timer nor the heartbeat alone. The heartbeat beats only on prompt, stop, notification and session start/end, so it is silent through a long command, and `waiting` covers both a proper wait and a stuck prompt.
   - **Picked up already exists:** a held answer is `waiting`; once the decision log names its code it is `claimed`. Show that.
   - **New:** `waitForPass` stamps a small liveness file on its existing heartbeat cadence, so the page knows whether a wait is running.
   - **Wait running, unclaimed:** pickup is under a second away (400ms polling), so keep showing "Sent".
   - **No wait running:** amber at once. The `feat-agent-names` heartbeat picks the words: `working` means busy, it will read the answer when it stops; `waiting` or stale means stuck, type `/spec-resume <spec>`.
   - **2 minutes stays only as the fallback** when the page cannot tell either way (`negative-checks.md`, rule 4).
3. **One review item when a turn covers several phases**, as drawn. That only happens at the end of an `--auto` run that stops on `pause`, which already ends in one choice for the whole run: Complete, Push branch, Open PR, Request changes. Per-phase items would clash with the agent taking its turn after every item, because changes asked on phase 2 change the phases after it. Each phase's saved page opens from inside the one item.
