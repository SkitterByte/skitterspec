# Your turn: what you need from the reader, in order

Read this before any stop that waits on the reader: a question, manual steps,
a proof, a phase's review, an autonomous run's pause. It sits on top of
`ask-wait.md` and `review-wait.md`, which still own each wait, its banner and
its claim. This file owns the order.

In the terminal you already stop, say what you need and in what order, and
wait. The turn is the same thing written down, so the spec page and the hub
can show it: one ordered list, taken one item at a time.

## Post the turn before the banner

Write it as JSON to a file in the scratchpad and run:

```
skitterspec spec-env turn post <spec> --file <turn.json> --json
```

```json
{ "message": "Phase 5 is built, but I can't finish it without you. I need the resource group first, then two checks on Demo, then the review.",
  "by": "LSC 1",
  "next": "Phase 6, the relay, once the review is in",
  "items": [
    { "type": "question", "title": "Which resource group?", "ref": { "question": "q3" } },
    { "type": "steps", "title": "Run two checks on Demo", "ref": { "phase": 5, "step": [1, 2] } },
    { "type": "review", "title": "Phase 5, 4 files", "ref": { "phases": [5] } }
  ] }
```

- **`message`** is yours, in your own words: what you did, why you stopped,
  and what you need, in order.
- **`items`** are in the order they can be done. Put first what the others
  depend on. Each points at the thing it is about:

  | `type` | `ref` |
  |--------|-------|
  | `question` | `{ "question": "q3" }`: post it with `spec-env ask` first |
  | `steps`, `message`, `wait` | `{ "phase": 5, "step": 2 }`, or `"step": [1, 2]` |
  | `proof` | `{ "phase": 5 }` |
  | `review` | `{ "phases": [5] }` |

- **`by`** is the session's name where it has one (`LSC 1`); leave it out
  otherwise.
- **`next`** is one line (at most 200 characters) saying what comes after the
  reader's answer, or that it depends on it ("Phase 6, if you pick rg-a").
  The page shows it as the thread's one **Next** line, in place of a plan of
  later items. Leave it out when you cannot say.
- **Never write a state.** The engine derives done, current and later from the
  answer files, marks what is new against the last turn, and counts the turns.
- **A refused post names what was wrong.** Fix it and post again. Never skip
  the stop because the post was refused.

**The phase's review joins the turn only once the phase has ended.** A
manual-steps stop's page offers `Commit` for the code built so far. Where its
steps can be done as things stand, that Commit is not an item, and the turn
holds the steps alone. When the steps need the commit first, the turn holds no
step item: it holds one review item for the code built so far, so the thread
asks for the Commit and shows no step the reader cannot do yet. The steps join
the turn after it (bug-steps-before-their-commit).

**An autonomous run's pause is one review item** covering every phase the run
built: `{ "phases": [2, 3, 4] }`. It already ends in one choice for the whole
run, and per-phase items would ask for verdicts that the first one changes.

## Wait on the current item only

While a turn is posted, the server refuses a page answer to any later item. So
wait on the current one, with its own wait and banner:

| Current item | Wait |
|--------------|------|
| `question` | `spec-env ask wait` (`ask-wait.md`) |
| `steps`, `message`, `wait`, `proof` | `spec-env steps wait` (`ask-wait.md`, *Steps sent from the page*) |
| `review` | `spec-env review wait` (`review-wait.md`) |

**In an agent session, the wait is always `agent wait`.**
Whatever the item, `skitterspec agent wait` watches all three stores and the session's hub inbox at once
(`review-wait.md`, *In an agent session*). Use it in place of the wait the
table names, with the same `--since`. The banner is still the one the table's
file gives.

## After every item, take your turn

An answer can change what comes next, so every claimed answer ends with your
turn, never with the next item opening by itself:

1. **Act on the answer** as its wait's file says: claim it, judge a step's
   result, record a verdict.
2. **Post the turn again**, the whole list in its order now, with one line
   saying what the answer did:

   ```
   skitterspec spec-env turn post <spec> --file <turn.json> --reply "<one line>" --json
   ```

   Add **`--changed`** when you added, dropped or reordered an item, and say
   why in the reply. Post it **even when nothing changed**
   (`--reply "rg-tendering-prod it is. Nothing changes for the next step."`):
   that post is what the page is waiting for, and until it lands nothing else
   can be answered.
3. **Wait on the new current item**, on a **new** `--since`.
4. **When nothing is current, the turn is over.** The re-post is the last; then
   carry on with the work, or end the run as its skill says.

An answer typed in the tab is recorded as its wait's file says, then taken the
same way: act, post, wait.

## What has no turn

- **A `file://` page.** No server reads it, so post nothing and ask in the tab.
- **Permission prompts and free-form conversation.** They stay in the tab, as
  `ask-wait.md` says.
