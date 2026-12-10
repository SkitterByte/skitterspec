---
name: spec-start
description: Put a spec in flight — provision its branch, move it to in-progress, refresh the tracker, then build phase 1. Commits the spec itself when that is all that is uncommitted, and refuses to touch anyone else's unfinished work. Use when the user says "/spec-start", "start this spec", or "begin implementing <spec>".
---

# /spec-start — put a spec in flight

> Stay silent while this runs — speak only to ask something you cannot answer
> yourself, or to report a failure at the moment it happens. Read
> `.claude/rules/spec-reports.md` before reporting; it defines the block this
> skill ends with.

One checkout, one spec in flight. This skill is how a spec gets there:
provision, move it to `in-progress`, refresh the tracker, then carry straight on
into `/spec-next` for phase 1 — always, in both modes, without asking. Continuing a spec afterwards is `/spec-next`;
finishing it is `/spec-complete`.

## 1. The gate — what each mode demands of the tree

**Check this first, before resolving anything or touching a file.** What the
gate demands depends on the mode, because the two modes hold work in different
places — read `mode` from `specs/.core/env.config.json` (default `worktree`).

**`worktree` mode — there is no tree gate.** The spec is built in its own
worktree, so neither another spec being in flight nor its uncommitted files are a
conflict; both are the parallelism the mode exists for. `git worktree add`
carries nothing and forks from a commit, and the one thing this run writes into
the checkout — the spec's own commit, which `spec-env up` plans for you — names
its paths on both the `add` and the `commit`, so it cannot reach a file that is
not this spec's. Work belonging to someone else is **reported and left alone**,
never a refusal. Nothing is switched here and nothing is parked.

**`checkout` mode — the workbench must be free**: on the base branch (`main`, `master`,
or the configured `baseBranch`) and clean, since the branch is built right here and
this mode holds one spec at a time. If it isn't, relay what is in flight and
stop — name the spec holding the checkout and the two ways out, then end your
turn:

- **`/spec-complete`** — it's finished; land it and free the workbench.
- **`/spec-cancel`** — it isn't wanted; record why and free the workbench.

**Never get past the gate yourself.** Do not stash, do not commit
**another spec's** work, do not switch branches for them. An uncommitted tree
and a half-built phase are each a decision someone must make deliberately — and
the cost of guessing is another spec's work moved without its author asking. A
refusal costs one command; the alternative can cost an afternoon.

**What `spec-env up` does with the tree**, in both modes — relay what it says
rather than deciding for yourself:

| What it found | `worktree` | `checkout` |
|---------------|-------------|-------------|
| clean | provisions | provisions |
| every path is this spec's | commits those paths **first**, then forks | same, then switches |
| some path is not | commits this spec's, provisions, **reports the rest** | refuses, naming them |

That is membership in an exactly-known set — the spec's own folder plus the
project's `spec.companionPaths` — and **not** a judgement about whether the
changes look important. It never decides that.

**The last row is the only real difference, and it is mechanical.**
`git switch -c` carries the working tree onto the new branch, so in
`checkout` mode a colleague's files really would be moved without them asking.
`git worktree add` carries nothing, so in `worktree` mode the same files are
simply not this run's business — and refusing over them fired on the commonest
tree this workflow produces: a second spec authored while the first is still
uncommitted. When it reports them, say how many and whose in the `Untouched` row
and **keep the verdict `✅`** — nothing went wrong.

When it plans the commit, the paths are printed above the commands, so run them
as printed; when it refuses, relay the reason and stop.

It also refuses a **clean** tree whose spec is not in the commit the worktree
would fork from — otherwise you get a branch missing the very spec it is for.

**A spec that `/spec` already landed is the HEALTHY case of that check.**
It is not the refusal. `/spec` authors in its own `--docs` worktree and its committing
verdict fast-forwards the base branch, so by the time `/spec-start` runs the
spec is already in the commit the worktree forks from and the tree is clean —
which is exactly what that check is looking for. Do not read "clean tree,
nothing to commit" as a sign something was skipped: it means the landing worked.

