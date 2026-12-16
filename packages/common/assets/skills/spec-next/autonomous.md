# Autonomous runs — the loop `/spec-next` runs when nobody is stopping it

A spec whose run resolves to **auto** is built from its next phase to its last
without stopping for a verdict at each one. Every phase still gets its page,
kept as a snapshot the reader can open while the run carries on, and the run
ends where the operator chose: paused on one final page, pushed, or opened as
a PR. This file is the whole contract; `SKILL.md` says only when to follow it.

## Resolve once, at the start

```
skitterspec spec-env run resolve <spec> [--auto|--supervised] [--then pause|push|pr] --phase <first unfinished> --json
```

Pass through exactly the flags the operator typed, and nothing else. The
engine applies the precedence: flag > the spec's run record > the spec's
`> **Run:**` header > the operator's own default (`/spec-auto … --always`) >
`auto` in `env.config.json` > supervised.
**`mode: "supervised"` means this file does not apply.** Build the phase as `SKILL.md`
describes and stop on its page. A refusal (`ok: false`) is a typo in the flags.
Relay it with `⏸` and stop.

`mode: "auto"` opened (or resumed) the run record. Keep `then` and
`maxFixAttempts` from the answer. Naming `push` or `pr`, by flag or by config,
**is** the operator's consent to push for this run. Nothing else in the run
pushes.

## Each phase

Run `SKILL.md` §2–§4b exactly as written: pre-flight, epic check, blocker
check, mark started, tracker refresh, build, tests, record progress. Then the
places it differs:

