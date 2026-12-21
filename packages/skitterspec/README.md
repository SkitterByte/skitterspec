# @skitterbyte/skitterspec

> **Docs:** [skitterbyte.github.io/skitterspec](https://skitterbyte.github.io/skitterspec/) · [review](https://skitterbyte.github.io/skitterspec/review.html) · [runbook](https://skitterbyte.github.io/skitterspec/runbook.html) · [hub](https://skitterbyte.github.io/skitterspec/hub.html) · [command reference](https://skitterbyte.github.io/skitterspec/reference.html)

Spec-driven development for [Claude Code](https://claude.com/claude-code) — a
**tracker-free** filesystem workflow. The everyday loop is five verbs:

```
/spec  →  /spec-start  →  /spec-next  →  /commit  →  /spec-complete
 plan      build it     test it live      save it     finish + land
                          ↳ /spec-diff — read what the phase changed
```

On a PR-based project (`land.strategy: "pr"`) the end of the loop is
`/spec-pr` → merge on the host → `/spec-complete`: `/spec-pr` opens a draft PR
mid-spec and readies it once every phase is done, and `/spec-complete` runs
once, after the merge. See [Trunk or PR?](#trunk-or-pr).

Ships per-spec **isolation** — a git worktree per in-progress spec and host
dev servers on reserved ports — and everything below.

<!-- commands:start -->
| | |
|---|---|
| `/spec` | Grill to a shared understanding, then write a groomed spec |
| `/spec-bug` | Reproduce with a failing test, then drive it red→green |
| `/spec-hotfix` | Fix the released version: fork from a tag, land by tag + cherry-pick |
| `/spec-incident` | Capture a live outage as a record written during it, fixes linked |
| `/no-spec` | Work that genuinely has no spec — on its own branch all the same |
| `/spec-review` | Re-validate a spec against the code; refresh what drifted |
| `/spec-start` | Put a spec in flight — provision its branch, then build phase 1 |
| `/spec-next` | Build the next phase of the spec in flight |
| `/spec-diff` | Read what a phase changed, on a page you can mark up |
| `/spec-reviewed` | Pick up a verdict pressed when nothing was waiting for it |
| `/spec-epic-next` | Name the epic member that can start now, to start in a new tab |
| `/spec-resume` | Go back into a spec in flight, by name or ticket, and act on a message |
| `/spec-park` | Record what a spec in flight is waiting on: a deploy, a release, a soak |
| `/spec-report-issue` | Report a skitterspec bug or feature request upstream, through a form you submit |
| `/spec-land` | Land the branch mid-spec, without finishing it |
| `/spec-pr` | Push the branch as a draft PR mid-spec, or a ready PR once every phase is done |
| `/spec-complete` | Verify, land, tear down — in PR mode, after the merge |
| `/spec-cancel` | Record why, stamp the header, tear down |
| `/spec-tada` | A ta-da list: what you did today, by project and by spec, plus a standup |
| `/spec-todo` | Where you left off on your last working day, what is open and what is waiting on you |
| `/spec-idea` | Capture an idea without specing it — in the tracker or `specs/ideas.md` — and list or drop the ones waiting |
| `/spec-init` | Bootstrap or repair the workflow in a project |
| `/spec-live` | Check one spec out in the primary checkout, so your running server reloads it |
| `/spec-ide` | Open a spec's worktree in your IDE — per run, per project, everywhere, or detected |
| `/spec-tab` | Name this session's tab, or hand it back to its default title — yours to run, never Claude's |
| `/allow-base` | Allow writes on the base branch for this session — yours to run, never Claude's |
| `/allow-project` | Let this session work on another skitterspec project — yours to run, never Claude's |
| `/spec-auto` | Switch a spec between autonomous and supervised, mid-run included; `--always` makes it your default here — yours to run, never Claude's |
| `/spec-settings` | See and change settings without leaving Claude Code; bare lists them all with help, and secrets are never shown or set — yours to run, never Claude's |
| `/spec-commands` | Every slash command, skill and CLI verb here, with what it does and how to run it — Claude may run this one too, since it changes nothing |
| `/spec-skip` | Move on from a phase without a verdict, reason recorded — yours to run, never Claude's |
| `/spec-epic` | What every member of an epic needs next, in which tab, and the epic page |
| `/spec-board` | Every spec in flight across your projects: Needs you, Running, Waiting, Done today |
| `/spec-hub` | The links to the hub: one page for every project on this machine, at an address that survives a restart |
<!-- commands:end -->

The last eight are **slash commands** rather than skills: each pre-executes one
`skitterspec` verb and relays it. Only you can run them, except `/spec-ide`,
which Claude may run when you ask because opening an editor changes nothing.

```sh
npx @skitterbyte/skitterspec init
```

This installs the skills + rules into `.claude/`, scaffolds `specs/`, and patches
`CLAUDE.md`. See `.claude/rules/spec-planning.md` after install to set your
project's typecheck/test/lint commands.

### Just you, on a shared repo — `init --local`

When you are the only one on a team using skitterspec, keep it to yourself:

```sh
npm i -g @skitterbyte/skitterspec     # or your provider's package
skitterspec init --local
```

The skills, commands, rules and hooks are installed exactly as above but kept
out of git — each path is listed in `.git/info/exclude`, the hooks go in
`.claude/settings.local.json`, and the workflow block goes in `CLAUDE.local.md`.
Only `specs/` is committed, so specs still travel with branches and PRs. Each
spec worktree gets the install seeded in from your checkout, and `update`
remembers the mode. On a repo where skitterspec is already committed, `--local`
converts it in place: the files stay on disk, their removal is staged for you
to commit, and nothing touches `package.json`.

**Never for a team.** The hooks and rules are policy a team shares; `--local`
takes them away from everyone else.

Skills and commands call the CLI through whatever is installed — `pnpm exec`,
`npx --no-install`, `yarn`, or the bare binary from a global install — and
never fetch an unscoped package from npm.

## Upgrading

```sh
npx @skitterbyte/skitterspec update
```

`update` refreshes the files it manages (skills, rules, `specs/.core` docs) and
**keeps anything you edited**. A file it kept is listed under
`customized (kept)` with the change it declined summarised as `+added −removed`:

```
customized (kept):
  .claude/rules/spec-planning.md  +34 −13
```

Add `--diff` to see those changes as a unified diff before deciding whether to
re-apply your edits on top, or `--force` to take the package version and lose
them. Your `specs/` content and live `.core` config are never touched.

## The base, and a provider beside it

This package is the base: the filesystem workflow, with no tracker. Ticketing
sync comes from a **provider installed alongside it**, never instead of it. The
provider carries its tracker's sync, and this package answers the
`skitterspec` command the skills run.

| Install | You get |
|---------|---------|
| `@skitterbyte/skitterspec` | The base filesystem workflow. No tracker. |
| `@skitterbyte/skitterspec` + `@skitterbyte/skitterspec-github` | The base **plus** one-way GitHub Issues + Projects sync. |
| `@skitterbyte/skitterspec` + `@skitterbyte/skitterspec-azure-boards` | The base **plus** one-way Azure Boards sync. |

Use one provider per project, and update it together with the base. Several
providers can be installed globally side by side:

```
npm i -g @skitterbyte/skitterspec @skitterbyte/skitterspec-github @skitterbyte/skitterspec-azure-boards
```

Moving an existing install over is step by step in `MIGRATION.md`, *Providers
drop the `skitterspec` bin*.

## Trunk or PR?

`land.strategy` in `specs/.core/env.config.json` decides how a finished branch
reaches your base branch (`main`, `master`, or a release branch matched by
`baseBranchPattern`):

| | Trunk (`"ff"`, the default) | PR (`"pr"`) |
|---|---|---|
| Mid-spec, to run it in CI | `/spec-land` — rebase + fast-forward the base | `/spec-pr` — push, open or update a **draft** PR |
| Every phase done | `/spec-complete` lands, re-tests, tears down | `/spec-pr` runs the disposition pass and readies the PR |
| After that | done | merge on the host, then `/spec-complete`: catch the base up, `afterLand`, tear down |

In PR mode `/spec-complete` refuses before the merge and names the PR. It
recognises a squash or rebase merge by asking the host whether the PR merged
at this commit, not by ancestry alone. A team that lands some features by PR
and some directly passes `--strategy pr` (or `--strategy ff`) per spec.

A branch `/spec-live` refuses because it changes migrations is pointed at the
route `live.refusedReach` names — `worktree`, `pr` or `live-confirm` — and
`/spec-live off` hands the root checkout back, whatever the base is called.

## Testing UI/API worktrees — `spec-env dev up`

When your app runs from the root checkout on `localhost`, a worktree's changes are
unreachable there. `/spec-live <name>` is the way to try one at the URL you
always use: it checks the branch out under your running dev server. To run a
spec on its own ports instead, add a `dev` block to `specs/.core/env.config.json`
listing your host dev servers (each `{ name, command, portVar, health?,
frontPort? }`); `/spec-start` starts them on the spec's reserved ports, and
`skitterspec spec-env dev up <name>` starts them again later. See
`specs/.core/env.config.md` for the `dev` and `live` config.

## Reading the diff — `/spec-diff`

A phase is built in its own worktree, so `git diff` in your terminal answers
about the base branch — and a 350-line diff read as terminal text is scrolling,
not review. **`/spec-diff`** collects the worktree's changes with `git -C` and
writes a self-contained HTML page: whole-file context that folds away, a file
tree, new files included. Open it locally, or on a phone over your LAN or tailnet.

The page lands in `.spec-env/reviews/<spec>.html`, which is gitignored — so
reviewing a branch leaves no change in the branch you are reviewing. **The diff never passes through the model**, so it costs no context tokens however large it
is; the optional *written* review (a short read plus `flag`/`confirm`/`good`
notes) is the part that costs, and it is offered rather than assumed.

### The page takes a verdict back, and the phase waits for it

Reading is half of it. The page also takes marks — tick `✓ accept` per file as
you read, write a note against a line or a whole file, answer the questions a
written review asked — and then **ends in a decision**:

| Button | Does |
|--------|------|
| `✓ Commit` | commits the phase, and stops |
| `✓ Commit & Continue` | commits, then builds the next phase — and stops there |
| `✓ Commit & Start` | on a freshly written spec: commits it and puts it in flight. The `commit && /spec-start` you would otherwise type |
| `↺ Request changes` | sends your notes straight back to be worked |
| `… Discuss first` | reports what you wrote and asks what's up |

The last one appears only on a spec's own page — a spec with no phase in flight
has nothing to continue — and `▶ Put it live` sits above them all, which is not
a verdict: it commits the phase, checks the branch out where your dev server can
see it, and hands you back the same page. It clears no gate.

**`/spec-next` ends a phase by rendering the page and then watching for that press**,
so the button is what carries the work on — there is no command to
remember. A press on a page the engine served reaches it directly; a `file://`
page has no server to talk to, so it copies the pass and you paste it.

**A verdict sent when nothing was watching is not lost.** Type
**`/spec-reviewed`** to pick it up — bare when one is waiting, or
`/spec-reviewed 324199` to name one exactly, which matters only when two are.
It is the only path the harness itself enforces: the model cannot run it, so a
pass picked up that way is only ever picked up because a person asked.

Fixes come back as **resolutions**, so the next render shows each note struck
through with a one-line account of what changed — you verify the fix rather than
trusting it. An accept remembers the file's content, so it lapses by itself when
that file changes again, announced rather than silent.
**The marks are information, never a gate**:
nothing counts them, and the verdict is the one thing you choose, once.

### Or let it run start to finish

`/spec-start <name> --auto` (or `> **Run:** auto` on the spec, or
`auto.default: "auto"` in `env.config.json`) builds every phase without waiting
for a verdict. Each phase is committed and its page kept as a read-only
snapshot, listed as they land on the run index at `<spec>/run`. The run stops
and waits for you on red tests after `auto.maxFixAttempts` tries, a
`Blocked on:` line, steps only a person can do, or a decision the spec left
open; `Commit & Continue` on that page resumes it. It ends as `auto.then` or
`--then` says:

- **`pause`**: one final page with every phase's follow-ups and notes above the
  whole-branch diff, offering `Complete`, `Push branch` and `Open PR`
- **`push`**: push the branch, spec still in flight
- **`pr`**: `/spec-pr`'s ready path, with each phase's commit in the PR body;
  `/spec-complete` follows the host's merge

Naming `push` or `pr` is the push consent for that run. A push notification
says when it finished or stopped, and a `PreCompact` hook records how often the
context compacted. `--supervised` on any command turns it back off.

**Every page carries its report.** Supervised or not, the table a phase ends
with in the terminal (Built, Tests, Notes, Follow-ups) is on that phase's page
too.

### A phase that ended owes an answer

The **gate** is armed when a phase ends and its page is rendered, and exactly two
things clear it: a committing verdict, or
`skitterspec spec-env review skip "<reason>"`. While it is armed `/spec-next`
refuses to build the next phase, and — where the hook is installed —
`git commit` refuses in that worktree. Mid-phase renders arm nothing, every
cannot-tell exits 0 and says nothing, and `review.required: false` turns it off
for a project. The exit is always one command, and one of them is *"I am moving
on"* with the reason on the record.

### Where the page can be read

Every render prints one line per surface, labelled, so you pick the one that
reaches you rather than the engine guessing:

```
local:   http://127.0.0.1:7760/7e9e123e7540/feat-orders
network: http://192.168.0.136:7760/7e9e123e7540/feat-orders
remote:  http://100.126.111.34:7760/7e9e123e7540/feat-orders (tailnet)
live:    off — /spec-live to put it live
```

Each line is labelled by what the address is: `local` is this machine,
`network` your LAN, `remote` your tailnet. They are three doors into one room —
the same server, the same waiting verdict — so one wait covers them all. On a
machine with no tailnet address the `remote` line says so. The `live:` line is the other way to judge a
change: whether it is also **running**, and the page has a button to put it
there.

The random-looking segment in the URL is a **serve token** — 48 bits minted per
server, and the only thing deciding who can POST a verdict at all. That, and why
`/spec-reviewed` is user-only, are written up in
`.claude/rules/spec-reports.md` and `.claude/rules/spec-planning.md`, which
`init` installs into your project.

### The `review.*` config keys

All optional, in `specs/.core/env.config.json`:

| Key | Default | Does |
|-----|---------|------|
| `review.serve` | `"always"` | whether a render stands the local server up. `"never"` gives you a `file://` page, whose buttons copy a command instead of sending |
| `review.allowNetwork` | `true` | whether that server binds every interface, so the page opens on your phone and over your tailnet |
| `review.viaHub` | `true` | whether a printed review stack opens the hub on the spec (starting the hub when it is down); `false` prints the review server's own links |
| `review.required` | `true` | whether a finished phase owes a verdict |
| `review.commitWith` | `"/commit"` | the skill a committing verdict hands off to |
| `review.projectName` | `""` | the name generated pages carry in their tab and above their heading. Empty means the project folder's name |
| `review.reader` | `"detect"` | where you are reading — `local`, `remote`, or detect it |
| `review.servePort` | derived | the port, normally derived from the repo's path |
| `review.reviewers` | `[]` | external code reviewers whose findings render as checks. Empty by default — adding one sends the worktree's diff to whatever the command talks to |

Autonomous runs read three more keys, also optional:

| Key | Default | Does |
|-----|---------|------|
| `auto.default` | `"supervised"` | `"auto"` builds every phase to the end; a spec's `Run:` header and `--auto` / `--supervised` override it |
| `auto.then` | `"pause"` | how an autonomous run ends: `"pause"`, `"push"` or `"pr"`. `--then` overrides it |
| `auto.maxFixAttempts` | `3` | tries at a red phase before the run stops and waits |

**`review.reviewers` is a seam, not a vendor.** An entry is either
`{ "use": "<adapter>" }` for one skitterspec bundles, or
`{ "name": "…", "command": "…", "format": "rdjsonl" }` for anything that prints
[rdjsonl](https://github.com/reviewdog/reviewdog) — most linters already do, so
an adapter is a twenty-line script. Findings arrive as **checks**, which never
block a committing verdict; reply to one on the page and the reply is a
**comment**, which does, because now a person asked. A reviewer that could not
run is reported as `did not run: <why>` rather than passing as clean. See
`specs/.core/env.config.md` for the full field reference and the privacy note.

`/spec-next` writes the page at the end of every phase. Nothing about it depends
on where your shell is.

## One ending, every skill — `.claude/rules/spec-reports.md`

Every skill finishes with the same block, and says nothing while it runs beyond
a question it cannot answer itself or a failure at the moment it happens:

✅ **Phase 2 built** — `feat-orders`, 2 of 4

| | |
|---|---|
| **Branch** | `spec/feat-orders` · 3 commits, clean |
| **Built** | POST /orders handler, orders schema |
| **Tests** | 128 passed · npm test |
| **Review** | 7 files, +212 −18 · **local** [http://127.0.0.1:7760/…](http://127.0.0.1:7760/…) · **network** [http://192.168.0.136:7760/…](http://192.168.0.136:7760/…) · **remote** [http://100.126.111.34:7760/…](http://100.126.111.34:7760/…) (tailnet) |
| **Follow-ups** | none |
| **Next** | `/spec-next` → phase 3 (Auth) |

Four verdicts, and the last two are different facts about your repo: `✅` done ·
`⚠️` done with caveats · `❌` failed part-way, so there is a mess to clear ·
`⏸` refused before acting, so nothing changed.
**A refusal emits the block too**, so "nothing happened" is a reported outcome
rather than an absent one.

Fields come from a fixed vocabulary in a fixed order, and a skill emits only the
ones it declares — `Next` is last because it is the only row you act on. (A `Tracker` row leads the
table once a ticketing provider is installed; the base has none, so it never
appears.)
`Follow-ups` is always there: a recorded `none` is a decision where a missing
line is an oversight. The block covers **that run only** — what else is in
flight is a different question, and answering it here leaves you unable to tell
what followed from the run you just watched.

## Production hotfixes — `/spec-hotfix`

When prod is on a tagged release, a fix must be built on **that** version, not the base branch. `/spec-hotfix <tag> <name>` forks a worktree from the tag, then works
test-first like `/spec-bug`. `/spec-complete` lands it by patch-bumping the tag
and tagging the branch (your CI/CD deploys the tag — you push it) and
cherry-picking the fix onto the base branch; `--also <tag>` patches extra release lines
(test/demo). Hotfixes refuse `/spec-live` (their old-tag branch could break the
running instance) — try them on their own ports with
`skitterspec spec-env dev up <name>`. Tune the `hotfix` block in
`specs/.core/env.config.md`.

## v3 — slimmer surface

**3.0** folds provisioning into `/spec-go`, teardown into
`/spec-complete`·`/spec-cancel`, and grooming into `/spec` — removing the
`/spec-env`, `/spec-env-down`, and `/spec-ready` skills (the `skitterspec
spec-env` CLI engine stays). It adds the `dev` config block, and a connect
command since retired in favour of `/spec-live`. See [MIGRATION.md](../../MIGRATION.md).

## v2 — Linear removed from the base

`@skitterbyte/skitterspec` **2.0** is tracker-free: the Linear sync skills, the
`spec-sync` CLI, and the `linear.config.*` templates moved to
`@skitterbyte/skitterspec-linear`. If you used Linear sync on v1, see
[MIGRATION.md](../../MIGRATION.md) — switching is one install + re-`init`.

## How it's built

This distribution is composed from the private workspace packages by
`scripts/build-dist.js`: the base fills the shared skills' provider seams with
nothing, so it's self-contained and depends only on
[`prompts`](https://www.npmjs.com/package/prompts) (for interactive `init`).

MIT © Reuben Greaves