**And the worktree may already exist**, because `Commit & Start` keeps it. That
is a re-attach, not a clash: `spec-env up` plans the attach form rather than a
second `-b` fork, and its `then, run:` line — `spec-env bootstrap <name>`,
without `--docs` — is where the `setup` commands `--docs` deliberately skipped
finally run. So run it — the install belongs to this moment, the first at which
the tree is used for code — and report a re-attach rather than a fresh
provision.

## 2. Identify the spec

- Use the name/path argument when given.
- Otherwise use the spec **in context** (the one just created or discussed).
  Unlike `/spec-next`, that fallback is safe here: this skill starts nothing
  without the gate above passing, and a wrong guess is caught by the operator
  before any code is written.
- Locate it under `specs/` — `specs/backlog/` first, then the other buckets. A
  spec is a `<name>/` folder whose entry point is `00-overview.md`, with one
  file per phase beside it (`01-<slug>.md`, `02-…`). Legacy specs may be a bare
  `<name>.md`, or a `00-overview.md` with inline phases — handle those too.
- A spec already in `specs/in-progress/` was started before. Its worktree
  probably still exists, so this is a re-attach: say so rather than reporting a
  fresh start, and skip the housekeeping that is already done.

## 2b. Bring the review server up — from here, before anything else

**Only when the project has per-spec isolation** (`specs/.core/env.config.json`
present). Without it there is no review server and this step does not exist —
skip it in silence rather than explaining an absence.

```
skitterspec spec-env review serve --host 0.0.0.0
```

**Here is the point.** Right now this session is standing in the
**primary checkout**, and in a moment step 3 `cd`s into a worktree and stays
there. A
daemon started after that `cd` is started *by the worktree's copy of the code* —
and when `/spec-complete` removes that worktree, the daemon keeps answering on
its port and fails on every page it is asked for, for every spec. The engine
defends against that now, but the cheapest fix is to never create the situation:
start it while you are still somewhere that outlives the spec.

It is also what lets **several specs be reviewed at once**. Reviews all render
into the primary checkout's `.spec-env/reviews/`, so one server serves every
provisioned spec — including specs another agent is building in another
worktree. Starting it here means that one server belongs to the checkout none of
them can delete.

**Say nothing when it is already up.** The usual outcome is adoption — a server
is running and this changes nothing — and a line per `/spec-start` about a
daemon nobody asked about is the narration `.claude/rules/spec-reports.md`
forbids. Speak only if it could not start.

**Never fatal, never a gate.** A busy port, no network address, a refused
spawn — say it in one line and **carry on**; provisioning is not conditional on
it, and the page falls back to its `file://` URL exactly as it does today.

**`--host 0.0.0.0` is the deliberate half.** It binds the server to this
machine's network addresses so the page opens on a phone, and the engine mints a
token with that bind as its only guard. On a machine you would rather not expose,
drop the flag — the server is then reachable from this machine alone and the
render says so. On **`--plan`** this step does not run at all.

## 3. Build its branch

### `worktree` mode

**One path. There is no branching here and none should be added back.**

1. **Provision.** Run `skitterspec spec-env up <name>` — a planner, so run the
   `to provision, run:` commands it prints and confirm they succeeded.

   **Under a rolling base** (`baseBranchPattern`) `up` fetches first, and where
   the primary checkout is not on the newest release candidate the plan says
   `fork:  <base>  (the base — the primary checkout is on <old>)` and forks from
   it. Relay that line in the `Branch` row. A refusal naming
   `no branch matches <pattern>` means no release candidate is visible. Where
   it carries an `offer:` line it is the gap between release branches: relay
   it, then offer it as `.claude/rules/offered-unblocks.md` describes — its
   label and Cancel — and on the pick run
   `skitterspec spec-env base --use-fallback` and re-run `up`. With no offer it
   is usually not fetched: relay it, stop with `⏸`, and name
   `skitterspec spec-env base` (it fetches and lists) as the next step.

2. **Trust the worktree — and never stop for it.** `spec-env up` wrote the
   printed `trusted:` root into `.claude/settings.local.json`. Where that line
   says the root was already there, say nothing. Where the root is new this
   run, the file does not hot-reload in this session, so the first writes into
   the worktree may prompt: **carry on anyway**, and say so once in the
   report's `Notes`, naming `/add-dir <trusted root>` as what stops the
   prompts. Only a person can type `/add-dir`, so it is advice and never a
   step: a step that waits on it is a stop in disguise. This is not tab
   machinery: worktrees live outside the checkout, and the trust entry is what
   stops the prompt.

