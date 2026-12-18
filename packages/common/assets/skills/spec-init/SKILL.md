---
name: spec-init
description: Bootstrap the spec-driven-development workflow in the current project — create the specs/ lifecycle folders and .core, wire version-control so specs are tracked, verify the spec skills are installed, and add the spec workflow to CLAUDE.md and .claude/rules. Idempotent and safe to re-run. Use when setting up a new project for specs or repairing the setup, or when the user says "/spec-init", "set up specs here", "initialise the spec process".
---

# /spec-init — set up the spec-driven-development workflow

> Stay silent while this runs — speak only to ask something you cannot answer
> yourself, or to report a failure at the moment it happens. Read
> `.claude/rules/spec-reports.md` before reporting; it defines the block this
> skill ends with.

Bootstrap (or repair) everything this project needs to run the spec lifecycle.
**Idempotent:** detect what already exists, create only what's missing, and never
clobber customised content. Finish with a summary of created vs already-present.

> If `@skitterbyte/skitterspec` is installed, `npx @skitterbyte/skitterspec init` does
> all of the below mechanically. This skill is the manual/repair path and is
> useful when the package isn't available or you only need to fix part of the
> setup.
>
> **Re-running on an already-set-up repo is safe.** `init` detects the existing
> setup (via the committed `specs/.core/.skitterspec-manifest.json` of installed
> file hashes) and, interactively, offers three paths — **Resync** (update managed
> skills/rules to the latest but keep files you've edited), **Start again** (reset
> the managed scaffolding fresh — never your specs or config, with a confirm), or
> **Leave alone**. Non-interactively it only adds what's missing; `--resync` /
> `--reset` (reset needs `--yes`) drive the stronger actions.