0. **Re-read the mode, twice per phase.** The operator can switch a run off
   while it builds (`/spec-auto off` from another terminal, or the run index
   page's toggle), so the mode resolved at the start is not the mode now. Ask
   the record **before each phase is built** and again
   **just before the §5 auto-commit**:

   ```
   skitterspec spec-env run status <spec> --json
   ```

   When its `record.mode` is `supervised` at either point, the loop is over:
   finish this phase as `SKILL.md` §5 and §6 describe, with a normal page,
   the gate armed and a wait, and no snapshot and no auto-commit. Before
   building, that means building it supervised. Do not call `run stop`. The
   switch is already on the record, and the run stays active so a later
   `/spec-auto on` resumes it. A record that cannot be read is cannot-tell, so
   keep the mode you had.

1. **Re-read before building.** Start each phase from the spec files and
   `git log`, never from what you remember of the last one. A compaction may
   have happened in between, and the files are the record that survives it.
2. **§5 snapshots and commits instead of waiting.** Write this phase's report
   rows (the block you would end with, as JSON, see `--report` in `SKILL.md`
   §5) and render:

   ```
   skitterspec spec-env review <spec> --run-reviewers --report <file> --phase <n> --snapshot
   ```

   **Do not arm the gate and do not wait.** Instead, **read the auto review gate**
   (feat-auto-review-gate). The render's `--json` carries the reviewers'
   reading as `gate`, and the engine's answer is:

   ```
   skitterspec spec-env review gate <spec> --json
   ```

   Read its `auto.state`, and count this render as round 1:

   - **`off`.** No reviewer is configured, the gate is off, or the run is not
     auto. Commit as below. The run page says the phase was unreviewed.
   - **`clear`.** The reviewers read this diff and nothing blocks. Commit.
     Warnings and notes stay on the snapshot as checks, advisory as ever.
   - **`blocking`.** A reviewer read this diff and raised an `error`. Its
     findings are in `auto.blocking`, each with a file, line and note. While
     the rounds are under `maxFixAttempts`, treat them as a red test: fix
     what each one says, run the tests again to green, render again with the
     same command, read the gate again, and add one to the rounds. A finding
     you judge wrong is still fixed or stopped on, never skipped: the reviewer
     is the only reader this phase has.
   - **`stale`.** The diff changed after the reviewers read it. Render again;
     it is not a round.
   - **`not-run`.** A reviewer failed, timed out or is missing. That is
     never a pass. **Stop** (below), with reason `reviewer did not run`.

   Still `blocking` after `maxFixAttempts` rounds: **stop**, with reason
   `review`. **The engine enforces both stops.** `review-gate.cjs` refuses
   `git commit` in the worktree on `blocking`, `not-run` and `stale`, so a
   commit attempted past one comes back refused, not committed.

   Once the gate is `clear` or `off`, commit through `review.commitWith`
   (`/commit` by default), exactly as a `commit` verdict would, then record
   it with the rounds the review took:

   ```
   skitterspec spec-env run phase <spec> <n> --commit <sha> --rounds <rounds>
   ```

   That puts `auto-commit` in the review history, so the record says the run
   committed this phase and no verdict did. It also records the phase's
   `review: { outcome, rounds }`, which the run page and the final page show.

**A phase with steps only a person can do does not stop the run.** Build its tasks to
green, run its self-checks, snapshot and commit as above, and record it with
the steps left open:

```
skitterspec spec-env run phase <spec> <n> --commit <sha> --steps-open
```

Mark the phase `✅`, with the status line `**Status:** Done · steps open`: its
code is built and its steps are owed. That status is what the engine reads, so
write it exactly. The boxes under `## Manual steps` stay open, and the board
shows the spec as `steps open`, never as finished. When the last one is
ticked, the status becomes `Done`.
List none of them now. `SKILL.md` §3 *Manual steps* does not apply inside an
auto run, with one exception: a step that says `- Blocks: phase N` stops the
run before phase N is built (the stop table below). Ask
`run status --json` before each phase and read `blocking`.

**First ask whether the step is a person's at all.** A step whose script the
run could execute itself is a self-check that was written in the wrong
section: move it to `## Self-checks`, give it an `Expect:`, run it, and record
the move in the Changelog. `skitterspec spec-env manual <spec> --lint` lists
the steps with no `Why a person:` line, which is where to look.

Then go straight on to the next phase. Say nothing between phases beyond a
failure as it happens. The report is the block at the end.

## Stop conditions — the run hands back to a person

Stop **before building** a phase when any of these holds, and **after building**
when the tests stay red or the review will not clear:

| Condition | Where it is seen |
|-----------|------------------|
| Tests red after `maxFixAttempts` fix attempts | §3, after each try |
| A self-check still `FAIL` after `maxFixAttempts` fix attempts | §3 *Self-checks*: `spec-env selfcheck` exits 1 |
| A `Blocked on:` line, or an unmet epic `Waits on:` | §3's `resume` and `epic check` |
| An open manual step says `Blocks: phase N`, and N is the phase about to be built | `run status --json`, its `blocking` list |
| The phase has a `## Proof` whose `Passed` box is not ticked | §3 *Proof* |
| A blocking finding after the fix limit: `auto.state` still `blocking` after `maxFixAttempts` rounds | step 2: `review gate --json` |
| The reviewer did not run: `auto.state` is `not-run` | step 2: `review gate --json` |
| A decision the spec left open, with more than one defensible answer | while building |

On a stop:

1. `skitterspec spec-env run stop <spec> --reason "<one clause>"`. For the
   two review stops, add `--kind review`.
2. End exactly as a supervised phase would: the `⏸`/`❌`/`⚠️` block `SKILL.md`
   names for that case, then (where a page was rendered) arm the gate and wait.
   For a blocker or epic wait, nothing was built, so there is no page.
   **A decision the spec left open is asked, not only reported.** Post it to
   the spec's page as `.claude/skills/spec-diff/ask-wait.md` says, with the
   defensible answers as options and the one you would pick first, marked
   `Recommended`, then end under the question banner. A claimed answer is
   recorded in the spec's Changelog and the loop carries on with it, as it
   would after `Commit & Continue`. A `file://` page starts no wait: report the
   stop, ask in the tab, and wait for `/spec-next`.
   **A review stop's page is the need.** Render the phase's page as a
   supervised phase would (`spec-env review <spec> --run-reviewers --phase
   <n>`), arm the gate and wait under its banner. The reviewer's findings are
   on it as checks, so the reader decides with them in front of them. The
   block's `Why` names the stop and the count of blocking findings. Nothing
   is committed until a person answers.
   **Where the reviewer did not run**, `review gate --json` may declare an
   `offer` in `auto`: `Commit this phase unreviewed`. Relay the refusal, then
   offer it once, exactly as `.claude/rules/offered-unblocks.md` describes,
   spending it with `skitterspec spec-env review gate <spec> --offered` as
   you raise it. Its command, `skitterspec spec-env run unreviewed <spec>`, records
   the choice and lets this one diff be committed. The operator answers it,
   never you. A blocking finding carries no offer: it is answered on the
   page.
3. **The run stays active.** When the operator presses `Commit & Continue`, or
   types `/spec-next`, `run resolve` returns the run's own mode and ending
   (`modeFrom: "run"`), and the loop picks up where it stopped. `/spec-auto off`
   (or `--supervised` on that command) ends autonomy for the rest of the spec,
   and `/spec-auto on` turns it back on.

Never step past a stop condition to keep the run going. A run that guesses is
worse than one that waits.

## The ending — after the last phase

**Deferred steps are listed once, here.** `run status --json` carries
`deferred`: every open manual step, with its phase. When it is not empty, the
run's one report lists them as `.claude/rules/spec-reports.md` says (*Open
manual steps are rows*), each row prefixed with its phase, and prints
`skitterspec spec-env manual <spec>` output above the verdict sentence for
each phase that has scripts. The verdict is `⚠️`, with `Why` saying how many
steps a person still owes. Nothing else changes: the final page, the gate and
the wait are as below.