3. **Bootstrap it, and move into it.** The `cd` is in the command itself, and it
   **moves this session** — that is what it is for, not a side effect of it. The
   Bash working directory persists between calls, so from here on this session is
   standing in the worktree, which is what lets a bare `/spec-next` resolve the
   spec on its own:

   ```
   cd "<worktreePath>" && skitterspec spec-env bootstrap <name>
   ```

   That is the planner's `then, run:` line, with the `cd` in front. It seeds
   the gitignored files before `setup` itself — a fresh worktree has neither, so
   hooks, typechecks and tests fail until both have happened — and stops at the
   first step that fails, naming it. Relay its step lines; a non-zero exit is a
   failure to report at the moment it happens, not a reason to run the steps by
   hand.

   **The worktree steps are the engine's to run, never yours.** Seeding the
   gitignored files, the env file, `setup` and the stack all happen inside
   `skitterspec spec-env bootstrap <name>` — one call that names no file. Do not
   reconstruct them as shell: they used to be printed that way, an agent's copy was
   never faithful, and a project's secrets hook refused every rewrite that named a
   `.env` path. `bootstrap --plan` says what it would do, for reading only.

   **Then confirm the move landed — never assume it.** Ask for a positive signal
   rather than reading silence as success (`.claude/rules/negative-checks.md`
   rule 1): run `skitterspec spec-env resolve` with **no argument** and read the
   `spec:` line it prints.

   ```
   skitterspec spec-env resolve        # must name this spec
   ```

   Three states, not two. It names this spec → carry on. It names something else,
   or resolves nothing → **the `cd` did not take**. Say so plainly and end at
   step 6's **stop without building**, printing the path so the operator can open
   a session there themselves; do not build a phase from a session whose location
   you could not confirm. A failed `cd` leaves you in the primary checkout on the
   base branch, where a phase's worth of code looks entirely normal at the time.

4. **Housekeep with `git -C <worktreePath>`** — step 4 below, against the
   worktree.

   **Keep the `-C` prefix**, even though the session is inside the worktree now
   and a bare `git` would usually do the same thing. It is immune to the one
   failure this sequence can have — a `cd` that silently did not take — where a
   bare `git` would instead write the spec's move into the primary checkout on
   the base branch. It costs nothing and removes a whole failure mode, so do not
   tidy it away.

5. **Print the worktree path**, then carry on to step 6. It builds phase 1,
   and nothing is asked on the way.

**The session moves into the worktree, and nothing opens a window.** Those are
two different claims and both are load-bearing. The move is real, and the `cd` in
step 3 is its whole mechanism — no tool call, because an approval prompt is
unusable on a phone and leaves the session stuck. Nothing is *spawned*: no new
terminal, no tab, no editor sent anywhere, because that machinery had nothing
left to do and was removed deliberately.

**Do not move the branch into this checkout**, and do not ask the operator to.
`/spec-live` is for testing a finished-enough spec on the already-running dev
server; it is not how work gets started.

**`/spec-next`'s refusal is unchanged by this.** Its rule 2 — "the worktree you
are standing in" — is what answers afterwards, and step 3 is what puts the session
there; nothing about rules 1 to 3 is loosened, and it must stay that way, because
the refusal exists so the wrong branch is never built. What changed is where the
session stands, not how weakly the rules read: a bare `/spec-next` typed from
somewhere that is neither a worktree nor a live checkout still refuses exactly as
it did. `--worktree <path>` survives untouched beside it — it answers before those
rules and cannot be reached by guessing.

**And the `cd` is a convenience, not the only thing holding this together.**
`/spec-next`'s **rule 4** asks the engine for the sole provisioned spec, so a
bare `/spec-next` resolves this spec from anywhere in the repo — after a
`/clear`, from a new tab, tomorrow morning. That is what lets a run that
stopped — a failed `cd`, red tests, a closed terminal — be picked up with a
bare `/spec-next` from anywhere. Do not delete rule 4 as redundant with the `cd`: the `cd` is session state,
and rule 4 is what is left once it is gone.

