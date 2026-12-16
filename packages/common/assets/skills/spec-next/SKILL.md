---
name: spec-next
description: Build the next unfinished phase of the spec in flight for this session — pre-flight, implement with tests, record progress and refresh the tracker. Refuses when no spec is in flight rather than guessing one, and builds wherever that spec resolves rather than wherever the session happens to stand. Use when the user says "/spec-next", "build the next phase", "continue the spec", or "carry on with this spec".
---

# /spec-next — build the next phase of the spec in flight

> Stay silent while this runs — speak only to ask something you cannot answer
> yourself, or to report a failure at the moment it happens. Read
> `.claude/rules/spec-reports.md` before reporting; it defines the block this
> skill ends with.

It assumes the workbench is already set up: a spec is **in flight** on this
checkout, and this skill implements its next unfinished phase. Putting a spec in
flight — provisioning, moving it to `in-progress`, getting its branch here — is
`/spec-start`'s job. Re-run this per phase until the spec is done, then
`/spec-complete`.

**Or let it run.** `--auto`, `--supervised` and `--then pause|push|pr` choose
whether this run stops on every phase's page or builds every phase to the
end. Once §1 has named the spec, ask the engine
(`skitterspec spec-env run resolve <spec> … --json`, passing only the flags
typed). On `mode: "auto"`, follow
[`autonomous.md`](autonomous.md) for the whole run. It reuses §2 to §4b
unchanged and replaces §5 and §6. On `supervised`, the default everywhere
nothing says otherwise, this file applies exactly as written. A person switches
a spec between the two at any point, mid-run included, with
**`/spec-auto on|off`**. It is a person-only command, so never run it or its engine verb
yourself.

## 1. Identify the spec in flight

**`--worktree <path>` answers before anything else.** When the invocation names a
worktree, that is the spec to build and that is where it is built — cwd is not
consulted. It is how `/spec-start` carries on into phase 1 without moving your
session, and you can type it yourself.

**This is not a loosening of the refusal below.** That refusal exists against
*guessing* which spec to build, and a path someone typed is not a guess. A bare
`/spec-next` still refuses exactly as it does today.

**Validate the path before writing a line into it.** Run the resolver *from* the
path, so the answer comes from where you are about to write:

```
cd "<path>" && skitterspec spec-env resolve
```

Check the `worktree:` line it prints is that same path. If it is not — or the
command reports that isolation is not enabled — refuse and stop, naming what you
were given. A path that is not a provisioned worktree must never become a place
to write code.
**Read the output, not the exit status** — it exits 0 even when it
cannot resolve anything.

**Not `--dir <path>`.** That flag sets the **repo root**, not the worktree to
resolve from, so it answers a different question: on a repo with two or more
worktrees it refuses with *"no spec given, and N specs have worktrees"* and
validates nothing at all. The `cd` form is what makes the path itself the
evidence.

Otherwise resolve **in this order**, and stop at the first that answers:

1. **The live spec of this checkout** — run
   `skitterspec spec-env live status` and read its `in-flight:` line. A spec
   name there is the spec whose branch is checked out here; that is the one to
   build. `none` and `unknown` answer nothing — carry on down the list. (The
   bare report's first line is a bare `spec-env live:` header, not an answer.)
2. **The worktree you are standing in** — if this session's cwd is inside a
   spec's worktree, that spec is in flight *for this session*. This is the
   manual-parallel path: several specs may be provisioned, and a terminal tab
   opened in one is its own workbench.
3. **The current branch, in `checkout` mode** — no worktrees exist, so the
   branch the checkout is on names the spec.
4. **The only spec provisioned in this repo** — ask the engine, with no spec
   named, from wherever you happen to be standing:

   ```
   skitterspec spec-env resolve --json
   ```

   Take its `spec` **only when it names exactly one spec** (`ok: true`); `via`
   says which rung answered.

   From the primary checkout that includes the spec `/spec-live off` last
   released here (`via: "last-live"`): releasing leaves the session standing
   in the primary checkout, which says nothing on its own, so the engine
   remembers the spec it handed back — for as long as that spec's worktree
   exists — ahead of counting worktrees.

   This is the **durable** rung, and that is the whole reason it exists. Rungs 1
   to 3 all read *session* state, and session state does not survive a `/clear`,
   a new terminal tab, or coming back tomorrow — while the provisioned worktree
   they are each a proxy for is **on disk** and survives all three. `/spec-start`
   does leave the session standing in the worktree and that `cd` is real; what it
   is not is durable. Without this rung, a repo holding exactly one answer sends
   the operator away to re-supply something it already knew.

   It is also the resolution every other bare command in this workflow already
   uses — the worktree you are standing in, else the sole provisioned spec — so
   this rung is what stops `/spec-next` being a silent exception to a rule
   `.claude/rules/spec-planning.md` states has none left.

   **Say which spec you resolved and how**, before writing a line of it:
   *"not standing in a worktree — `<spec>` is the only spec provisioned"*, or
   *"`<spec>` was last live on this checkout"*. Rungs
   1 to 3 are self-evident to whoever typed the command; this one is not, and
   the operator cannot see from where they sit what you picked.

   **Several worktrees stay a refusal.** The engine answers `ok: false` with
   `reason: "ambiguous"` and lists the `candidates`, each with its `worktree`,
   and resolves nothing. Relay that list unchanged and stop; never pick from it.

   WHAT WOULD FOOL THIS: a worktree left behind by a declined teardown is still
   a worktree, so a finished spec can go on counting as provisioned. That widens
   the candidate set, so the failure it produces is an extra candidate — an
   ambiguity the engine refuses on — and never a wrong spec built. It cannot
   manufacture an *absence*, which is why the absence below is still worth
   refusing on.

**If none answers, refuse and stop — and say which absence it is.** Rung 4's
`reason` tells them apart, and they send the reader to different places:

- **`reason: "none"`** — no spec has a worktree anywhere:
  `no spec in flight — run /spec-start <name> to start one`.
- **`reason: "ambiguous"`** — several specs are in flight and this session is
  standing in none of them: `several specs are in flight and this session is
  not in one of them`, then the candidates as the engine listed them (spec and
  worktree), and `/spec-next --worktree <path>` as the way to name one.
  `/spec-start` is wrong here: every one of them is already started.

The first answers a real absence — no worktree anywhere, the engine included —
rather than a session that merely lost track of where it was standing.

**Never fall back to the spec "in context".** A spec discussed in conversation
is not a spec in flight, and this skill writes real code: building the wrong
spec's phase produces commits on a branch nobody asked for. The refusal is
cheap; the mistake is not.

**Rung 4 is not that fallback wearing a hat.** A provisioned worktree is a
record that someone ran `/spec-start`: it is on disk, the engine reads it, and it
either names one spec or refuses. A spec named in conversation is a guess about
intent with nothing underneath it, and no number of them ever resolves to one.

A **name argument** is accepted, but it must *match* the spec in flight — it
narrows a re-run, it does not select a different spec. A mismatch refuses,
naming both.

**An epic has no phases to build.** When the spec resolved is an `epic-`, refuse
with the `⏸` block and name `skitterspec epic status <epic>` in `Next`: an
epic's work is its members', each built with `/spec-next` in its own worktree.

## 1b. Tell the hub this session works it

```
skitterspec agent bind <spec>
```

It records the spec this session is working, so the hub draws it as running
because a live session said so, not because of the folder the session is
standing in. **Never fatal, and never a gate.** With no session id it binds
nothing and says so. When another running session holds the spec, it refuses
and names that session. Relay that once, in `Notes`, and carry on: the build
is not conditional on it, and the operator decides which tab keeps the spec.
Say nothing when it binds.

## 2. Pre-flight — the last phase is committed, and was answered

Before writing any code for this phase, get the workspace clean:

- **Confirm the last-worked phase is committed.** Run `git status` and
  `git log --oneline -5`. The most recently *implemented* phase (not necessarily
  the numerically previous one) should already be committed. If prior-phase work
  is still uncommitted, **stop and suggest committing it first** (e.g. via
  `/commit`) so each phase lands as its own reviewable commit — don't build the
  next phase on top of an uncommitted one. (Skip if this is the first phase —
  there's nothing prior to commit.)

- **Confirm the last phase's review was answered.** Ask the engine, never the
  sidecar:

  ```
  skitterspec spec-env review gate <spec> --json
  ```

  `state: "armed"` means a phase ended, its page was rendered, and nobody has
  said what they concluded. **Refuse, with the `⏸` block**, and name the three
  ways out in the `Next` row: read the page and send a verdict, type
  `/spec-reviewed` if one is already waiting, or
  `skitterspec spec-env review skip "<reason>"` to move on with the reason on
  the record.

  `state: "clear"` carries on.
  **`state: "unknown"` also carries on, in silence** — it is the project opting out, a sidecar that could not be read, or
  a spec the engine could not resolve, and none of those is evidence that
  anything is owed (`.claude/rules/negative-checks.md`). Do not mention it: a
  line about a gate nobody armed is an accusation against a healthy repo.

  **It may also declare the way out.** An `armed` answer can carry an `offer`,
  and where it does, relay the refusal and **then** offer it — once — exactly as
  `.claude/rules/offered-unblocks.md` describes, spending it with
  `skitterspec spec-env review gate <spec> --offered` as you raise it. Where
  there is no `offer`, the three exits in the `Next` row are the whole answer.

  **This refusal counts nothing.** It is not a tally of ticked boxes — those
  still gate nothing and still are not counted. It asserts one thing: a phase
  that ended has an answer. And the exit is always **one command**, one of them
  being *"I am moving on"*, which is what keeps this a push rather than a wall —
  a gate with no exit gets switched off wholesale instead of answered.

- **Report anything left waiting, and claim none of it.** Ask the engine once:

  ```
  skitterspec spec-env review waiting
  ```

  A pass listed here arrived when nothing was watching — a wait that never ran,
  a session cleared, a terminal closed overnight — and no watcher can recover
  those, however good. Relay what it prints: the spec, the code, the verdict and
  the age, with `/spec-reviewed <code>` to pick one up and `--drop <code>` to
  disown it.

  **It is information, not a gate.** It never refuses, nothing here is
  conditional on it, and **you never claim one** — `/spec-diff` §0 stands
  unchanged, and a pass sitting there when you arrived was not sent to you.
  Silent when nothing is waiting, which is the usual case: say nothing rather
  than reporting that there was nothing to report.

## 3. Implement the phase

Identify the **first unfinished phase** from the `00-overview.md` phase index
(skipping any `➖` — a phase cancelled in place is never built),
then open its phase file (`0N-<slug>.md`) — that file holds the tasks.

**Ask the spec's epic before building it.** Run
`skitterspec epic check <spec> --phase <N> --json`. It answers for every spec:
one in no epic, or with nothing in its way, comes back with no warnings and
`blocked: false` — carry on in silence. Otherwise:

- **`warnings`** — a member on the same files in flight, or a wait whose
  landing cannot be read. Relay each once and carry on.
- **`blocked: true`** — this phase (or the spec's start) waits on something
  not yet on the base branch. Relay the `reason`, then,
  **only where `offer` is present**, put its `label` and Cancel to the operator exactly as
  `.claude/rules/offered-unblocks.md` describes, spending it with
  `skitterspec epic check <spec> --phase <N> --offered` as you raise it.
  The offer runs `skitterspec epic bypass <spec> --phase <N>`, which records the
  choice in the spec's Changelog, and the build carries on. Cancel stops with
  the `⏸` block — nothing was marked started. With no `offer` (it was already
  raised once), stop with `⏸` and name the bypass command from the `reason` in
  `Next`.

**Why it is asked here and not only at `/spec-start`.** The rule has to show up
where the work happens. In the field the sync point lived in a coordination
spec while `/spec-next` in the dependent spec's worktree — which never read it —
built the waiting phase anyway. A phase-level wait is invisible to a check made
once at the start, so each phase is asked as it is built.

**It warns; it never refuses on its own.** The operator may know an edge does
not matter for this phase, and the bypass is that knowledge on the record. What
it rules out is the silent build.

**Then ask whether the spec is parked.** Run
`skitterspec spec-env resume <spec> --json` and read `blocking`. It is the
`> **Blocked on:**` line that holds this build: the spec's own line, or this
phase's. A line on a later phase is not this build's business, and the engine
leaves it out.

- **`blocking: null`**: carry on in silence. This is the usual case.
- **Anything else**: stop with the `⏸` block before marking anything started.
  `Why` quotes the blocker: its `kind` where it has one, its text, its dates
  (`until`, `after Nd`, `check`) and its `state` when that is `ask` or `due`.
  Where it has a `provenBy`, quote that too, in a `Notes` row, as what to
  look for before resuming. `Next` is
  `/spec-resume <spec> <what happened>`, which is the exit. It hears that the
  condition is met, clears the line on the record, and builds.

**No bypass is offered here, and none is needed.** Unlike an epic wait, a
blocker is a condition only a person can judge (a deploy, another project's
release, a week in prod), so the person who knows it is met says so to
`/spec-resume`, and that clears it with a Changelog line. A build past one
without a word would be exactly the silent step this check exists to stop.

Mark it started: set the phase-file heading to `🔄` and its `> **Status:**` to
`In progress`, and flip the matching row in the overview phase index to `🔄`.

**Then sync with the tracker (only if a provider is installed).** The phase has
just changed state, so refresh the mirror before the build starts — that is what
makes the phase show as in progress *while* it is being built rather than only
once it is over. Without a provider this is a no-op and nothing below changes.

<!-- seam:spec-next-start -->

**Before building, compare the build tree against where you are standing.**
Take the `build:` line from `skitterspec spec-env resolve <spec>` (`buildTree`
in `--json`) and compare it with this session's cwd, resolving both paths first
so a symlinked or trailing-slash spelling of one tree does not read as two.

**`build:` is where this spec's code is written, not always the worktree.**
It names the worktree, except while the spec is live: `live take`
detaches the worktree and checks the branch out in the primary checkout, so
`build:` names the primary checkout and says `(live — edits hot-reload)`. Build
there. Every edit then reaches the running server as it is saved, and every
commit advances the branch, so nobody has to commit, release and take the spec
live again to see a change. An edit made in the detached worktree reaches
neither. Never take `worktree:` as the build target; it names the worktree on
disk, live or not.

**Writing a migration while live.** Before the first file matching
`live.migrations` is written into a live build tree, and only where
`env.config.json` sets `live.refusedReach: "snapshot"`, run
`skitterspec spec-env live snapshot <spec>` so `/spec-live off` can still
restore the database. A take that already snapshotted makes it a no-op. Under
any other reach the migration simply goes live. Either way, name it in the
report's `Notes` row: it changes the shared database the running server uses.

Same tree — the ordinary case, since `/spec-start` leaves the session standing
in it — and the rest of this step is inert.
**Different trees, and the discipline below applies however the spec was resolved.**
`--worktree <path>` is one way to get here and §1's rung 4 is another: a bare
`/spec-next` typed from the primary checkout resolves the sole provisioned spec
and builds it somewhere this session is not. What makes the discipline necessary
is the two trees, so that is what it is conditioned on — not the shape of the
invocation, which cannot see rung 4 at all.

Record the baseline before you write anything:

```
skitterspec spec-env resolve <spec> --record-primary
```

While the spec is live it records nothing and says why, because the primary
checkout is the build tree then. That is expected, not a failure.

Then build as below, with one discipline on top.
**The session is not standing in the build tree**, so every write takes an
absolute path under it and every command
is prefixed `cd "<buildTree>" &&` — typecheck and tests included. A single
relative path lands the work in the wrong tree, and nothing about it looks
wrong at the time. Step 4b is what catches it.

Then build it, following the project rules in `.claude/rules/*.md` and `CLAUDE.md`:

- Work task by task through the phase file. Make focused edits that match
  surrounding code.
- Honour the project's conventions (see `.claude/rules/spec-planning.md` and the
  rules it links).
- **Tests are part of the phase, not after it.** Create/extend tests for the
  work, then run the project's typecheck and test commands. Do not declare the
  phase done until green.
- Never hardcode dates in tests; never run destructive commands against a real
  database — use the project's test database only.

### Self-checks — run them yourself, after the tests

A phase's `## Self-checks` section holds live checks that **this run**
executes: a script and what it should print. Once the tests are green, run:

```
skitterspec spec-env selfcheck <spec> --phase <n>
```

It runs each open check from the worktree, records the output beside the
phase's reviews, ticks the ones that passed, and puts a `Self-checks` row on
the phase's report.

- **A `FAIL` is red.** Treat it exactly as a failing test: fix the code, run
  the tests and the verb again, and do not declare the phase done while one
  fails. Never tick a self-check by hand, and never weaken its `Expect:` to
  get it through. If the expectation itself is wrong, fix it and say so in
  the spec's Changelog.
- **`cannot tell` is not red.** Relay it in `Notes` and carry on. It means the
  check has no script, a script this shell does not run, or an `Expect:` the
  engine cannot read.
- **Never hand a self-check to the reader.** It is in this section because
  the run can do it. A check that turns out to need a person is moved to
  `## Manual steps` with its `Why a person:` line, and the move is recorded
  in the Changelog.

### Manual steps — list them, end the turn, ask when they come back

Some tasks are a person's to do: every task in an **Issue** spec, and any task
you cannot perform yourself — operate a UI, check a device, confirm something
on a board, run a manual test pass.

**A phase's `## Manual steps` section is where they are read from first.** Its
checkboxes are the steps, each with its script in a fenced block, and the
tracker shows the open ones on the ticket (`.claude/rules/spec-format.md`).
A phase without the section, as every spec written before it has, falls back
to **judgment**: there is no `(manual)` tag to look for among the tasks.

**In an autonomous run this section does not apply**: the phase is committed
with its steps left open and the run carries on
(`autonomous.md`, *Each phase*). What follows is the supervised path.

**Ask first whether the run could do the step itself.** A CLI call, an HTTP
request, or starting and stopping something the run started is a
`## Self-checks` entry, not a manual step. Move it, give it an `Expect:`, and
run it. A step that stays here carries a `- Why a person:` line.

Build the tasks before the first manual one as usual, to green.
Then **stop at it**.

**First ask whether the steps can be done as things stand.** Ask one
question: would each step see this run's code from the state the run leaves
behind, uncommitted, in this worktree? Sometimes yes: a check that runs from
the worktree itself, or a daemon started from it. Often no: a step on the
running dev server, the shared host, or the base branch needs a commit,
`/spec-live` or a land first. **While the spec is live it is usually yes:**
the build tree is the primary checkout, so the running dev server already
serves this run's uncommitted code, and steps on it need no commit and no
second `/spec-live`. Write the answer into the `Why` row in one
clause, for example *the hub runs from the worktree, so the steps need
nothing first*. **When you cannot tell, treat it as needing an action**
(`.claude/rules/negative-checks.md` rule 4). Steps that may not work are
worse than steps that come one action later.

**Steps that can be done now are listed now.** Print
**every remaining manual step of this phase, verbatim and numbered**, with
**every command in it** — and **never only the phase file's path**. A pointer
to the file sends the reader out of the terminal to find out what to do, which
is the failure this exists to fix; the steps themselves are what they act on.

**The engine prints them; you relay it.** Run
`skitterspec spec-env manual <spec>` and put its output above the block, as
written: each step numbered in prose, each script in its own fenced block
(commands are what fences are for; the step's words are never fenced), then
the two run-all commands, sh and PowerShell. The run-all script pauses at each
step it cannot run and marks every result, so the reader can do the steps one
at a time, or all at once and paste the output back.

**Steps you had to write are saved first.** When the phase file holds only a
vague manual task — "check it on the running host" — and you wrote the steps
yourself, add them to the phase's `## Manual steps` section, creating it if
there is none, **before** you list them. Each step is a checkbox, and each
script goes in a fenced block under its step, never inline. The section is what
puts them on the ticket. The conversation does not survive a `/clear`, and a later run that
makes up its own set lists different steps from the ones the reader was shown.
A phase whose manual steps are already tasks is left as it is.

**Steps that need an action first are not listed yet.** Print nothing above
the block. `Next` is that one action and nothing after it but a closing row:
*the steps follow once it is done*. A listing the reader cannot act on is
noise: doing the action streams more output, the steps are listed again
afterwards, and the first listing pushes the one useful action off screen
(feat-hub-address, 2026-12-09). Where the action is the page's `Commit`, the
press is the hand-off: `/spec-diff` commits, then lists the steps once. Where
it is something only a person can do, such as `/spec-live` or a restart, the
next `/spec-next` lists them.

**Steps that need an action first are not posted either.** Where the page is
served, the turn is what the thread shows, and a step posted there is drawn
with Done and *It didn't work*, as if it could be done now. So the turn holds
one review item for the code built so far (`{ "phases": [N] }`), and no step
item. The thread then asks for the Commit, and nothing else. The steps join the
turn once the action is done: the post after the commit, or the next
`/spec-next` after a `/spec-live` or a restart, lists them as its items
(bug-steps-before-their-commit). Where they come after the commit alone, they
may be posted behind the review item instead. They are later until its verdict,
and the thread draws only the current item.

**The first listing ends the turn, and asks no question.** Asking in the same
turn fails twice over (ereqs, 2026-11-24): the harness's question dialog can
cover the text before it, so the reader sees "how did it go?" with no steps;
and the work is not reachable yet — uncommitted in this worktree, not live, not
on the base branch — so nothing could have been tested. The stop is a report:

1. **Render the page for the code built so far**, only where the project has
   isolation: `skitterspec spec-env review <spec> --buttons manual`. The
   `manual` set offers `Commit` and drops `Commit & Continue`: the code half
   commits so `/spec-live` can take a clean tree, and what follows is a
   person's testing, not a build. It **does not arm** the gate — the phase did
   not end. Committing part of a phase is deliberate here, unlike a `midrun`
   page: the manual steps test this code, and it cannot be reached until it is
   committed. Wait for the verdict as §5 does, under its banner; a `Commit`
   runs through `/spec-diff` §2a.
2. **End `⚠️`**, `Why` the phase stopped at its manual steps, and whether
   they need an action first. Then one of two shapes, never both:
   - **Reachable now**: `Next` starts at step 1, a row each, then a closing
     row: *tell me how it went, or `/spec-next`*. Put no `/commit` in front
     of steps that do not need it.
   - **Needs an action first**: `Next` is that action alone, usually
     `Commit` on the page, else `/commit`, then `/spec-live`, then the
     closing row *the steps follow once it is done*. No step rows.
   The rows follow `.claude/rules/spec-reports.md`, *Open manual steps are rows*.

   **Where live refuses the branch** (it changes migrations, which would
   change the shared database), never guess the way round it. Read
   `live.refusedReach` from `env.config.json` and name what it says as the
   action, after `/commit`:
   - `worktree` — run it from the spec's worktree (its path), on its own dev
     ports with `skitterspec spec-env dev up <spec>`;
   - `pr` — `/spec-pr`, a draft PR for the project's pipeline to deploy;
   - `live-confirm` — `/spec-live`, whose refusal offers the recorded bypass
     (`.claude/rules/offered-unblocks.md`);
   - `snapshot` — `/spec-live`, whose refusal offers to snapshot the database
     first; `/spec-live off` restores it, so data written while live is lost.
   **Unset → say live refuses it and why, and list all four**; the operator
   knows which one their team uses. A step that needs the work on the base
   branch itself is `/spec-land` in trunk mode, and in PR mode it waits for
   the merge.

**What the page sent is applied first.** A reader can work the steps from
the spec page's Steps tab: a result under a script, Done on a step, Passed on a
proof. Each waits in the steps store until a run applies it. Before listing or
asking about any step, run

```
skitterspec spec-env steps <spec> --apply
```

It ticks each step pressed Done, writes each result under its `Result:` line,
fills a proof's `Actual` and `evidence/`, and ticks `Passed` only where the
reader pressed it. It never commits. Where it changed anything, commit the
files it names with a pathspec on both halves, as
`docs(spec): steps from the page — <spec>`, and say in `Notes` that the ticks
were the reader's, sent from the page. A step it lists as **not applied** is
named in `Notes` with its reason, and is asked about like any open step.
Then list only what is still open. `nothing waiting from the page` says
nothing in the report.

**Where the page is served, the stop waits on the steps as well**, once they
can be done as things stand. Post
your turn first, its items the open steps in order and no review item, as
`.claude/skills/spec-diff/turn.md` says. After
the render, start the steps wait beside the review wait and end the turn
under the steps banner: each result sent from the page wakes the run, which
judges it, says on the page whether it passed, and waits again until the
steps are done. The loop and the banner are in
`.claude/skills/spec-diff/ask-wait.md`, *Steps sent from the page*. A
`file://` page starts no wait.

**The operator's next message is the answer** — "all done", "step 5 failed:
…", or the run-all output pasted back.

**Pasted output goes to the engine first.** Write it to a file in the
scratchpad and run
`skitterspec spec-env manual <spec> --results <file>` (or pipe it to
`--results -`). It ticks every step marked `ok`, keeps the output in the spec's
`evidence/phase-N-manual.txt`, and prints what is still open. Never tick a step
from the output yourself. Then ask only about the steps it left open: for each
**failed** one, show the output it printed and ask what happened, then handle
it as a reported failure (the second answer of the three); for each
**not run**, ask whether it was done. With nothing left open, the answer is
that all are done.

Otherwise the message is read as one of the three below. Or a later `/spec-next` finds the steps
still unticked: re-list them, and now that the operator has come back, ask.
A picker carries the steps **inside the question text**,
never only in the text before it. The three answers:

- **All done** — tick those steps and carry on to the end of the phase.
- **Some failed** — the picker cannot list the steps (it holds four options and
  a phase can hold more), so ask in prose which numbers failed and what
  happened. Write a dated note under each failed task, leave it unticked, tick
  the rest. Where what happened is a defect, offer **`/spec-bug`** — confirm,
  never switch.
- **Not yet** — tick nothing.

**The stop, Some failed and Not yet leave the phase `🔄`, and stop the run there.** Code tasks after an unconfirmed step are not built past it, and the
phase did not end: **skip §4's done-marking and §5's committing render** — on
an answer, no page, no arm, no wait. End `⚠️` and name `/spec-next` in `Next`;
it re-lists the same unticked steps, a row each, copied from the phase file.

### Proof — run it, write it down, let a person pass it

A phase with a `## Proof` section (`.claude/rules/spec-format.md`) is a check
made after a deploy. **The agent gathers and a person decides.** Build the
tasks before the section as usual, to green, then:

1. **Show the command and confirm it, once per phase.** It reaches a
   production system, so print the first fenced block of the section verbatim
   and ask before running it. A later `/spec-next` on the same phase runs it
   without asking again. The secret guard applies to it like any other
   command, and a command it refuses is a command that cannot run (step 3).
2. **Run it and write down what came back.** Save the whole output to
   `evidence/<phase>-<YYYY-MM-DD>.txt` in the spec's folder, cut at 200 KB with
   a last line saying it was cut and how much was dropped. Write `Actual` as
   one line summing the result up, and set `Evidence` to that file's path.
   You may say in `Notes` whether actual matches expected.
   **Never tick `Passed`**, whatever it says.
3. **A command that cannot run is cannot-tell, not a failure.** Not logged in,
   the tool missing, a non-zero exit, a refusal: write that into `Actual`
   (`could not run — <why>`), save what output there was, and stop. Nothing is
   marked failed, and the proof stays open
   (`.claude/rules/negative-checks.md` rule 4).
4. **Stop for the person.** Render the page with
   `skitterspec spec-env review <spec> --buttons manual`, as a manual step
   does, and wait under its banner. End `⚠️`, `Why` the phase stopped at its
   proof. `Next` names **the `Passed` box** in the phase file as the open step,
   with `Actual` and the evidence path beside it, then
   *tick Passed if it holds, then `/spec-next`*.

**An unpassed proof leaves the phase `🔄`.** The engine does not count it done
until `Passed` is ticked, so skip §4's done-marking and §5's committing render,
exactly as an unconfirmed manual step does. A later `/spec-next` that finds
`Passed` ticked marks the phase done and carries on. One that finds `Actual`
already filled and `Passed` still open re-lists it rather than running the
command again, unless the operator asks for a fresh run.

## 4. Record progress

- In the **phase file**: tick completed tasks (`- [x]`), flip its heading to `✅`,
  and set its `> **Status:**` to `Done`.
- In **`00-overview.md`**: flip the matching phase-index row to `✅`.
- A manual step answered **Some failed** keeps its box unticked with its note,
  and the phase is not marked done (§3, *Manual steps*).
- A `## Proof` whose `Passed` box is unticked keeps the phase open, and it is
  not marked done (§3, *Proof*).
- If anything changed from the plan (a decision, a deviation, a discovered
  constraint), add a dated **Changelog** entry in `00-overview.md`.
- If new work surfaced, add it as tasks to the appropriate phase file (or add a
  new phase file + index row) rather than doing it silently.

**Then refresh the mirror (only if a provider is installed).** The phase is done
in the repo now; leaving the tracker to catch up at `/spec-complete` is what makes
a mirror lag a whole spec behind. Without a provider this is a no-op.

<!-- seam:spec-tracker-progress -->

## 4b. Prove nothing leaked into the primary checkout

**Only when the build tree is not this session's cwd** — the same
comparison step 3 made, and it holds however the spec was resolved. Standing in
the worktree there is no second tree to have written into, so this step does not
apply and there is nothing to check.

WHAT WOULD FOOL THIS CHECK: it watches the **primary checkout** and nothing
else, so a build run from inside *another* spec's worktree would leak there
unseen. That is left unhandled deliberately rather than overlooked — reaching it
takes an explicit `--worktree` typed from a second worktree — and the cost of the
gap is a missed leak, never a false accusation.

The phase is built and its progress recorded — all of it written into a tree this
session is not standing in. Before reporting any of it as done:

```
skitterspec spec-env resolve <spec> --assert-primary-clean
```

- **Exit 0, "primary checkout clean"** — carry on.
- **Non-zero** — stop and relay the engine's message unchanged. It names the
  paths and both readings: this build wrote them and they belong in the worktree,
  or something else did and the baseline wants re-recording.
  **Do not guess which, and do not delete anything.**
  A path that appeared is not proof of who put it there.
- **"cannot tell"** — no baseline, or one from another spec. It exits 0 and
  claims nothing; say so in one line and carry on. An absence is not evidence.
- **"cannot tell — primary is the build tree while <spec> is live"**: the
  build was meant to write there. Say nothing about it.

## 5. Render the page, arm the gate, then wait for the verdict

**Only when the project has per-spec isolation** (`specs/.core/env.config.json`
present). Without it there is no worktree to read and this step does not exist.

The phase is built, its tests are green, and nothing is committed yet. That is
the moment the page is about, so render it now — **after** the tests pass and
**before** the commit:

```
skitterspec spec-env review <spec> --run-reviewers --report <rows.json> --phase <n>
```

**`--report` puts this phase's report table on the page**, so its Notes and
Follow-ups are there for anyone who reads the page later, not only in this
terminal. Write the rows of the block §6 will end with, as JSON in a scratch
file: `{"title": "<verdict sentence>", "rows": [{"field": "Built", "value":
"…"}, …]}`, leaving out `Next` and `Review`, which only make sense here. An
empty `field` continues the row above. The engine orders, escapes and keeps
them per phase, and a bad file is reported and skipped, never a failed render.

**This is free.** It is the engine reading git and splicing text into a template;
the diff never passes through you, so a 266KB patch costs nothing. Report the
path it prints and move on.

**`--run-reviewers` is free to *you* as well, and costs wall-clock.** Where the
project configured any (`review.reviewers` — empty in most projects, and then
this flag does nothing at all), the engine runs each one against the diff before
rendering, so the page is already populated when it is opened. Their findings
come back as JSON and land on the page as **checks**; the patch still never
passes through you. What it spends is 30s–3min once, after the tests are green —
which is the cheap half of a step that is about to wait on a person for far
longer. A re-render of unchanged work reuses the cached findings rather than
spending another review.

**In a supervised phase, findings never gate.** A check is not a comment, so a
page carrying twenty of them still offers `Commit`; a reader who replies to one
creates a comment, and that does gate, because then a person has asked for
something. Nothing here counts them, and nothing here acts on them — you render
and wait exactly as you would have: the person reading the page is the gate.
**An auto run has no such reader**, so there a blocking finding, or a review
that did not run, does hold the commit: the fix-and-re-review loop and its
stops are in [`autonomous.md`](autonomous.md), step 2.

**A reviewer that could not run is reported by the page**, not by you. Do not
re-state its outcome, do not investigate it, and never treat it as a failure of
the phase: the strip on the page says `clean` or `did not run — <why>` for each
one, which is where a reader deciding whether to commit will look.

**This render takes the committing button set**, which is the default — so
`--buttons` is not passed. That is a statement about the work, not about the
gate: the phase is finished, so `Commit` and `Commit & Continue` are the right
verbs for it. A render part-way through a run takes `--buttons midrun` and
offers `Continue` instead; `/spec-diff` owns that case.

**Then post your turn** (`.claude/skills/spec-diff/turn.md`), so
the page shows the review as the one thing left: a `review` item for this
phase, after any question you still need answered. After the verdict, post it
again with `--reply`.

**Then arm the gate**, so the phase now owes a verdict:

```
skitterspec spec-env review arm <spec> --phase <n>
```

It is idempotent within a phase, so a re-render does not restart the clock, and
it is **never fatal**: a project that opted out, or an engine that could not
resolve the spec, says so and the phase is still built. Nothing here counts
anything — the gate asserts that a phase which ended has an answer, and that is
all it asserts.

**Then offer `/spec-diff`. Do not run it.** The written review is the part that
costs — roughly **700 output tokens**, because writing it means reading the diff
— and that spend is the operator's call, not a default.

**Where you are going to wait, the offer is the banner after the block** —
defined in `.claude/skills/spec-diff/review-wait.md`, and **the `Review` row is dropped**
so one subject lives in one place:

---

## ⏸ Review ready — <N> files, +<a> −<d><, <n> flagged by <reviewer> — only where one found something>

- **local** — <the `local:` URL>
- **network** — <the `network:` URL, or off with the command that turns it on>
- **remote** — <the `remote:` tailnet URL, or what that line says when there is none>

<the `live:` line, exactly as the engine printed it — omitted when it printed none>

I'm holding here until you send a verdict — the wait covers <the tiers the engine's `covers` names>.

`/spec-reviewed` picks it up · `spec-env review skip "<reason>"` moves on

**The findings count goes in the COUNTS, and nowhere else.** Where `--json`
reported a reviewer in the `findings` state, its count joins the heading — the
slot that already says `7 files, +212 −18` — and that is the whole of it. No
extra line, no extra row, and nothing at all when every reviewer was `clean`,
`cached` or could not run: the page's own strip is where the per-reviewer
outcomes belong, and repeating them here would be the second place naming one
subject that `.claude/rules/spec-reports.md` exists to prevent.

**This is not a third amendment to that contract.** The counts slot is already
there and already carries numbers about the same diff; nothing about the
banner's shape, its lines or its exits changes. A reader who has configured no
reviewer sees the heading they have always seen.

**The stack is the engine's — copy it, do not compose it.** `spec-env review`
printed one line per tier, in that order, and `--json` carries the same thing as
`tiers`. Relay all three whatever they say, including the ones that are off with
the command that turns them on: a reader who has left the house cannot ask for a
remote door they were never shown.

**Do not pick one for them.** The engine used to, and the guess failed three
separate ways in one day. `.claude/skills/spec-diff/review-wait.md` carries the shape and
why the *one link, never two* rule now reads
**one link per door, each labelled, all into one store** —
local, network and remote are three doors into one room, so the wait
covers every one the stack shows.

**The `live:` line goes with the stack**, and it is the engine's line too —
copied as printed, and **absent when the engine printed none**. The page can act
on it: a press puts the spec live or takes it down and hands the reader back the
same page, which is `/spec-diff` §2b's routing and not this skill's. What
matters here is that an action **never clears the gate this phase armed** — the
reader has looked at it running and concluded nothing, so the phase still owes a
verdict.

---

**Where you are not waiting, it stays the `Review` row** — the counts and the
page link, and **no question**:

| **Review** | <N> files, +<a> −<d> · **local** <URL> · **network** <URL> · **remote** <URL> (tailnet) |

At the end of a phase you are always waiting, so this shape belongs to the
renders that are not this step: a mid-phase `/spec-diff`, a page produced
alongside other work. A row cannot be waited on, so a question in one is
unanswerable however findable it is.

**Both shapes are addressed to someone, and that is the constraint.** The offer
was once a fenced block of engine output: two quoted lines under the test
counts, addressed to nobody, with the report then closing on *"commit this
first"* — the last instruction the reader got was to move on, so they did. A row
in a labelled table is findable; a banner says the work has stopped. What must
never come back is something unaddressed, unfindable, or fenced.

**The row asks nothing, and that is not a weakening of the above.** A row cannot
be waited on, so a question in one is unanswerable however findable it is —
which is the failure `spec-reports.md` records under *asking implies waiting*.
The row names the page; the banner is what asks, because the banner is the shape
the run is standing behind.

**Never bury it and never split it.** The row sits above the last two rows of
the block, and the page and its counts stay in the same row; the banner
replaces the row rather than joining it. Two places naming one page make the reader
resolve a distinction before acting on either — which is the same failure
whether the two places are adjacent rows or a row and a banner.

### Then wait for the verdict, where the harness can

The row is findable, but a row cannot make the continuation follow from the
reading — and that is the gap the whole gate exists to close.

**The wait is a command. Do not write one.**

1. **Note the moment you start waiting**, as an ISO timestamp. That instant is
   the whole scope of what you may claim.
2. **Run the engine's wait, and end your turn** — under the harness's
   persistent watch primitive where one exists, else in the background
   (`.claude/skills/spec-diff/review-wait.md` carries the preference):

   ```
   skitterspec spec-env review wait <spec> --since <the timestamp>
   ```

   It returns when a pass arrives inside that window, and
   **it takes no timeout unless you pass one** —
   the wait lasts as long as your session, because a reader who walks away from
   a diff is the normal case rather than the edge one. Do not give it a duration
   of your own.

**A watch that dies is re-armed on the same window**, silently and bounded by
the age of that window — `.claude/skills/spec-diff/review-wait.md` carries the contract,
including when to stop, what the banner says instead, and when the
engine's `re-show:` brings the banner back. Do not restate it here.

   Then **end your turn**. Do not poll it and do not hold the turn open: the
   point is that the reader has the terminal back while they read.
3. **On waking, let the engine pick**:

   ```
   skitterspec spec-env review <spec> --claim-since <the timestamp> --json
   ```

   It claims the one pass that arrived inside the window, and acts on nothing
   at all when none did (the wait can be woken by something that was not a
   pass) or when two did (two sittings, or two people — the operator has the
   codes).
4. **Route on the verdict** exactly as `/spec-diff` §2 and §4 describe. Do not
   restate that routing here.

**WHY A COMMAND RATHER THAN A LOOP YOU COMPOSE.** This step used to say "watch
the pending store" and stop, so every run invented its own watcher in shell —
and three failed in two days, each reaching the operator as *"I pressed the
button and nothing happened"*. The worst wrote
`until [ -f "$P" ] && [ "$x" \> "$y" ]`: valid bash, a syntax error in zsh, a
predicate that could never be true. It spun for five minutes writing to a
stderr nobody reads.

**The bug is not the lesson — the silence is.** A watcher that can never fire
and one patiently working are indistinguishable from outside, so nothing about
that run looked wrong until the operator asked. `review wait` says it has
started, is written once, and is tested against a store that gains a pass
mid-flight. A predicate composed fresh each time is proven by nothing.

**WHY THIS IS SAFE, AND WHAT IT COSTS.** It was once true that a device
reaching your page could not reach your conversation, and that fact was the
whole guard: a pass sat in the holding area until a person typed
`/spec-reviewed`. This replaces that guard rather than weakening it by
accident, and the replacement is two things together — **the serve token**,
48 unguessable bits minted per server, which is what decides who can POST at
all; and **the window**, which is what decides which pass is yours. A pass
already waiting when the wait began is never claimed by it, which is exactly
the stranger's pass the old rule was written about. What is genuinely given up
is that the page can now act, so the token has become a credential rather than
a convenience — and `--claim-since` refusing to choose between two passes is
what stops a race becoming a wrong commit.

**Where the harness cannot run something in the background, you still wait** —
the turn ending is the wait. Say the page is rendered and that you are holding
for the pass, then end your turn; the reader's next message is what carries it,
and `/spec-diff` picks it up from the paste exactly as it always has. The gate
holds either way: it is the engine's, not the wait's.

This once read *"change nothing"* — keep the row, keep the question, do not
wait — and that exemption is the hatch a whole class of unanswerable questions
came through. Every harness can end a turn.

**It still does not break a chained run.** `/commit && /spec-next` is typed as
one line; by the time this step is reached the chain has finished, so waiting
here stops nothing that was still going to happen.

Relay the engine's **stack** — the `local:`, `network:` and `remote:` lines —
never the bare `page:` path: a path is not clickable in any terminal, and a page
nobody can open is a page nobody reads.

- **Never write the review unasked**, and **never publish** — there is no
  publishing (`/spec-diff` §6). A `file://` link is no use on a phone, and the
  stack says why nothing was served.
**The `reader:` line no longer decides anything here, and that is the point.**
It is still printed, and it is still the only place that question is answered —
but the offer does not change with it, because the stack lists every tier
whatever it says. Three reader states used to mean three different offers, and
that branching is exactly what produced a `file://` page on a session detected
`unknown`, a LAN URL for a phone off the network, and an address that changed
underneath a reader when detection flipped mid-session.

So: **relay all three tier lines, every time.** Any `also:` lines sit under
their tier — the other addresses this machine has of that kind — so pass them
on rather than editing them out: in the banner they are indented sub-bullets
under that tier, labels included, exactly as `.claude/skills/spec-diff/review-wait.md`
shows.

**Never read an environment variable to decide anything about the offer** — not
`SSH_CONNECTION`, not `CLAUDE_CODE_*`, not a tty check. There is nothing left
here for a detection to decide, and a second implementation of one could not be
tested and would drift.

**Serving is the engine's to do, and there is nothing else.** The server is one
process, ended by one flag, leaving nothing behind, and `review.allowNetwork`
decides whether it binds wide — on the LAN and the tailnet alike — with no
detection involved.

- **Never fatal.** A failed render — no worktree, a git error — is one line and
  the phase is still done. The page is a convenience; the repo is the record.
- If the project has no isolation config, skip the whole step in silence rather
  than explaining an absence.

## 6. Report

Do **not** `git commit` unless the user asks — finish, verify, and wait.

End with the block defined in `.claude/rules/spec-reports.md`. That file carries
the shape; this section carries only what is specific here.

**Verdicts**

- `✅` — the phase is built and its tests are green.
- `⚠️` — built and green, with something worth knowing (a mirror that did not
  refresh, a deviation from the plan) — or stopped at manual steps answered
  **Some failed** or **Not yet**: the phase stays `🔄`, `Notes` says which steps
  are open, and `Next` is `/commit`, then a row per open step, then
  `/spec-next` to pick them up.
- `❌` — the phase's tests are red, or it stopped part-way. Quote the failure.
- `⏸` — no spec in flight, several in flight with this session in none of
  them, or the name given does not match the one that is.

**Fields:** `Tracker` · `Branch` · `Built` · `Tests` · `Notes` · `Review` ·
`Follow-ups` · `Next`

## 6a. End in a picker

The block says what happened; this is what to do about it. Offer the same four
endings the review page carries, so a review finishes the same way wherever the
reader is standing — the page, a pasted code, or here.

**Not when you are waiting.** Where §5 set a watch and ended the turn, the
verdict is coming from the page and the picker would be a second way to answer
a question already asked — so the block ends on `Next`, which names the page.
The picker is for the run that did not wait: no watch available, or a render
the reader is expected to come back to in their own time.

| Option | Does |
|--------|------|
| `Reviewed` | Claims the waiting pass and routes on its verdict |
| `Commit` | Runs the project's commit skill, and stops |
| `Commit & Continue` | Commits, then `/spec-next` — and **stops there** |
| `Discuss` | Asks what is up; changes nothing |

**`Reviewed` only when a pass is actually waiting.** The render's `pending:`
block already says. Offering a pickup with nothing to pick up is the empty
gesture this exists against — the other three stand on their own.

**Do not restate the routing.** `/spec-diff` §2, §2a and §4 own it, including
the commit hand-off through `review.commitWith` and what `commit-continue` does
after. Two copies of a routing rule is how the two come to disagree.

**It does not break a chained run.** `/commit && /spec-next` is typed as one
line and the picker appears at the **end**, by which point the chain has already
finished. The cost that was feared here — a question stopping a run mid-way — is
not a cost this placement has.

**Nothing may claim a pass without a pick.** `/spec-reviewed` is user-only by
*harness enforcement*, because prose alone once failed to stop an agent claiming
a pass nobody asked it to. A pick keeps the **property** that makes that safe —
a person in the conversation chose, and a device that reaches the page cannot —
while routing around the **mechanism**, since the claim runs downstream of the
pick. That trade is deliberate and it has exactly one condition: a run that
shows no picker claims nothing, and a picker nobody answered claims nothing.

WHAT WOULD FOOL THIS: a picker shown reflexively at the end of every run trains
the reader to dismiss it, and a dismissed picker is indistinguishable from a
considered decline. So offer it where there is a real choice, and let the `Next`
row carry the rest.

`Next` names the commit and then the phase, as
`/commit, then /spec-next → phase 3 (Auth)`, so the block says what to do and
which phase is next without a line of prose for either.

**The commit is not optional politeness.** Step 6 above deliberately leaves the
phase uncommitted, and §2 of this very skill refuses to build the next phase on
top of an uncommitted one — so a `Next` that names only `/spec-next` sends the
reader straight into that refusal. The two halves are four hundred lines apart,
which is exactly how they drifted.

**Step 5's offer lands in one of two shapes, and never both.** Waiting on a
verdict → the **banner** after the block, and no `Review` row. Not waiting → the
`Review` row, and no banner. Neither is a paragraph: the ban on prose after the
block is untouched, and the banner is a control the contract names
(`.claude/rules/spec-reports.md`). Step 5 renders before the commit and this
step is where its offer lands, so the two must not disagree about which shape it
takes.
