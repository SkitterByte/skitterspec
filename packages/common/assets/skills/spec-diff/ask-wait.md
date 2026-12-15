# Asking through the page, and the wait

Read this before putting a decision point to the reader, from any skill. It is
the question's twin of `review-wait.md`: post, show the banner, wait, claim.
The report block itself is in `.claude/rules/spec-reports.md`.

**Post your turn first, and take it after every answer** (`turn.md`): the
ordered list of what you need, so the page shows one item at a time. This
file's wait is the one for the turn's current item.

## Which questions go through the page

**Only a skill's decision points**, the ones that name this file:

- an offered unblock (`.claude/rules/offered-unblocks.md`);
- a follow-up offer (`.claude/rules/spec-reports.md`, *Follow-ups*);
- an autonomous run's stop (`.claude/skills/spec-next/autonomous.md`);
- the grill's batched questions (`.claude/skills/spec/SKILL.md`).

Permission prompts and free-form conversation stay in the tab. Nothing can
enforce "every question", so nothing tries.

**Post, then end the turn waiting.** Do not raise the terminal picker as well:
an open picker blocks the turn, so an answer from the page could not reach you
until someone dismissed it. The banner prints the question and its options, so
the tab can still answer.

## Post

Write the question as JSON to a file in the scratchpad and run:

```
skitterspec spec-env ask <spec> --file <q.json> --json
```

```json
{ "text": "Which group should the script target?",
  "detail": "Blocks the Prod steps in phase 6. Nothing else is stopped.",
  "options": [
    { "value": "rg-tendering-prod", "label": "rg-tendering-prod", "hint": "Recommended. Only tendering lives there" },
    { "value": "rg-shared-prod", "label": "rg-shared-prod" }
  ],
  "free": false }
```

- `options` are what the reader picks from, up to 8. A string is both value and
  label. Put a recommendation first, with `Recommended` in its `hint`.
- `free: true` lets the reader answer in their own words. Any option may carry
  a note either way.
- **The JSON's `since` is the wait window.** Keep it: it is the whole scope of
  what you may claim.

A batch is one post per question, all before the wait, with the `since` of the
**first** post as the window.

## The banner

It follows the block, as the review banner does, and replaces it when a run
waits on both (answer the question first):

---

## ⏸ Question waiting: <the question, shortened to one line>

<the question in full, then its detail>

1. <label> (<hint>)
2. <label>

- **local**: <the spec page's `local` URL>
- **network**: <the `network` URL>
- **remote**: <the `remote` URL> (tailnet)

I'm holding here until you answer, on the page or here.

Answer on the page, or reply here with the number or your own words

---

The stack is the spec page's, copied from the engine as `review-wait.md` says
(`spec-env review <spec> --json` prints it as `tiers`), never composed. The
page opens on its Questions tab while a question is open. A batch lists each
question, numbered `q1`, `q2`, with its options.

## The wait

**The wait is the engine's command. Do not write one.**

1. Run `skitterspec spec-env ask wait <spec> --since <since>` under the
   harness's persistent watch primitive (Claude Code: `Monitor` with
   `persistent: true`), otherwise in the background. **Pass no timeout.** End
   the turn.
2. On waking, claim:
   `skitterspec spec-env ask <spec> --claim-since <since> --json`. It claims
   the one answer that arrived in the window and acts on nothing when none did.
   For a batch, add `--all`: it claims every answer in the window, one per
   question, and lists the questions still `open`.
3. Act on `claimed`: `option` is the value picked, `label` its words, and
   `answer` the reader's note or own words. A batch with questions still open
   waits again on the **same** `--since`.
4. Where a turn is posted, take your turn (`turn.md`, *After every item*):
   post it again with `--reply`, then wait on its new current item.

## Steps sent from the page

A run stopped at its manual steps waits on them as it waits on a review
(`/spec-next`, *Manual steps*). The reader works them on the Steps tab, and
each result, Done, problem or sent message wakes the run. A stop whose steps
needed a commit first starts this wait after the Commit press instead
(`SKILL.md` §2a, *`commit` on a manual stop's page*).

1. Note the moment, and run
   `skitterspec spec-env steps wait <spec> --since <since>` as above: watched,
   no timeout, the turn ended. The review wait for the stop's page runs beside
   it, on its own `--since`.
2. On waking, read every press in the window:
   `skitterspec spec-env steps <spec> --claim-since <since>`. Several presses
   choose nothing between them, so all are read; the page shows each as read.
3. **Judge each result, problem and sent message** against the
   `a good result` line it prints, and record it in one line the reader can
   act on:
   `skitterspec spec-env steps <spec> --judge <id> --verdict pass|fail|problem --why "<line>"`.
   **A problem may end with `Screenshot: <absolute path>`**: the reader
   sent one from the page. Read that file before judging, and say in the
   `--why` line what it shows.
   `fail` is the change not doing what the spec promised: say what you will
   do about it. `problem` is the step itself being wrong, for this reader or
   at all (a pasted error is a problem, not a fail): write the fix into the
   phase file, a replacement script under the old one with the old one marked
   `replaced`, and say so. A step found mid-run goes into the phase file too,
   never only into the chat. A Done press needs no verdict.
4. Apply and commit: `spec-env steps <spec> --apply`, then commit what it
   names as `docs(spec): steps from the page — <spec>`. Then take your turn
   (`turn.md`, *After every item*): post it again with `--reply`. With steps
   still open, wait again on a **new** `--since`; with none, carry on with the
   phase.

Its banner is the question banner's shape, headed
`## ⏸ Steps waiting: <N> open` and pointing at the Steps tab
(`?tab=steps`), with the steps numbered as `spec-env manual` lists them.

## A reply typed in the tab

The reader may answer here instead. Record it before acting on it, so the page
closes the question and History shows where it was answered:

```
skitterspec spec-env ask answer <spec> <id> --option <value>
skitterspec spec-env ask answer <spec> <id> --text "<their words>"
```

Then stop the wait (`TaskStop`). **The first answer wins.** If the page
answered first, the engine refuses the tab's reply and says so: tell the reader
which answer stood, and act on that one. Never merge two answers.

## A `file://` page starts no wait

With no server there is no page to answer on. Ask in the tab as the skill did
before this file existed, then record the reply with `ask answer` so the
question has a history. Promise no wait you cannot deliver.

## A watch that dies

The same contract as `review-wait.md`, *A watch that dies*: re-arm on the
**same** `--since`, say only `Still waiting for an answer.`, and stop re-arming
once the window is 12 hours old. From then on the holding line becomes:
*answer on the page, then tell me here — I cannot see it until you do.*