### `checkout` mode

Run `skitterspec spec-env up <name>` and the single `git switch` it prints.
There is no worktree, no bootstrap and no hand-off — the checkout is already the
workbench. Its planner enforces the same gate from the engine side, so relay any
refusal and stop.

## 3b. Tell the hub this session works it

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

## 4. Move the spec into development

**Do this before you report anything**, so no path can end with a provisioned
worktree and a spec still reading `Ready` in `specs/backlog/`. In `worktree` mode
run it against the worktree with `git -C <worktreePath>`; in `checkout` mode the
branch is already here.

- `git mv "<specsDir>/backlog/<name>" "<specsDir>/in-progress/<name>"` if it
  isn't there already (`mkdir -p <specsDir>/in-progress` first). Use `git mv`
  to keep history. `<specsDir>` is the spec's own specs folder: the `specs dir:` line `skitterspec spec-env resolve <name>` prints, or `specs` when it prints none (a project without `specs/.core/products.json`).

<!-- seam:spec-status-owner -->

- Set the **Status** header: `> **Status:** In Progress — Phase 1 (started <YYYY-MM-DD>)`.
- Set **Developer** if it is still `—` (`git config user.name`).

<!-- seam:spec-tracker-assign -->

- Append a **State log** row: `| <YYYY-MM-DD> | In Progress | in-progress | <git user.name> |`.

<!-- seam:spec-tracker-start -->

- **Commit it.** One commit, the spec's own — it records the in-progress state on
  the branch, and sweeps up everything above so the worktree is clean when you
  hand it over.

**Publishing that branch is yours to do, and nothing here does it for you.**
Whenever you want the work somewhere other than this machine:

```
git -C <worktreePath> push -u origin <branch>
```

Print it if it is useful; never run it. This skill once pushed here, justified as
recording the state "for everyone" and firing the tracker's automation — and
neither half survives reading. The automation needs `{identifier}` in
`branch.pattern` (see `env.config.md`) to put an issue id in the branch name, and
the shipped default carries none, so the tracker has nothing to match. Nor was it
an invariant: `/spec-bug` provisions a worktree the same way and has never
pushed, and `/spec-hotfix` forbids it outright. This was the odd one out.

**It also kept a guard from ever firing.** `refuseTeardownIfUnpushed` blocks
teardown on commits that are unpushed and unlanded — which described no branch at
all while this skill published every one of them at provisioning. It can fire now,
and the place it does is `/spec-cancel`, where the work really is about to be
destroyed: that skill relays the refusal and offers both ways out. Nothing to do
here beyond knowing it is no longer dead code.

A spec ideally arrives `Ready` from `/spec`; a `Draft` works too — sanity-check
it is well-formed first. Where the spec keeps no `Status:` header (the tracker
owns its status), a non-empty **Open questions** section is what marks a Draft.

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


## 4b. Note a missing gating decision (only if configured)

**Only when `specs/.core/gating.config.json` exists.** Run
`skitterspec gating check <name>` and, if it names this spec, mention it **once**
before phase 1 starts — the cheapest moment to decide is before any code exists.

**This check is advisory.** It reports; it never refuses, and nothing below is
conditional on it. A spec written before the project adopted gating has no header
and is not broken — turning this into a gate would accuse the very specs the
feature was designed not to disturb.

## 4c. Ask the spec's epic (only for an epic member)

Run `skitterspec epic check <name> --json`. It answers for every spec: one in no
epic, or with nothing in its way, comes back with no warnings and
`blocked: false` — the usual case, so say nothing then. Otherwise:

- **`warnings`** — another member of the same epic is in flight on the same
  files, or a wait whose landing cannot be read. Relay each **once**, before
  phase 1 starts, and **carry on**. `Area:` is what a spec says it will touch,
  not what it does, so a clash is a reason to look rather than proof two specs
  collide.
