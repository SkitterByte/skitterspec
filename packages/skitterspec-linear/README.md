# @skitterbyte/skitterspec-linear

> **Docs:** [skitterbyte.github.io/skitterspec/linear.html](https://skitterbyte.github.io/skitterspec/linear.html) — setup, end to end · [the base workflow](https://skitterbyte.github.io/skitterspec/) · [runbook](https://skitterbyte.github.io/skitterspec/runbook.html) · [command reference](https://skitterbyte.github.io/skitterspec/reference.html)

Spec-driven development for [Claude Code](https://claude.com/claude-code), **with one-way Linear sync**. A strict **superset** of
[`@skitterbyte/skitterspec`](https://www.npmjs.com/package/@skitterbyte/skitterspec):
everything in the base filesystem workflow, plus one-way sync from a spec up to
its linked Linear issue — the repo is canonical, Linear is a generated mirror.

```sh
npx @skitterbyte/skitterspec-linear init
```

Install this provider **and** the base, `@skitterbyte/skitterspec`, and
update the two together: the provider carries the sync, and the base answers the
`skitterspec` command the skills run. Use one provider per project; several
can be installed globally side by side — see `MIGRATION.md`,
*Providers drop the `skitterspec` bin*.

## Quick start

Get sync working in four steps (the scaffolded `specs/.core/SETUP.md` is the
fuller guide):

1. **Install** into your repo:

   ```sh
   npx @skitterbyte/skitterspec-linear init
   ```

2. **Connect the Linear MCP server** (once per machine) — the skills talk to
   Linear over MCP, so this is the prerequisite people miss:

   ```sh
   claude mcp add --transport http linear https://mcp.linear.app/mcp
   ```

   Then, in Claude Code, run `/mcp` → select **linear** → **Authenticate** (a
   browser opens; pick your workspace). A freshly added server only shows up after
   Claude Code restarts — relaunch with `claude --continue` if you don't see it.
   Verify with `claude mcp list` (want `linear … ✓`).

3. **Configure** — copy the scaffolded example and fill in your team id (ask
   Claude "list my Linear teams" once connected to get it):

   ```jsonc
   // specs/.core/linear.config.json
   { "linear": { "teamId": "<your-team-uuid>" } }
   ```

   That file is the opt-in gate — until it exists, everything below is inert and
   the package behaves exactly like the base.

4. **Link and push** — `/spec` creates a linked Linear issue (a sub-issue per
   phase) and stamps the id; then `/spec-push` publishes the spec up and
   `/spec-status` reports what would push. Sync is **one-way**: the repo is the
   source of truth and Linear is a generated mirror.

## Upgrading

```sh
npx @skitterbyte/skitterspec-linear update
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

## Everything it ships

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
| `/spec-push` | Repo → Linear, one-way |
| `/spec-status` | Read-only report: what would push, and any edited description |
| `/spec-list` | What the tracker holds, with each spec's folder name |
| `/spec-claim` | Take a spec, hand it back, or hand it to a teammate |
| `/spec-sync` | The `spec-sync` engine, for CI and local runs |
| `/spec-linear-setup` | Connect this repo to a Linear team |
<!-- commands:end -->

**The whole base workflow is here**: every base skill, rule and command is
installed by this package. The `skitterspec` command they run comes from
`@skitterbyte/skitterspec`, so install that **alongside** this provider, never
this provider alone. The base README documents the review loop, the gate and
the `review.*` keys; everything below is what the Linear half adds on top.

## What the superset adds

On top of the base skills (`/spec`, `/spec-start`, `/spec-next`, isolation, …):

- **`/spec-status`** — read-only report: what the next push would create /
  update, a description someone edited in Linear since the last push, and any
  phase whose status signals disagree (see **Phase status** below). It never
  reads a ticket's state back. Changes nothing.
- **`/spec-push`** — repo → Linear, one-way. Diffs the spec against a committed
  last-pushed snapshot and applies only what changed (issue description + state,
  phase sub-issues), stamping the returned ids back into the spec.
- **`spec-sync` CLI** (`skitterspec-linear spec-sync …`) — the deterministic
  engine behind the skills, for CI / local runs:
  `normalize` · `push` · `apply` · `states` · `stamp` · `record` · `verify` ·
  `status` · `linked`.
- **A direct-API push path.** Set a Linear personal API key and `/spec-push`
  applies its plan through the engine instead of one assistant call per issue —
  descriptions never pass through the model, in either direction:

  ```bash
  export LINEAR_API_KEY=lin_api_…    # Linear → Settings → Security & access
  ```

  `auth.keyEnv` names the variable (never the key itself); `apply.transport`
  pins `api`/`mcp`, or leave it empty to use the API whenever a key is present.
  `--via mcp` forces the original path for one run.
  **With no key nothing changes** — the MCP path is fully supported and stays
  the default for anyone who never sets one.
- **One-command adoption on an existing repo.**
  `skitterspec-linear spec-sync apply --all complete` pushes every spec in a
  lifecycle bucket, reporting what it created, updated, skipped and failed. A
  spec that fails doesn't stop the rest, and re-running retries only those —
  every id is written into the spec as soon as its object exists, so nothing is
  ever duplicated. Needs an API key. See `specs/.core/linear.config.md`.

**Every skill that moves a spec through its lifecycle** comes composed with the
Linear steps filled in, so the mirror keeps up without anyone remembering to
push: `/spec`, `/spec-bug` and `/spec-hotfix` link the spec they create (asking
which **Project** it belongs to, and minting a sub-issue per phase);
`/spec-next` refreshes it as work starts; `/spec-complete`, `/spec-cancel` and
`/spec-review` refresh it after they change it. All three creating skills can
also start **from** an existing issue — `/spec SKI-123`,
`/spec-hotfix v33.16.4 SKI-123`, or `--from-issue` to browse the ones your web
app filed. There is no pull — the repo is already canonical.

## One ending, every skill — `.claude/rules/spec-reports.md`

Every skill finishes with the same block, and says nothing while it runs beyond
a question it cannot answer itself or a failure at the moment it happens:

✅ **Phase 2 built** — `feat-orders`, 2 of 4

| | |
|---|---|
| **Tracker** | [SKS-88](https://linear.app/…/SKS-88) · `feat-orders` · phase 2 moved |
| **Branch** | `spec/feat-orders` · 3 commits, clean |
| **Built** | POST /orders handler, orders schema |
| **Tests** | 128 passed · npm test |
| **Review** | 7 files, +212 −18 · **local** [http://127.0.0.1:7760/…](http://127.0.0.1:7760/…) · **network** [http://192.168.0.136:7760/…](http://192.168.0.136:7760/…) · **remote** off |
| **Follow-ups** | none |
| **Next** | `/spec-next` → phase 3 (Auth) |

Four verdicts, and the last two are different facts about your repo: `✅` done ·
`⚠️` done with caveats · `❌` failed part-way, so there is a mess to clear ·
`⏸` refused before acting, so nothing changed.
**A refusal emits the block too**, so "nothing happened" is a reported outcome
rather than an absent one.

Fields come from a fixed vocabulary in a fixed order, and a skill emits only the
ones it declares — `Tracker` first because the id is how you address the work
outside the repo, `Next` last because it is the only row you act on.
`Follow-ups` is always there: a recorded `none` is a decision where a missing
line is an oversight. The block covers **that run only** — what else is in
flight is a different question, and answering it here leaves you unable to tell
what followed from the run you just watched.

## Opt-in

Linear sync is inert until `specs/.core/linear.config.json` exists — copy the
scaffolded `linear.config.json.example` and fill in your team id. Without it, this
behaves exactly like the base.

**Start here:** `specs/.core/SETUP.md` (scaffolded by `init`) is the full
setup guide — connecting the `linear` MCP server, finding your team id, linking a
spec, and a smoke test. Per-field docs live in `specs/.core/linear.config.md`.

**What pushes:** the spec is one Linear **issue** — the spec body travels as its
**`description`**, each phase as a **sub-issue** (phase name → title, `**Goal:**`
→ description, phase emoji → state), and the spec's lifecycle folder sets the
issue's **workflow state**. A phase's **tasks are mirrored** into its sub-issue's
description as a read-only checklist (`mapping.tasks: "checklist"`, the default;
`"none"` keeps the Goal line alone) — no issue is created per task, and a box
ticked in Linear is overwritten by the next push. Priority, labels, cycles and comments are **Linear-native triage** — the
PM's to set in Linear; one-way sync neither pushes nor reads them, so they're
never clobbered. A workflow-state a teammate moves in Linear is left alone —
skitterspec never reads state back, and push resends it only when the spec
itself moves. **Last-pushed snapshots**
(`specs/.core/linear-base/`, content hashes) are committed so push sends only what
changed.

**Fidelity safeguards.** Linear's markdown parser silently drops characters from
tables nested inside list items, so a nested table is reshaped before sending —
2-column tables become a bullet list, others a code block — and column-0 tables
are left alone. Your spec files are never modified. After a push, each stored
description is read back and compared against what was sent, ignoring Linear's
own reformatting and reporting anything genuinely lost. Both are automatic.

**How phases are mirrored** is `mapping.phases`, and it takes one mode for the
whole repo *or* one per lifecycle bucket:

```json
"mapping": { "phases": { "backlog": "deferred", "complete": "inline" } }
```

- `"subissue"` (default) — every phase is a sub-issue from the spec's first push,
  so agents can be assigned one each.
- `"deferred"` — unlinked phases wait until the work starts. A spec sitting in
  `specs/backlog/` mirrors as **the issue alone**, keeping its phase list in the
  description; the sub-issues arrive with the push that follows `/spec-start`. Worth
  it when adopting sync on a backlog of dozens of specs, where the default
  front-loads hundreds of calls for work nobody has started.
- `"inline"` — phases become **sections of the spec issue's own description**,
  full task lists included, and no sub-issues are minted. For work nobody will
  pick up phase by phase: 250 completed specs are 250 readable issues instead of
  250 issues plus 669 sub-issues.

The per-bucket form exists because those answers differ by *when*, not by repo —
finished work wants one issue, work in flight wants the assignable sub-issues.
A bucket the map omits defaults to `"subissue"`; a bad key or mode fails loudly at
load. Phases already carrying an id keep their sub-issue in every mode and are
never also inlined, so switching an existing project over never strands a live
sub-issue. `/spec-push` and `/spec-status` print the mode that resolved. See
`linear.config.md` for the details and the adoption path.

**Which Project a spec lands in** is asked once, when the issue is first created
— a filterable list of your team's projects, defaulting to `linear.projectId` and
always offering *None*. It's passed on the create call only and never stored, so
re-homing a spec issue in Linear sticks: it isn't reported and won't be moved
back on the next push.

**Starting from an issue** (the `intake` block in the config): `/spec SKI-123`
adopts that issue, `--from-issue [query]` browses the inbox, and `/spec-bug` and
`/spec-hotfix` adopt the same way — `/spec-hotfix v33.16.4 SKI-123` starts a
patch to a released version from the issue that reported it. The issue *becomes*
the spec's issue — the reporter's thread, comments and links stay put, their
words are carried into the spec's **Problem** (or **Symptom**), and the linking
push replaces the description with the spec as it is created. Labels route an
issue onward: `intake.hotfixLabels` to `/spec-hotfix`, `intake.bugLabels` to
`/spec-bug`, with hotfix winning when an issue carries both.
`skitterspec-linear spec-sync linked` lists what's already adopted, so an issue
never becomes two specs.

**Phase status.** A phase's state in Linear comes from the `⬜`/`🔄`/`✅` on its
phase-file **heading** — not from its `> **Status:**` line and not from the
overview's phase-index row, which are the human mirrors of it. A heading carrying
no emoji reads as *not started*, so `spec-sync normalize|push|status` warn when
the emoji is missing or when the three disagree, rather than quietly mirroring a
finished phase as backlog. The warnings never block a push.

Branch naming that embeds the Linear id lives in the isolation config
(`env.config.json` → `branch.pattern` with `{identifier}`, `branch.identifierField:
"linear_identifier"`), not in `linear.config.json`.

## Migrating from `@skitterbyte/skitterspec` v1

If you used Linear sync on the old base, switch here and re-run `init` — see
[MIGRATION.md](../../MIGRATION.md). Your `specs/.core/linear.config.json` path is
unchanged.

MIT © Reuben Greaves
