# Hub: the spec page as a thread

Handoff for building the redesigned spec page in the Skitterspec hub.

The design is in `screens/` next to this file: one HTML file per screen, referenced below by number. Read them for exact layout, spacing, colours and copy. (The same screens are on a private design canvas at https://claude.ai/artifact/5nkXgxJyc9bixvVAEYL1kM, which needs the owner's sign-in; the files here are enough.)

| # | Screen | File |
|---|---|---|
| 1 | A question waits: one reply box | `screens/1-question-waits.html` |
| 2 | Sent: the agent is replying | `screens/2-sent-replying.html` |
| 3 | Verdict with the changes open beside it | `screens/3-verdict-with-changes.html` |
| 4 | Phone: the same thread | `screens/4-phone-thread.html` |
| 5 | A step, which can fail | `screens/5-step-can-fail.html` |
| 6 | A step on the phone | `screens/6-step-on-phone.html` |
| 7 | Answer sent: the receipt in all states | `screens/7-answer-sent-receipt.html` |

### Reading the screen files

They are design markup, not code to copy or run. Each is an HTML page wrapped for a design tool:

- The design is the markup inside `<x-dc>…</x-dc>`. Styles are inline; the colours are the hub's dark-theme tokens (e.g. `#121316` ground, `#7fb0ff` accent, `#ff9a52` needs, `#6fd08c` done). Map each back to its token; don't hard-code hexes.
- `{{ name }}` is a value filled in by the small script at the end of the file (`renderVals()`); read it to see what varies. `<sc-for>` repeats, `<sc-if>` shows one state.
- Screen 7 draws all receipt states; its script maps a `delivery` value (`waiting`, `replying`, `late`) to what shows.
- `support.js`, `data-props`, `hint-*` and `href="….dc.html"` links belong to the design tool. Ignore them.

Styling follows the existing hub design system (tokens, type, spacing, colour meanings). Nothing new is added to it except the components below.

## Why

The CLI feels good because it is a stream with one input: the agent's turn scrolls past, and you type whatever is needed. The current hub turns every turn into tabs, step boxes, progress strips, a three-panel waiting box and several buttons (Done, Send, Refresh, Go on) that seem to contradict each other. A step that fails has nowhere to be answered, so you go back to the terminal.

The fix: **the spec page is a thread with one reply box.** Every answer, verdict, note and question goes through that box. Every message you send shows a live receipt.

## Rules

1. **One way to answer.** The reply box is the only place to answer anything. No Done buttons, radio lists, separate verdict bars or second forms anywhere in the thread.
2. **Options are chips in the reply box.** A question's options, a step's outcomes and a review's verdicts all render as chips inside the reply box. Pick a chip, type a note, or both; one Send button sends them as one message. The button names what it sends: `Send "Spec it now"`.
3. **Every step can fail.** A step's chips are always Done, It didn't work and Skip for now, or named outcomes such as They match / Something's off / Skip. "It didn't work" opens a paste area for terminal output (phone: a Screenshot button).
4. **Every sent message gets a receipt.** Sent, then Picked up, then replying with a spinner and elapsed time. No Refresh button: the page updates itself.
5. **Stalls are said, never silent.** No pick-up after 2 minutes: an amber box says so, says the answer is kept, and gives the command to type in the agent's tab, with Copy.
6. **Only now and next.** Show the current item and one "Next" line. No plan of later steps, no step counts, no "may change" per row: later steps depend on answers.
7. **The reply box never closes.** While the agent works it says "Message SKS 1 — or ask it something"; what you type is queued for after the current reply ("Queued, not interrupting").
8. **Changes are always one press away.** A changes button sits in the reply box on every turn. It opens the diff beside the thread. Review is not a step you wait for.
9. **Finished things fold.** Earlier turns, answered questions and done steps become one line each, with Show.
10. **One agent name per spec.** The thread always shows the same agent name (e.g. SKS 1), even if another terminal tab does the work. Never "The agent", never a switch from SKS 1 to SKS 4 mid-flow.

## Layout

Desktop: sidebar 200, list 392, thread (text max 720). With changes open (screen 3) the list hides and the thread and changes panel share the width (about 1 : 1.5). Below 760 one column; on a phone the spec opens full-screen with a back button (screens 4 and 6).

Spec header: project chip, spec name, one meta line (`Phase 3 of 3 built · SKS 1 · waiting on you 1m`), "About this spec" (opens Summary, Spec, History, Reviews) and a ⋯ menu (start an agent, pair a device). The pairing text and "Start an agent on it" leave the page body.

## Components

### Thread

Top to bottom, oldest first:

- **Folded history**: `✓ Phases 1 and 2 committed · 4 earlier turns  Show`.
- **Agent message**: agent tag (mono chip) and time, then the message as prose.
- **Report**: when the agent reports (built, tests, changes, follow-up), a plain `<table>` of label and value rows, as in the CLI's tables. Changes row links to the changes panel.
- **Question**: 16/600 heading plus context paragraph. Asked once, in the thread only. Not repeated in the page header.
- **Step card** (screen 5): caption `Step · at the desk` plus a where-to-run chip; title 16/600; where-to-run text; script block with Copy. **Scripts wrap** (`pre-wrap`), never a sideways scrollbar.
- **Next line**: `Next  Point the laptop's hub at the relay — may change with your answer`.
- **Your message**: right-aligned bubble (accent-tint). Shows the chosen chip in bold, your note, and any pasted output as an attachment chip (`Terminal output · 14 lines`).
- **Receipt** under your message, see below.
- **Dashed "what happens next" box** while waiting (honest state).

### Reply box

```
┌ Reply to SKS 1                                   (label, caption)
│ [Spec it now] [Not now]                          (chips, 0..n, single-select, toggle off)
│ [pasted output block]                            (only after paste or "It didn't work")
│ Add a note, or type any reply…                   (textarea; placeholder follows the chip)
├──────────────────────────────────────────────
│ [± 10 files +308 −21] [Paste output]     ⌘⏎ sends  [Send "Spec it now"]
└
```

- Chips: 32px desktop, 44px phone; chosen = accent-tint ground, accent border and text, `aria-pressed`.
- Placeholder follows the chip: "What happened? Paste the output…" for It didn't work, "Why skip? SKS 1 may reorder the steps" for Skip, "What should change?" for Request changes.
- Send is the only accent-filled button on the page. With no chip and no text it is disabled.
- While the agent is working: no chips, label "Message SKS 1 — or ask it something", button "Queue" (secondary).
- Phone: 16px textarea (no iOS zoom), 44px targets, 12px radius.

### Receipt (screens 2 and 7)

One line, right-aligned under your message, `role="status" aria-live="polite"`:

| State | Shows |
|---|---|
| Sent, not picked up | `✓ Sent 16:11 · ◌ Waiting for SKS 1 to pick it up · 40s` |
| Picked up, replying | `✓ Sent 16:11 · ✓ Picked up 16:12 · ◌ SKS 1 replying · 19s` |
| Not picked up after 2m | Receipt stays; amber box below: "Not picked up after 2m. SKS 1 may have stopped. Your answer is kept. To hand it over, type this in terminal tab SKS 1:" `/spec-reviewed` [Copy] |
| Replied | Receipt folds into the message; the agent's reply appears below it |

The spec's card in the list mirrors it on its second line (`◌ SKS 1 replying · 19s`, or amber `Not picked up · 2m`), and the card moves to Running while the agent has it.

### Changes button and panel (screen 3)

- Button in the reply box: `± 10 files +308 −21`. Shows `Changes` when there is no count yet. Pressed state while the panel is open.
- Panel: header (Changes, branch, uncommitted/committed, counts), Phase N / Whole spec toggle, close. Checks fold to one line (`✓ Checks passed · pnpm build && pnpm test · 6103 passed, 2 skipped`). File list on the left grouped by folder; spec bookkeeping files folded into one line. Diff on the right; `j`/`k` next file.
- The verdict stays in the thread's reply box as chips (Commit / Commit & continue / Request changes), so you read and decide on one screen.

## Remove

- Step tabs, the Steps/Questions/Review tab row, and the "Your turn 1 of 2" counter.
- The 9-part progress strip ("1 Steps · Sent … The agent · Reading yo…").
- Numbered plans of later steps and every "may change" label.
- The Sent / Picked up / Replying three-panel box and its Refresh button.
- Done buttons, radio option lists, the separate verdict bar and the separate "Send" under them.
- "Next for you, 1 of 4: … Go on / Stop" banner (the list already shows what's next).
- Duplicated question text in the page header.
- Pairing instructions and "Start an agent on it" in the page body (move to ⋯).

## What the agent protocol must provide

- **Options per question/verdict** as a list of short labels (become chips). Free text always allowed.
- **Per step**: a short title (≤ 50 chars) as well as the full text, where to run it (desk / phone), the script, and named outcomes if not Done / It didn't work / Skip.
- **Delivery events per sent message**: sent, picked up (with time), replying (start time), replied. The hub computes "not picked up after 2m".
- **Next**: one line saying what is expected next, or that it depends on the answer.
- **Stable agent name** for the spec's thread.
- **Pasted output and screenshots** accepted as attachments on an answer, delivered to the agent with the message.

## Checks

- [ ] Every screen with a question, step or verdict has exactly one Send (or Queue) button.
- [ ] A step can be answered "It didn't work" with pasted output, from the hub, and the agent receives both.
- [ ] After Send, the receipt shows Sent within 1s and updates to Picked up and replying without a reload.
- [ ] With the agent stopped, the amber stall box appears at 2m with the right command for that agent's tab.
- [ ] You can type and queue a message while the agent is replying.
- [ ] The changes button is present on every turn and opens the panel without leaving the thread.
- [ ] Scripts wrap; no horizontal scrollbar in a step card.
- [ ] One agent name throughout a spec's thread.
- [ ] Phone: all targets ≥ 44px, textarea 16px, thread and reply box usable at 390px.
- [ ] All agent, spec and pasted text is escaped.