- **`blocked: true`** — the spec's start waits on something not yet on the
  base branch. Relay the `reason`, then, **only where `offer` is present**, put
  its `label` and Cancel to the operator as `.claude/rules/offered-unblocks.md`
  describes, spending it with `skitterspec epic check <name> --offered` as you
  raise it. The offer runs `skitterspec epic bypass <name>`, which records the
  choice in the spec's Changelog, and step 6 goes ahead. Cancel ends at step
  6's **stop without building** — the worktree stays provisioned, which is
  cheap, and phase 1 is not built.

**This check warns and never refuses.** The operator may know a wait does not
matter for this spec, and the bypass is that knowledge on the record.
`/spec-next` asks again for each phase, because a phase can wait on something
the start does not.

## 5. Bring the spec's dev servers up — confirm before heavy steps

**Only when the project configures host dev servers** (`env.config.json` → a
non-empty `dev` array). Show what will start — the commands and the ports —
and get a yes; on **`--plan`**, print it and stop. On
confirmation run `skitterspec spec-env dev up <name>`. With none configured this
is a clean no-op.

They serve the spec on its own port block. To try it at your normal
`localhost` URL instead, the **user** types **`/spec-live <name>`**
(`/spec-live off` hands the checkout back). Never invoke it yourself.

## 6. Build phase 1

**An epic has no phase 1.** `spec-env up` gives it a documents-only tree (no
`setup`) whether or not `--docs` was passed, because its work is its
members'. Skip this step and step 5, and end with the block — but first ask
what the epic needs started:

```
skitterspec epic status <name> --json
```

Its `rows` carry each member's next action, and its `page` the epic page's
tiers. Two things go in the block, both copied from it rather than composed:

- **`Next`** names the first members to start — one `/spec-start <member>`
  for each row whose `next.verb` is `start`, **in a new tab each**, and only as
  many as there are free lanes (`freeLanes`; all of them when it is null). A
  start qualified `no free lane` or `clashes with …` is not offered here. None
  ready is a true answer: say what the first wave waits on.
- **`Review`** carries the epic page's stack — `local`, `network`, `remote`,
  as `page.tiers` gives them — or, where `page.off`, the command that starts
  the server. It is a page to come back to, not one to answer: nothing waits
  on it, so it is the row and never the banner.

**This tab is the epic's from here.** The members are built in tabs of their
own; this one is where the operator comes back to see what each needs. On a
phone the in-app browser has to close to switch tabs, so the page link must be
one command away rather than scrolled past: **`/spec-epic`** re-shows the table and
the page, and the block names it.

**Otherwise carry straight on into `/spec-next`, in this session — always.**
Both modes, both run modes, and whether the operator typed `/spec-start` or
pressed `Commit & Start`. It marks phase 1 started, refreshes the mirror again,
builds it with tests and reports. Do not ask "build phase 1 now?". Do not stop
and ask the operator to run it either: they asked to start the spec, and
starting it is building it.

- **`worktree` mode** — carry on into a bare **`/spec-next`**. Bare is right: step 3 left the
  session standing in the worktree, so its rule 2 resolves this spec with
  nothing passed and nothing guessed.
- **`checkout` mode** — the same: the branch is already here.