The system is **twenty-two skills**: `spec` (feature, chore or issue), `spec-bug` (bug),
`spec-hotfix` (a bug fixed on a released tag),
`spec-incident` (a live outage, recorded as it happens),
`no-spec` (work that genuinely has none — off the base branch all the same),
`spec-review`, `spec-start`,
`spec-next`, `spec-diff` (read a spec's diff as a page),
`spec-reviewed` (pick up a review you approved on that page),
`spec-epic-next` (name the epic member that can start now),
`spec-resume` (back into a spec in flight, by name or ticket),
`spec-park` (record what a spec in flight is waiting on), `spec-land`,
`spec-pr` (share the branch as a draft or ready PR),
`spec-complete`, `spec-cancel`, `spec-tada` (a ta-da list of what got done),
`spec-todo` (where you left off, and what is ahead), `spec-idea` (an idea
parked without a spec), `spec-report-issue` (a skitterspec bug or request,
sent upstream),
and this `spec-init`. The lifecycle is `backlog → in-progress → complete / cancelled`,
with `.core` holding always-apply project rules.

## 0. Workspace mode (only when adopting isolation)

If this project is adopting per-spec isolation, ask which `mode` belongs in
`specs/.core/env.config.json` — `worktree` (default; a checkout per spec, several
at once, one terminal session each) or `checkout` (the branch is built in the
checkout you are already in; one spec at a time, no hand-off). It is a question
about how the operator works, not about what the repo contains, so ask rather
than infer it from whether dev servers are configured.

## 0a. Run mode (only with isolation)

Ask whether a spec should build **auto or supervised by default**. Auto builds
every phase whose tests are green and whose review is clean without stopping
for a verdict, and stops once, at the end, for the decision to land.
Supervised stops on every phase's page.

- **Recommend auto when `review.reviewers` names a reviewer**, since each auto
  phase is then read by someone other than the agent that wrote it. Recommend
  supervised when it names none.
- **Auto writes `"auto": { "default": "auto" }`** into
  `specs/.core/env.config.json`, in the same place 0c's values go: the file a
  fresh adoption has just created, or a `/no-spec` branch when it already
  exists. **Supervised writes nothing.** Unset already means supervised, so the
  project's choice and a project that was never asked read the same.
- **Skip the question when `auto.default` is already set.**

A spec's `> **Run:**` header still overrides the project default, and
`/spec` recommends `supervised` for work that touches data, auth or a public
surface. Without isolation there are no runs, so skip this step.

## 0b. Release gating (optional, and separate)

Ask whether specs should record a **release-gating** decision — does this change
ship behind a feature flag, or land live? Adopting it copies
`specs/.core/gating.config.json.example` → `gating.config.json` and sets
`guidance` to wherever this project documents its flags.

It is **orthogonal to isolation**: a project can adopt either, both, or neither.
Skitterspec never learns how the flags work — it asks the question, cites that
path, and records the answer on each spec. Leave it off and nothing appears:
no question, no header, no check. Off is a perfectly good answer for a project
that does not use flags.

## 0c. Project name and category (only with isolation)

Two values in `env.config.json` that the rest of the tooling reads:
`project.name` heads every generated page (reviews, `/spec-tada`), and
`project.category` decides which projects share a `/spec-tada` report — a
project with no category is left out of everyone else's. Ask both, together:

- **Name** — default the repo folder's name, which is also what is used when it
  is left empty. Accept it unless the operator wants another.
- **Category** — run `skitterspec project --categories` and offer what it
  lists, most-used first, so `work` is not typed as `Work stuff` in the next
  repo and splits a report in two. Then offer to **type a new one**, and to
  **leave it empty** (this project stays out of every categorised report).

Where the answer goes depends on whether the file exists yet:

- **A fresh adoption** — pass them to the command that creates the file:
  `skitterspec init --isolation --name "<name>" --category <category>`.
- **`env.config.json` already exists** — the change is work, and the base
  branch is a landing zone, so make it on a `/no-spec` branch
  (`project-settings`): run `skitterspec project --name "<name>" --category
  <category>` in that worktree, which edits only those two values, then land
  it on the verdict as `/no-spec` does. Never write it in the primary checkout
  on the base branch.

`skitterspec project` with no flags shows what is set now and where each value
comes from — read it first on a re-run, and skip the question when both are
already what the operator wants. Without isolation there is no
`env.config.json` and the command refuses to create one, so skip this step.

## 0d. Which IDE `/spec-ide` opens (only with isolation)

`/spec-ide` opens a spec's worktree in an IDE. Ask which one, unless one is
already set. No command reports the current setting, so check the three
places directly. They are `ide` in
`.spec-env/local.json`, `SKITTERSPEC_IDE`, and `ide` in `env.config.json`.
**Skip the step when any of them is set.** Two scopes, asked together:

- **Yours, on this machine.** Offer `code`, `cursor`, `zed`, `idea`,
  `webstorm` and `rider`, recommending the one this session's terminal belongs
  to where that is obvious. Also offer typing a command with `{path}`, and
  leaving it to detection. Write it with
  `skitterspec spec-env ide --set <ide>`. That file is gitignored and local to
  this machine, so it needs no branch and no commit.
- **A default for the whole team** (optional, usually skipped). It is the
  `ide` key in `env.config.json`, a committed file, so set it as 0c does: on a
  `/no-spec` branch, landed on its verdict, never in the primary checkout on
  the base branch. A person's own setting always beats it.

Without isolation there is no worktree to open, so skip this step.

## 1. Folders

Create any that are missing; drop a `.gitkeep` into ones that would otherwise be
empty so git keeps them:

- `specs/.core/` — project rules (always apply; never moved)
- `specs/backlog/` `specs/in-progress/` `specs/complete/` `specs/cancelled/`

## 2. Version control — keep specs tracked

The whole lifecycle lives in git — **everything under `specs/` is tracked**, so
the default is simply *no ignore rule excluding it*. Ensure `.gitignore` has no
`/specs/*` (or similar) entry that would hide spec folders; if one exists and the
project wants everything tracked, remove it. Confirm with
`git check-ignore -v specs/.core/<any-file>` — it should print nothing (tracked).

- **`.core` dotfile caveat:** only relevant if a `/specs/*` ignore is
  (re)introduced — `*` matches dotfiles, so `.core` would need an explicit
  `!/specs/.core/` negation. With no ignore rule, it's tracked automatically.
- If the project uses a formatter/linter ignore glob that excludes `specs/**`,
  decide whether spec markdown should be formatted/linted and adjust accordingly.
- If a project later wants to **stop** versioning work-in-progress specs, that's
  a deliberate opt-out (e.g. `/specs/*` + `!/specs/.core/`) — ask first; the
  default is track-everything.

## 3. Verify the skills are installed

Check each of the ten skills resolves — `.claude/skills/<name>/SKILL.md`
(project) or `~/.claude/skills/<name>/` (global). List any missing. This skill
scaffolds the project; it does **not** regenerate skill bodies — missing skills
must be copied in (e.g. `npx @skitterbyte/skitterspec init`) from a global install
or a sibling project. If most/all are global, just confirm availability.

## 4. Governing rule (`.claude/rules/spec-planning.md`)

Ensure it exists. If missing, create it documenting:

- the lifecycle skills with their **status** and **folder** (table);
- the **type** convention — header `> **Type:** Feature|Bug` + filename prefix
  `feat-`/`bug-` (never `[BUG]` brackets — glob hazard);
- the **Author** / **Developer** header fields;
- the **State log** audit table (folder/status transitions), kept separate from
  the **Changelog** (decisions);
- the project's concrete typecheck/test commands, and the rule that
  **every phase ends with creating + running tests**.

Read a sibling spec skill (e.g. `spec`, `spec-next`) for the canonical shapes
rather than inventing them. If the rule already exists, leave it unless stale.

## 4a. The review-gate hook (`.claude/hooks/review-gate.cjs`)

`skitterspec init` **and `skitterspec update`** install the hook script and
register it in the project's **committed** `.claude/settings.json` as a
`PreToolUse` hook on `Bash`. It runs one engine call per Bash tool call and
refuses a `git commit` in a worktree whose phase is still awaiting a verdict.

**Both commands, and that is not a detail.** Copying the script and registering
it are one operation, and they were once split across two code paths — so
`update` landed the file, reported `created:`, and wired nothing, on every
project that upgraded. Landing the script is not installing the hook.

**`.cjs`, and the extension is load-bearing.** The script lands inside the
target project, where *that* project's `package.json` decides how node parses a
`.js` — so CommonJS shipped as `.js` crashes in any `"type": "module"` project,
on every Bash tool call. `.cjs` settles it at the file. A registration left over
from the release that named `.js` is rewritten in place, keeping any wrapping
the operator added, rather than gaining a second entry beside it.

**Committed, not machine-local**, and the difference is the point: the trusted
worktree root is one machine's absolute path, while *a phase that ended owes an
answer* is the project's policy and should reach everyone who clones it. The
command is written with `${CLAUDE_PROJECT_DIR}`, so it holds in worktrees too.

**Say it is there, once.** A hook that blocks a commit with the operator not
knowing a hook exists reads as a broken git, so name it in the report when it is
newly registered — and say what turns it off (`review.required: false` in
`env.config.json`, which the hook defers to entirely).

**Never fatal, and never rewritten.** A settings file that is not parseable JSON
is reported and left exactly as it is — it is the operator's config, and
everything else in it would be lost. A settings file that already names this
script, however it was wrapped, is left alone rather than gaining a second copy.

## 5. CLAUDE.md

Ensure a `## Spec workflow` section exists. If absent, add one with the
skill table (`Skill | Action | Status | Folder`), the Feature/Bug type note,
and a pointer to `.claude/rules/spec-planning.md`. Also update the `specs/` entry
in any project-structure tree to show `.core/` + the four lifecycle folders. If
the section exists, refresh only stale folder/skill names — don't rewrite it.

## 6. Report

Do **not** `git commit` unless the user asks.

End with the block defined in `.claude/rules/spec-reports.md`. That file carries
the shape; this section carries only what is specific here.

**Verdicts**

- `✅` — every area is in place.
- `⚠️` — bootstrapped, with something worth knowing: a skill that could not be
  installed, a CLAUDE.md that was left alone, a `.core` that is still ignored.
- `❌` — it wrote some areas and failed on another. Name which, so the re-run is
  informed; this skill is idempotent and re-running it is the fix.
- `⏸` — not a git repo, or nothing it could safely write into.

**Fields:** `Built` · `Follow-ups` · `Next`

**`Built` is per area, one line each** — folders, `.gitignore` lines,
tooling-ignore negations, skills (present/missing), rule files, CLAUDE.md
section — as created / updated / already-present, plus the `git check-ignore`
result for `.core`. This is the one skill whose `Built` is a list rather than a
clause, because "what is now true of this project" is the entire answer it
exists to give.

**There is no spec to name**, so the verdict line drops that segment:
`✅ /spec-init · every area in place`.