`run status --json` names the ending. Then:

- **`pause`.** Post your turn with
  **one review item covering every phase the run built**
  (`{ "phases": [2, 3, 4] }`), as
  `.claude/skills/spec-diff/turn.md` says. Then render the final page, arm the gate for the last phase, and wait
  exactly as `SKILL.md` §5 does:

  ```
  skitterspec spec-env review <spec> --final --run-reviewers
  ```

  It shows the whole branch, under one list of every phase's follow-ups and
  notes, the stops and compactions, with links to each snapshot and the run
  index. Its buttons are `Complete`, `Push branch`, `Open PR`
  (only where `land.strategy` is `"pr"`), `Request changes` and `Discuss`. `/spec-diff` §2a routes them.
- **`push`.** `skitterspec spec-env integrate <spec> --push`, and run what it
  plans. The spec stays in flight.
- **`pr`.** Hand off to **`/spec-pr`**, whose ready path verifies every
  phase, runs the disposition pass, pushes, and opens the PR ready. Its body
  lists each phase with its commit, from `run status --json`.
  `/spec-complete` follows the merge, not this run.

Then `skitterspec spec-env run end <spec> --outcome <ending>`, and write one
dated Changelog line on the spec: the phases built, the ending, and the
compaction summary when there is one.

## Notify

On the run's end, and on every stop, send a push notification where the
harness has one (Claude Code: `PushNotification`). Keep it to one line: the
spec, what happened, and what it is waiting for. A stop on a blocker names its
kind and its `Proven by:` where it has them ("parked on deploy: Prod release;
proven by five days of traces"), the same words the `Why` row quotes.
A harness without one sends nothing. The block, and the banner when waiting, follow as usual.

## Report

One block for the whole run, at its end or its stop. It is not one per phase,
because each phase's rows are already on its snapshot. Fields as `SKILL.md`
§6, plus:

- `Built` names the phases built in this run, each with its commit.
- `Notes` carries the compaction summary from `run status`, when there is
  one, and any stop's reason.
- `Review`, when not waiting, links the run index: the `local` URL with
  `/run` appended, and the same for every tier.