**Run flags pass straight through.** `--auto`, `--supervised` and
`--then pause|push|pr` go to `/spec-next` as typed, which resolves the run
(flag > the spec's `Run:` header > `auto` in `env.config.json`). They decide
whether the build stops on each phase's page. They never decide whether
phase 1 is built.

**This step used to ask, in `worktree` mode.** The question dates from when the
session could not move into the worktree and had to hand off; it outlived that
by arguing that provisioning's yes should not buy a build. It was removed on
purpose: nobody types `/spec-start` to get a worktree and stop. Do not add it
back, and do not add a flag that brings it back. **`--plan`** is the opt-out,
and it stops before anything is provisioned — this step does not run at all.

### Stop without building

Three cases end here instead, and only these:

- **The `cd` did not take** (step 3's confirm). Building from a session whose
  location is unconfirmed can put a phase on the base branch.
- **The operator cancelled an epic-wait bypass** (step 4c).
- **An epic**, above: it has no phase 1.

Each ends with the block in step 7. For the first two, `Why` says which it was,
`Worktree` carries the path, and `Next` is `/spec-next` — rule 4 resolves the
spec from anywhere, so nothing has to be reopened or handed over.

**`--worktree <path>` is still there, and is still not a way around the refusal.**
It builds a spec the session is *not* standing in, which after step 3 is the
exception rather than the normal path. Reach for it in exactly two cases: the
confirm in step 3 reported the `cd` did not take and the operator asks for the
build anyway, or you deliberately mean to build some other spec's phase from
here. A path someone typed is not a path
anything guessed, which is why it was never a loosening of the refusal and still
is not.

## 7. Report

**When step 6 carried on into `/spec-next`, emit no block here.** That skill ends
with its own, and its `Branch` and `Spec` fields already carry everything this
one would say. Two blocks for one run is the noise the contract exists to
remove — this section is for the run that did not build: `--plan`, a refusal,
an epic, or step 6's **stop without building**.

End with the block defined in `.claude/rules/spec-reports.md`. That file carries
the shape; this section carries only what is specific here.

**Verdicts**

- `✅` — an epic is provisioned and its members are named. Every other `✅` run
  carried on into `/spec-next` and emits no block here.
- `⚠️` — provisioned and `in-progress`, but phase 1 was not built: the `cd`
  could not be confirmed, or an epic-wait bypass was cancelled. `Why` says
  which.
- `❌` — provisioning failed part-way and left something behind. Say what, and
  where.
- `⏸` — the gate refused: in `checkout` mode a dirty tree or someone else's
  unfinished work, in either mode a spec whose own files are not in the commit
  the worktree would fork from. Nothing changed. Another spec's uncommitted work
  is **not** on this list in `worktree` mode — it is an `Untouched` row on a
  `✅`.

**Fields:** `Tracker` · `Branch` · `Spec` · `Worktree` · `Untouched` · `Review` · `Follow-ups` · `Next`

`Worktree` carries the path, because the operator's next command depends on
knowing it. `Next` is `/spec-next`. A `⚠️` adds the `Why` row
`.claude/rules/spec-reports.md` defines.

**An epic is the one exception, both ways.** `Review` appears only for an epic,
carrying its page's stack, and its `Next` is the members to start in new tabs
— with `/spec-epic` to bring the table and the page back (step 6).

`Untouched` appears only when `spec-env up` reported uncommitted work that was
not this spec's — say how much and whose, and **keep the verdict `✅`**. Nothing
went wrong: a worktree carries nothing, so that work was never in play.

On **`--plan`** nothing was provisioned, so the verdict is `⏸` and `Built`
carries the plan rather than a claim about the repo.

## Opt-outs

- **`--plan`** — print the provisioning and dev-server plan, change nothing.
- **`--no-worktree`** — skip provisioning and build on the current branch. Warn
  that the work lands wherever you are (usually the base branch); reserve it for
  a trivial change or an explicit request.

There is no `--here`. It existed to ask for the branch in the checkout you are
standing in — and in `checkout` mode that is already what happens, while in
`worktree` mode `--no-worktree` is the way to say it.

## Why this skill links nothing, but does mirror what it changes

This skill creates no spec and mints no issue, so it has **nothing to link** —
the intake and picker steps belong to `/spec`, `/spec-bug` and `/spec-hotfix`.

It does push, though, and that is step 4's seam. The state change it makes — the
spec moving to `in-progress` with a developer stamped on it — is mirrored by the
skill that makes it, exactly as `/spec-complete`, `/spec-cancel` and
`/spec-review` mirror theirs. It was once reasoned that the refresh `/spec-next`
runs would cover it, so a push here would send the same thing twice one commit
apart. But the two are not duplicates: this one carries the spec's workflow
state, and the one `/spec-next` runs carries phase 1 starting. And where this
run stops without building (step 6), `/spec-next` can be hours away, and the
issue would sit in its old state with nobody assigned meanwhile.

The **assignment** seam just above it is still not a push, and does not need to
be. This is the one moment in the lifecycle where "who is building this" is
actually decided — the branch is being provisioned for someone, and that someone
is at the keyboard. It stamps the spec file and stops there, so it costs no
tracker call and rides out on the push below like every other field. Deferring
the stamp to `/spec-next` would be worse than untidy: a run that stops without
building leaves the two separated by hours, and a spec in flight with nobody
named on it is exactly the gap assignment exists to close.
