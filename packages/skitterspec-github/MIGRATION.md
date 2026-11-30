# Migration guide

## A specs folder per product (opt-in, nothing to do)

A repo holding several products can now give each one its own lifecycle
folders by adding `specs/.core/products.json` (`products.json.example` and
`products.config.md` sit beside it). **Without that file nothing changes**, and
a repo that already files specs by `> **Product:**` header under
`azure.products` keeps working exactly as before.

To adopt it in a repo whose specs all live in `specs/` today:

1. Write `products.json` with the existing product on `specs` (so its specs
   need no move) and each new product on its own folder, each with a
   three-letter `code`, plus `defaultProduct`.
2. Move any spec that belongs to another product with
   `skitterspec spec move <name> --product <key>`, then `/commit` the rename it
   prints. (A plain `git mv` plus a `Product:` header edit does the same.)
3. With a tracker, map each product there too: `azure.products.<key>.areaPath`,
   `github.products.<key>.label`, `linear.products.<key>.projectId` or
   `jira.products.<key>.component`. `spec-sync products` warns about a product
   listed on only one side, and the next push re-files the moved specs.
4. Run `skitterspec update` (and your provider's) so the skills ask for a
   product and move specs within their own folder.

Spec names stay unique across products. `/spec` refuses a name another product
already holds.

## `/spec-connect` is removed (action required if you used it)

`/spec-live` is now the one way to try a spec on your usual `localhost` ports,
migrations included (`live.refusedReach: "snapshot"`). A spec's own dev servers
still run on its own ports through `skitterspec spec-env dev up <spec>`, which
is also how a hotfix is tried. `skitterspec update` removes the installed
`.claude/commands/spec-connect.md` (a copy you edited is kept, with the usual
warning).

| Was | Now |
|-----|-----|
| `/spec-connect <spec>` | **`/spec-live <spec>`**, or `spec-env dev up <spec>` for its own ports |
| `/spec-connect off` | **`/spec-live off`** |
| `skitterspec spec-env connect` | prints one line pointing at `/spec-live` and exits 0 |
| `proxy.*` in `env.config.json` | ignored, with one `spec-env` notice. Delete the block |
| `proxy.host` | **`live.host`** (the old key is still read until `live.host` is set) |
| `.spec-env/connected`, `.spec-env/proxy.json` | no longer written; delete any left behind |

## Per-spec Docker stacks are removed (action required if you used them)

`spec-env up`, `bootstrap`, `down` and `prune` no longer start, stop, back up or
reap a Docker stack. Every spec gets a plain worktree. Nothing refuses an old
config; what it set simply stops doing anything:

| Was | Now |
|-----|-----|
| `docker.*` in `env.config.json` | ignored, with one `spec-env` notice on stderr. Delete the block |
| `docker.portBase`, `docker.portsPerSpec` | **`ports.base`**, **`ports.perSpec`** (the old keys are still read until `ports` is set) |
| `> **Stack:** worktree + docker` | read as a plain worktree; `spec-env up` says so once. New specs carry no `Stack:` line |
| `spec-env down --keep-volumes`, `prune --older-than` | accepted and ignored |
| `spec-env prune` reaping test-DB volumes | reaps only a stale review-server pidfile |
| setup tokens `{portOffset}`, `{projectName}` | no longer expanded |

**Volumes a stack already created are left alone.** Remove any you no longer
want with `docker volume ls` and `docker volume rm` yourself. A spec that needs a
database tests against your own dev database, the way `/spec-live` does.

## `@skitterbyte/skitterspec` v24 → v25 (one live workbench: no Docker stacks, no `/spec-connect`)

Two removals, both above:
[`/spec-connect` is removed](#spec-connect-is-removed-action-required-if-you-used-it) and
[Per-spec Docker stacks are removed](#per-spec-docker-stacks-are-removed-action-required-if-you-used-them).
`/spec-live` can also take a migrations branch now, snapshotting the dev
database first and restoring it on release (`live.refusedReach: "snapshot"`
with `live.snapshot` and `live.restore`; see `specs/.core/env.config.md`).

## `@skitterbyte/skitterspec-github` v4 → v5 (one live workbench: no Docker stacks, no `/spec-connect`)

The providers ship the base skills and engine, so both removals apply here
too: [`/spec-connect` is removed](#spec-connect-is-removed-action-required-if-you-used-it) and
[Per-spec Docker stacks are removed](#per-spec-docker-stacks-are-removed-action-required-if-you-used-them).

## `@skitterbyte/skitterspec-azure-boards` v4 → v5 (one live workbench: no Docker stacks, no `/spec-connect`)

The providers ship the base skills and engine, so both removals apply here
too: [`/spec-connect` is removed](#spec-connect-is-removed-action-required-if-you-used-it) and
[Per-spec Docker stacks are removed](#per-spec-docker-stacks-are-removed-action-required-if-you-used-them).

## PR-mode verbs, and no command says `main` (action required)

Four names are gone, with no alias. `skitterspec update` retires the old skill
and command files (a copy you edited is kept, with the usual warning):

| Was | Now |
|-----|-----|
| `/spec-to-main` | **`/spec-land`** in trunk mode; it refuses in PR mode and names `/spec-pr` |
| `/spec-live main`, `/spec-connect main` | **`/spec-live off`**, **`/spec-connect off`** (naming your base branch still works) |
| `/allow-main` | **`/allow-base`** |
| `guards.mainIsLandingZone` | **`guards.baseIsLandingZone`** |

**Rename the config key by hand.** A config still setting
`guards.mainIsLandingZone` is not read: the guard falls back to its default,
which is **on**, and every `spec-env` command prints
`unknown key "guards.mainIsLandingZone" is ignored; it was renamed "guards.baseIsLandingZone"`.

**PR mode has its own verb now.** `/spec-pr` pushes the branch as a draft PR
while phases remain, and once every phase is done it runs the disposition pass
and readies the PR. `/spec-complete` runs **once, after the host merges** — it
refuses before the merge and names the PR — and it recognises a squash or
rebase merge by the host's answer, not by ancestry alone. A project that lands
some features by PR and some directly passes `--strategy pr` to `/spec-pr`.

**A branch live refuses names your route.** Set `live.refusedReach` to
`worktree`, `pr` or `live-confirm` in `env.config.json` so a migrations branch
is pointed at the way your team tests one; unset lists all three.

## Providers drop the `skitterspec` bin: install the base alongside (action required)

Every provider used to answer to two names: its own (`skitterspec-github`)
and `skitterspec`. That alias kept a machine to **one** global provider, because
npm refuses a second package claiming a bin another already owns:

```
npm error File exists: /usr/local/bin/skitterspec
npm error Remove the existing file and try again, or run npm
npm error with --force to overwrite files recklessly.
```

Now `skitterspec` belongs to the base package, `@skitterbyte/skitterspec`, and
each provider exposes only its own name. The skills and commands still run
`skitterspec …`, so
**the base is installed alongside your provider, and the two are updated together**.
In exchange, every provider can be installed globally on one
machine, and `skitterspec update --all` updates every local install in one go.

`update` warns when it cannot find `skitterspec` beside a provider. The two
packages number their versions separately (the base is v23, GitHub v3), so
they never match by number. Install the latest of each at the same time.

Find your install below. You can check what you have with:

```bash
npm ls -g --depth=0 | grep skitterbyte    # global installs
grep skitterbyte package.json             # a project dependency
```

### A global provider (the usual setup for `init --local`)

Upgrade the provider and install the base **in the same command**. The upgrade
removes the old `skitterspec` link, so the base can take it. List every
provider you use:

```bash
npm i -g @skitterbyte/skitterspec@latest @skitterbyte/skitterspec-github@latest @skitterbyte/skitterspec-azure-boards@latest
skitterspec update --all
```

Then check that both names answer:

```bash
skitterspec --version
skitterspec-github --version
```

**If you installed the base on its own first** and got the `File exists` error
above, the old provider still owns the name. Upgrade the provider
(`npm i -g @skitterbyte/skitterspec-<provider>@latest`), then install the base
again. Don't use `--force`: it overwrites the link and leaves the old
provider's files in place.

### A solo project with a committed install or a `package.json` dependency

Move it to a local install with a global CLI, so that later releases never
touch a tracked file there:

1. Do the global install above on this machine.
2. In the project, start a branch (`/no-spec skitterspec-local`), because the
   next steps change tracked files.
3. `skitterspec init --local`. This stages the managed files for removal from
   git, moves the hooks into `.claude/settings.local.json`, and moves the
   CLAUDE block into `CLAUDE.local.md`. The files stay on disk.
4. Remove the dependency, which updates `package.json` and the lockfile:
   `npm uninstall @skitterbyte/skitterspec-<provider>` (or `pnpm remove …`).
5. `skitterspec update`. The commands are rewritten to call `skitterspec`
   from your PATH.
6. Commit the staged removals together with `package.json` and the lockfile
   (`/commit`), review the page and land.

From then on, `skitterspec update --all` covers this project.

### A team project with a `package.json` dependency

The dependency stays, because that is how everyone runs one version. Add the
base beside it, taking the latest of both together:

```bash
pnpm add -D @skitterbyte/skitterspec@latest @skitterbyte/skitterspec-<provider>@latest
skitterspec update
```

Do this on a `/no-spec` branch, since it changes tracked files. On every
later bump, move the two together:
`pnpm up @skitterbyte/skitterspec @skitterbyte/skitterspec-<provider>`.
`update --all` lists a team project and never writes to it.

### A Windows VM

Global installs belong to one machine, and the VM has its own. Inside the VM,
run the same `npm i -g …` line and then `skitterspec update --all`. That reads
the VM's own Claude Code project list. Where the Mac and the VM share one
checkout, update both machines at the same time. Otherwise each `update`
rewrites the other's files.

### After every release, from now on

```bash
npm i -g @skitterbyte/skitterspec@latest @skitterbyte/skitterspec-<provider>@latest   # every provider you use
skitterspec update --all
```

Repeat both lines inside the VM.

## `@skitterbyte/skitterspec-github` v3 → v4 (PR-mode verbs, no `main` in commands)

The providers ship the base skills, so the renames apply here too. See
[PR-mode verbs, and no command says `main`](#pr-mode-verbs-and-no-command-says-main-action-required).

## `@skitterbyte/skitterspec-azure-boards` v3 → v4 (PR-mode verbs, no `main` in commands)

The providers ship the base skills, so the renames apply here too. See
[PR-mode verbs, and no command says `main`](#pr-mode-verbs-and-no-command-says-main-action-required).
A push made without an API token now writes each phase Task its own type's
state (`statesByType`), where it used to write the parent's.

## `@skitterbyte/skitterspec-github` v2 → v3 (the `skitterspec` bin moves to the base)

Install `@skitterbyte/skitterspec` alongside. See
[Providers drop the `skitterspec` bin](#providers-drop-the-skitterspec-bin-install-the-base-alongside-action-required).

## `@skitterbyte/skitterspec-azure-boards` v2 → v3 (the `skitterspec` bin moves to the base)

Install `@skitterbyte/skitterspec` alongside. See
[Providers drop the `skitterspec` bin](#providers-drop-the-skitterspec-bin-install-the-base-alongside-action-required).

## `@skitterbyte/skitterspec-jira` v2 → v3 (the `skitterspec` bin moves to the base)

Install `@skitterbyte/skitterspec` alongside. See
[Providers drop the `skitterspec` bin](#providers-drop-the-skitterspec-bin-install-the-base-alongside-action-required).

## `@skitterbyte/skitterspec-linear` v19 → v20 (the `skitterspec` bin moves to the base)

Install `@skitterbyte/skitterspec` alongside. See
[Providers drop the `skitterspec` bin](#providers-drop-the-skitterspec-bin-install-the-base-alongside-action-required).

## A PR-mode finish runs the `afterLand` entries its land matched (nothing to edit)

After the host merged a PR, `spec-env integrate` used to print `nothing to
run` and list every conditional `afterLand` entry under `skipped (nothing in
the land matched)`, whatever its `when` said. The range it read was the
branch's own (`origin/main...branch`), and a merged branch is already inside
`origin/main`, so that range was always empty.

The finish now reads what the primary checkout's base gains by catching up
(`main...origin/main`), so an entry whose glob matches a file in the land
runs, with `# <path> changed`. Where base was already caught up by hand,
nothing lies between the two refs. That range is treated as unknown, and the
conditional entries run with `# range unknown`.

Your globs were right: a leading `**/` already matched a top-level path. If
a PR-mode land skipped an install or a generate, run it by hand in the
primary checkout once. Later lands run it for you.

## A local install stays local in a worktree (check for stray team files)

`update` run inside a worktree of a local install (`init --local`) used to run
as a **team** install. The manifest that records `"scope": "local"` is kept out
of git, and `spec-env bootstrap` did not seed it, so the worktree had none.
That run then:

- appended the `<!-- skitterspec:start -->` block to the **tracked**
  `CLAUDE.md`,
- created an untracked `.claude/settings.json` holding skitterspec's hooks,
- listed unedited managed files as `customized (kept)`,
- and wrote the worktree a manifest with no `scope`.

Bootstrap now seeds the manifest with the other local-install files. `update`
also reads a local scope from the `.git/info/exclude` block when a worktree
has no manifest of its own, so a worktree bootstrapped before this release is
covered without re-bootstrapping. It reports
`local install (recorded in .git/info/exclude) — kept local`.

**If an earlier `update` already ran in such a worktree, revert it by hand.**
Nothing removes it for you, because a `CLAUDE.md` edit or a
`.claude/settings.json` might be yours:

```
git checkout -- CLAUDE.md                     # drop the appended block
rm .claude/settings.json                      # only if skitterspec created it
rm specs/.core/.skitterspec-manifest.json     # the scopeless one it wrote
skitterspec spec-env bootstrap <spec>         # re-seeds the primary's manifest
```

Run these in the worktree. A worktree that never ran `update` needs nothing.


## The tailnet is `remote`; publishing the review is retired (nothing to edit)

The review stack's `remote:` line used to be a claude.ai page the review was
published to. That tier is gone. `remote:` is now the review server's
**tailnet address**, on its own line, labelled `(tailnet)`. It is the same
server as `local` and `network`, so one wait covers all three, and a verdict
pressed there wakes the waiting session like any other.

```
  local:   http://127.0.0.1:7760/7e9e…/feat-orders
  network: http://192.168.0.136:7760/7e9e…/feat-orders
  remote:  http://100.126.111.34:7760/7e9e…/feat-orders (tailnet)
```

- **`/spec-remote-review` is removed.** `skitterspec update` retires the command
  file. A copy you edited is kept, with the usual warning, and you can delete
  it.
- **`review.allowRemote` is ignored.** A config that still sets it loads
  without a warning, and you can delete the key whenever you like.
  `spec-env review allow remote` now refuses and names the tailnet line.
- **`remote` follows `review.allowNetwork`.** It is off whenever `network` is,
  with the same command to turn it on. On a machine with no tailnet address it
  reads `— (no tailnet address on this machine)`.
- **`--publish-copy` is gone**, along with the page's published mode and its
  `Allow remote` button. A page published before this change still exists, and
  `spec-env down` still names it at teardown.

## `issue` and `incident` spec kinds, per-type states, incident log (additive — nothing breaks)

Specs can now be **issues** (`issue-` prefix — non-code work done as recorded
manual steps) and **incidents** (`incident-` prefix, captured live by the new
`/spec-incident` skill; `/spec-complete` ends one by writing `incident-log.md`
and posting it onto the tracker item as a comment, via the new
`spec-sync comment <spec> --file <f>` verb). A lifecycle bucket can map to a
different state per work item type (`statesByType` on Azure Boards and Jira)
or per spec kind (`statesByKind` on GitHub and Linear), both top-level beside
`states`, with `null` meaning "send no state" — and the pre-write check now
validates each type's effective states against **that type's own** list, so a
state only one type lacks refuses before anything is written. On Azure and
Jira, `spec-sync states --json` now prints a per-type map
(`{ "<type>": [names] }`); a flat array from an older file is still accepted
and checked as the union. A fix spec can carry
`> **Incident:** incident-<name>` (linked as related on push) and
`> **Severity:**` (`1 - Critical` … `4 - Low`). Configs without any of the new
keys behave exactly as before, and `skitterspec update` ships the new skill
and rules.

Consumer config, by provider:

- **Azure Boards** —
  `azure.workItemTypeByKind: { "issue": "Issue", "incident": "Incident" }`,
  plus
  `statesByType: { "Issue": { "complete": "Closed" }, "Incident": { "backlog": null, "complete": "Closed" } }`.
  Severity writes the built-in `Microsoft.VSTS.Common.Severity` — nothing to
  configure; a type without the field skips it with a note. The incident link
  is `System.LinkTypes.Related`.
- **GitHub** — `github.labelsByKind` accepts the new kinds;
  `statesByKind: { "issue": { "complete": "Done" } }` routes a kind's board
  Status (`null` sends none); `github.severityLabels: { "2": "sev-high" }`
  maps the header's leading digit to a label. The incident rides in the
  generated body as a `Related incident: #N` line.
- **Jira** — `jira.issueTypeByKind` accepts the new kinds; `statesByType`
  keys by issue type; `jira.severityField` names the field to write (e.g.
  `customfield_10900`). The incident link is a `Relates` issue link, added
  once.
- **Linear** — `linear.labelsByKind` accepts the new kinds; `statesByKind`
  keys by spec kind; `linear.severityLabels` maps digits to team labels. The
  incident link is a related-issue relation.

## The `chore` spec kind, and per-type bodies (additive — nothing breaks)

Specs can now be **chores** (`chore-` prefix, `> **Type:** Chore`) and every
provider can map spec kinds to its own idiom. Configs without a mapping keep
working unchanged: an unmapped kind mints the provider's default type exactly
as before, and `System.Description` stays Azure's body field unless a type is
mapped away from it. `skitterspec update` ships the new skills and rules.

**Create tracker types and states before mapping them.** A mapping names
something the tracker must already have:

- **Azure Boards** — create the custom inherited type (e.g. `Chore`) and its
  states in your process, then set
  `azure.workItemTypeByKind: { "chore": "Chore" }`. To fill a Bug form's Repro
  Steps instead of the hidden Description, set
  `azure.bodyFieldByType: { "Bug": "Microsoft.VSTS.TCM.ReproSteps" }` — it
  applies symmetrically to create, update, read-back and the edited-hash
  compare, so `/spec-status` stays quiet after a push. Bugs minted before the
  mapping keep reading their Description until the next push rewrites them.
  `spec-sync doctor --check-remote` verifies every mapped type exists and
  carries its body field.
- **GitHub** — `github.labelsByKind: { "chore": "chore" }` adds the kind's
  label beside the spec marker.
- **Jira** — `jira.issueTypeByKind: { "bug": "Bug", "chore": "Task" }` picks
  the mint type per kind; the type must exist in the project.
- **Linear** — `linear.labelsByKind: { "chore": "Chore" }` labels the mint;
  the label must already exist on the team (a missing one is a one-line note,
  never a failed push).

## `@skitterbyte/skitterspec-github` v1 → v2 (tell, don't track)

Skitterspec now tells GitHub about **its own** transitions and nothing
else. It writes nothing about releases or deployments, and it never reads a
ticket's state back.

### Breaking change 1 — The `release create|deployed|complete|reconcile` verbs are removed

They exit 1 with one line naming `spec-sync released <range> --json`. A pipeline
still calling them goes red rather than silently believing it mirrors
anything. **To migrate**, replace the step with your own script over the
release's ticket list:

```sh
skitterspec-github spec-sync released "<previous-tag>..<tag>" --json
```

Each ticket row now carries `spec` and `url` (both `null` for a ref no spec has
linked), so the script needs no second lookup. Set whatever GitHub field,
state or release object your process uses from that list. The checkout needs
`fetch-depth: 0` so the previous tag is visible.

### Breaking change 2 — The `releases` block (`deployedField`, `series`) and `release.stages` are retired

The keys are ignored, like any unknown key, so a config carrying them still
loads. `spec-sync doctor` names them as unused config (a `warn`, never a
failure). Delete them when you remove the CI step.

### Breaking change 3 — no state drift

`spec-sync status --remote` and `/spec-status` no longer compare the tracker's
state with the spec's. A ticket someone moved on GitHub is not reported, and
push still resends state only when the spec itself moves. The edited-description
warning is unchanged.

## `@skitterbyte/skitterspec-azure-boards` v1 → v2 (tell, don't track)

Skitterspec now tells Azure Boards about **its own** transitions and nothing
else. It writes nothing about releases or deployments, and it never reads a
ticket's state back.

### Breaking change 1 — The `release create|deployed|complete` verbs are removed

They exit 1 with one line naming `spec-sync released <range> --json`. A pipeline
still calling them goes red rather than silently believing it mirrors
anything. **To migrate**, replace the step with your own script over the
release's ticket list:

```sh
skitterspec-azure-boards spec-sync released "<previous-tag>..<tag>" --json
```

Each ticket row now carries `spec` and `url` (both `null` for a ref no spec has
linked), so the script needs no second lookup. Set whatever Azure Boards field,
state or release object your process uses from that list. The checkout needs
`fetch-depth: 0` so the previous tag is visible.

### Breaking change 2 — The `releases` block (`workItemType`, `series`, `ticketTag`, `deployedField`) and `release.stages` are retired

The keys are ignored, like any unknown key, so a config carrying them still
loads. `spec-sync doctor` names them as unused config (a `warn`, never a
failure). Delete them when you remove the CI step.

### Breaking change 3 — no state drift

`spec-sync status --remote` and `/spec-status` no longer compare the tracker's
state with the spec's. A ticket someone moved on Azure Boards is not reported, and
push still resends state only when the spec itself moves. The edited-description
warning is unchanged.

## `@skitterbyte/skitterspec-jira` v1 → v2 (tell, don't track)

Skitterspec now tells Jira about **its own** transitions and nothing else. It
writes nothing about releases or deployments, and it never reads an issue's
status back.

### Breaking change 1 — no status drift

`spec-sync status --remote` and `/spec-status` no longer compare Jira's status
with the spec's. An issue someone moved on Jira is not reported, and push still
transitions it only when the spec itself moves. The edited-description warning
is unchanged.

### Breaking change 2 — `release.stages` retired

It was accepted and validated before, and never acted on. It is now ignored
like any unknown key, and `spec-sync doctor` names it as unused config (a
`warn`, never a failure). Delete it.

### Also — `released --json` names the spec

Each ticket row now carries `spec` and `url` (both `null` for a ref no spec has
linked), so CI can record a release, for example as a fix version, without a
second lookup:

```sh
skitterspec-jira spec-sync released "<previous-tag>..<tag>" --json
```

## `@skitterbyte/skitterspec` v23 → v24 (hotfix land runs the release itself)

### Breaking change 1 — `spec-env hotfix land` runs its steps, and holds before the carry

`hotfix land` used to print a plan: a `git tag` for the patch-bumped base tag,
the `--also` cherry-picks, and a `git cherry-pick <base>..<branch>` onto main.
The skill ran it by hand, and you pushed the tag yourself.
**It now runs the land itself**, stopping at the first step that fails:

1. **release** — `hotfix.releaseWith` when it is set (see below), otherwise the
   built-in tagger. The release is recorded in `.spec-env/hotfix/<spec>.json`,
   so a re-run reuses it rather than cutting a second one.
2. **push** — the branch, then the tag, to `origin`, **only with `--push`**.
   Without it the run **holds** here: exit 0, both push commands printed, and
   nothing carried. A re-run after you push by hand finds the tag on the remote
   and carries on.
3. **carry** — the branch's commits onto main, **minus the version commit** and
   anything main already has, so the spec's completion commits arrive and main's
   version line does not move. It runs in place when main is checked out and
   clean, through a throwaway worktree when it isn't checked out, and is
   **refused** with the command to run later when main is checked out and dirty.
   A conflict is aborted and names the commit.

`--plan` describes the steps and runs nothing; `--json` reports each step's
outcome. Refusals and failures now exit 1.

**What to change.** Run `skitterspec update` to take the new `/spec-complete`
and `/spec-hotfix`. `/spec-complete` asks before passing `--push`. Anything of
your own that ran `hotfix land`'s printed commands should run the verb itself,
with `--push` once you have decided to deploy.

### Breaking change 2 — a hotfix's worktree waits for `spec-env hotfix finish`

`/spec-complete` used to tear a hotfix down as soon as it had tagged. The branch
is now kept until the deploy is confirmed, because a failed deploy cuts the next
release from the same branch. Run `/spec-complete` again on the landed hotfix,
or `skitterspec spec-env hotfix finish <spec>` directly. It removes the worktree
and deletes the branch only when the tree is clean, a release tag is at HEAD,
and `origin/<branch>` is at HEAD. It names every check that fails, and has no
`--force`.

### New — `hotfix.releaseWith` and a real `hotfix.bump`

- **`hotfix.releaseWith`** is a command run in the hotfix worktree. It cuts the
  release (a version commit and a tag) and prints one JSON line:
  `{"tag","version","baseTag","branch","versionCommit","pushed"}`. skittership
  2.1+ ships one:

  ```jsonc
  "hotfix": { "releaseWith": "node scripts/release-hotfix.cjs --json" }
  ```

  Call node directly, not `pnpm run`, so no run banner reaches stdout. Anything
  but the JSON line is a refusal. Add `--allow-postversion` yourself if your
  package.json has a `postversion` script. `init` and `update` suggest this when
  the script is present, and never write it.
- **`hotfix.bump`** was parsed and ignored; it is now read. `"patch"` (the
  default) is the old behaviour. `"hotfix-suffix"` cuts `X.Y.Z-hotfix.N`,
  continues a base that is already a hotfix tag, and is not blocked by a later
  `X.Y.(Z+1)`. Any other value is refused when `hotfix land` runs.

Extra targets (`hotfix.targets` / `--also`) stay tag-only: they never go through
`releaseWith` and are not pushed.

## `@skitterbyte/skitterspec` v22 → v23 (the engine runs the worktree bootstrap)

### Breaking change — `spec-env up` no longer prints the worktree steps

`spec-env up` (and `spec-env nospec`) used to end with a
`then, in the worktree, run:` block of shell commands: one per seeded file, the
env-file write, each `setup` command, and `docker compose … up -d`. They now end
with one line instead:

```
  then, run:
    skitterspec spec-env bootstrap <name>
```

**`spec-env bootstrap [<spec>]` runs those steps itself**, with the worktree
as its cwd: it seeds the gitignored files, writes `docker.envFile`, runs `setup`
and brings the stack up, in that order. The behaviour is the same as before: it
is idempotent, prints `seeded …` / `exists — skipped` / `not in main — skipped`
per seed, refuses to write through a symlinked env file, and stops at the first
failing step, naming it. `--docs` seeds only. `--plan` describes the steps
without running them, and `--json` reports each step and its outcome.

**Why.** The printed commands had to be copied word for word, and agents did
not copy them faithfully. A project's secrets hook refused any Bash call naming
a `.env` file, so every rewritten seed command was blocked and bootstrap stopped
half-way. The new command line names no file.

**What to change.** The shipped skills already call `bootstrap`; run
`skitterspec update` to take them. Anything of your own that ran the printed
block (a script, or a skill you edited) should run
`skitterspec spec-env bootstrap <name>` after the `git worktree add` instead.
Nothing in `env.config.json` changes.

**If you added a secrets-hook exception for the printed seed commands**, you
can remove it now. Nothing shipped prints them any more.

## `@skitterbyte/skitterspec-azure-boards` v0 → v1 (first release)

Nothing to migrate: this is the distribution's first release. It is a superset
of `@skitterbyte/skitterspec` — install exactly one of the base or one
superset. Coming from the base, run `npx @skitterbyte/skitterspec-azure-boards
update` and run `/spec-azure-setup`
(or `skitterspec-azure-boards spec-sync init-config --org-url … --project …`).

**Coming from `@skitterbyte/skitterspec-linear` or `-jira`** — a repo moving
trackers: swap the distribution, configure Azure as above, set
`refs.foreignPatterns` to the old team key (e.g. `"ERQ-\\d+"`), then push each
backlog and in-progress spec (`/spec-push`, or `spec-sync apply --all
in-progress` and `--all backlog`) to link it to a new work item. Finished specs
keep their old stamps (`linear_identifier`, …) as history; nothing rewrites
them. Old `Refs: ERQ-12` trailers stay in the log, and `spec-sync released`
counts them as `historical` rather than as missing a ref. New commits carry
`Refs: AB#n`. Delete the old `linear.config.json` / `jira.config.json` once the
open specs are linked.

## `@skitterbyte/skitterspec-github` v0 → v1 (first release)

Nothing to migrate: this is the distribution's first release. It is a superset
of `@skitterbyte/skitterspec` — install exactly one of the base or one
superset. Coming from the base, run `npx @skitterbyte/skitterspec-github
update`, make a Projects v2 board for the repo, and run `/spec-github-setup`
(or `skitterspec-github spec-sync init-config --owner … --repo … --project N`).

**Coming from `@skitterbyte/skitterspec-linear` or `-jira`** — a repo moving
trackers: swap the distribution, configure GitHub as above, then push each
backlog and in-progress spec (`/spec-push`, or `spec-sync apply --all
in-progress` and `--all backlog`) to link it to a new issue. Finished specs keep
their old stamps (`linear_identifier`, …) as history; nothing rewrites them.
Old `Refs: SKS-12` trailers stay in the log, and `spec-sync released` counts
them as `historical` rather than as missing a ref. New commits carry
`Refs: #N`. Delete the old `linear.config.json` / `jira.config.json` once the
open specs are linked.

## `@skitterbyte/skitterspec-jira` v0 → v1 (first release)

Nothing to migrate: this is the distribution's first release. It is a superset
of `@skitterbyte/skitterspec` — install exactly one of the base, the Linear
superset, or this one. Coming from the base, run `npx
@skitterbyte/skitterspec-jira update` and then `skitterspec-jira spec-sync
init-config --site-url … --project-key …` (or the `/spec-jira-setup` skill) to
opt into Jira sync. Coming from `@skitterbyte/skitterspec-linear`: the two
supersets share one credentials store and one base workflow, but a repo syncs
to one tracker — swap distributions only if the repo is moving trackers.

## `@skitterbyte/skitterspec` v21 → v22 (a review port per repo, and every render serves)

### Breaking change 1 — `review.serveOnRemote` is now `review.serve`

**Every render now stands the review server up**, and hands back an `http://`
URL instead of a `file://` one. It used to serve only when it detected that you
were reading from somewhere else — and that detection reads three environment
variables, so a plain local terminal got a `file://` page. A `file://` page has
**no server to POST to**, so the verdict buttons on it had nowhere to go: the
press-a-button-and-the-work-continues loop was missing from exactly the sessions
that are easiest to use.

**Which interfaces it listens on is `review.allowNetwork`** — see breaking
change 3, below. The change here is narrower than it looks: `file://` →
`http://127.0.0.1`, a page that opens on the machine holding it and, unlike
`file://`, can answer. Serving more never means listening wider; that is one
setting, and it is not this one.

**What to change.** `review.serveOnRemote: false` is still read as the new
`review.serve: "never"`, so a config that turned serving off keeps working. The
key is renamed because the old name would now claim to govern remote renders
while governing every one of them:

```jsonc
// specs/.core/env.config.json — before
"review": { "serveOnRemote": false }
// after
"review": { "serve": "never" }
```

`serveOnRemote: true` needs no translation — `"always"` is the default and does
what it did. Note what `"never"` costs you: the page falls back to `file://`,
and its buttons copy a command for you to paste rather than sending anything.

**A render that could not serve now says why** — `review.serve is "never"`, or
the failure naming the port to free — on the `open:` line and in `--json` as
`notServed`. A `file://` link with nothing said about it used to be the ordinary
outcome; now it can only mean the ask did not land.

**A spec with no worktree is served too.** A spec you have only just written has
no branch of its own, and the served route used to refuse it — so its page
existed and 404'd. It is now served as its own documents, listed in the index,
and accepts a verdict.

### Breaking change 2 — a review port per repo

**`review.servePort` now defaults to `"auto"`, not `7777`.** A repo that does
not pin the key moves to a port derived from its own path —
`7700 + hash(realpath(repoRoot)) % 100` — the first time `spec-env review serve`
starts after the upgrade.

**The one-time break is a link, and only a link.** A review page open on a
phone at that moment points at `7777`, and `7777` is no longer this repo's
server. The verdict you press there goes nowhere. **Re-render the page** —
`/spec-diff`, or `/spec-next`'s own render — and the new link works. Nothing on
disk is lost, no pass is dropped, and this happens once.

**Why not simply keep 7777.** It was shared by every repo on the machine, so the
second repo to start was refused, whoever hit that passed `--port`, and the
links they had already handed out pointed at another repo's daemon — a `404`,
reported in a grey line in the page footer. A derived port is stable for a given
tree across a restart, a reboot and a `--stop`, which is what a link handed out
yesterday needs.

### To keep a fixed port

Pin it, and nothing derives:

```jsonc
// specs/.core/env.config.json
"review": { "servePort": 7777 }
```

An explicit number always wins, exactly as it did before. Pin one when you want
a port you can memorise, or when two repos happen to derive the same one — a
hundred slots is a small chance of that, not no chance, and the server still
refuses a busy port rather than moving itself aside.

`spec-env review serve --status` now prints the port **and which of the three chose it** —
`--port`, `review.servePort`, or the derivation.

### Breaking change 3 — the reader no longer decides the bind: `review.allowNetwork` does

**Two new keys, and one of them changes a default.** The engine used to guess
where you were reading and pick a surface for you. It guessed wrong three
separate ways in one day — a `file://` page on a session detected `unknown`, a
LAN URL for a phone that had left the network, and an address that changed
underneath a reader when detection flipped mid-session. So it stopped guessing:
every render now lists every tier, labelled, in a fixed order.

```jsonc
// specs/.core/env.config.json — the new keys, with their defaults
"review": {
  "allowNetwork": true,   // the server binds every interface, so the page opens on your phone
  "allowRemote": false    // publishing is permitted at all — it permits, it never publishes
}
```

**`allowNetwork` defaults to `true`, and that is the behaviour change to read before upgrading.**
Before, a local or unknown reader got a loopback bind and a
remote one got every interface; now the setting decides, and its default is the
wide bind — which is what a remote reader already got, applied to every render.
The URL still carries the **serve token**, 48 random bits minted per server,
which remains the only thing deciding who can POST a verdict. A machine you
would rather not expose sets `"allowNetwork": false`, and `network:` then reads
`off` with the command that turns it back on.

**`allowRemote` defaults to `false`** and permits publishing without performing
it — a published page is one skitterspec cannot delete, so it stays an explicit
ask either way.

**`review.reader` still exists** and now decides only how a page's location is
*worded*. It no longer chooses the bind and no longer chooses which tiers appear.

### `/spec-remote-review` — a new slash command

Toggles `review.allowRemote`, and takes `on`/`off` when you would rather say
which. It exists because a render's `remote:` line has to name something you can
act on, and `skitterspec spec-env review allow remote` is not what anyone
reconstructs from a page they are reading on a phone. `init` and `update`
install it with the other commands; like them it is user-only, so nothing but you
can run it.

**It writes `specs/.core/env.config.json` in the primary checkout** — a
committed file, so it changes for everyone who pulls and leaves that tree dirty.
The engine says so when it does.

## `@skitterbyte/skitterspec-linear` v18 → v19 (tell, don't track; hotfix land runs the release itself)

Skitterspec now tells Linear about **its own** transitions and nothing
else. It writes nothing about releases or deployments, and it never reads a
ticket's state back.

### Breaking change 1 — The `spec-sync stage` verb is removed

It exits 1 with one line naming `spec-sync released <range> --json`. A pipeline
still calling it goes red rather than silently believing it mirrors
anything. **To migrate**, replace the step with your own script over the
release's ticket list:

```sh
skitterspec-linear spec-sync released "<previous-tag>..<tag>" --json
```

Each ticket row now carries `spec` and `url` (both `null` for a ref no spec has
linked), so the script needs no second lookup. Set whatever Linear field,
state or release object your process uses from that list. The checkout needs
`fetch-depth: 0` so the previous tag is visible.

### Breaking change 2 — `release.stages` (the deployment ladder) is retired

The keys are ignored, like any unknown key, so a config carrying them still
loads. `spec-sync doctor` names them as unused config (a `warn`, never a
failure). Delete them when you remove the CI step.

### Breaking change 3 — no state drift

`spec-sync status --remote` and `/spec-status` no longer compare the tracker's
state with the spec's. A ticket someone moved on Linear is not reported, and
push still resends state only when the spec itself moves. The edited-description
warning is unchanged.

**A ladder rung no longer reads as `complete`.** Where a state was a
`release.stages` rung, the live `spec-sync list` now shows it as unmapped. To
keep it reading as finished, list it as an alias:
`"complete": ["Done", "On Test"]`. `init-config --stage` is gone too, and is
refused as an unknown flag.

### Also — hotfix land runs the release itself

The same change as `@skitterbyte/skitterspec` v23 → v24 above — this
distribution composes the same engine. Read that entry; nothing here is
Linear-specific.

## `@skitterbyte/skitterspec-linear` v17 → v18 (the engine runs the worktree bootstrap)

The same change as `@skitterbyte/skitterspec` v22 → v23 above — this
distribution composes the same engine. Read that entry; nothing here is
Linear-specific.

## `@skitterbyte/skitterspec-linear` v16 → v17 (a review port per repo, and every render serves)

The same two changes as `@skitterbyte/skitterspec` v21 → v22 above — this
distribution composes the same engine. Read that entry; nothing here is
Linear-specific.

**If you are coming from v15, read the v15 → v16 entry below as well.** 16.0.0
was bumped in the repo and never published, so npm went 15 → 17 and both
entries apply to you.

## `@skitterbyte/skitterspec-linear` v15 → v16 (assignment is on by default)

### Breaking change

**A spec's Linear issue is now assigned to whoever is building it.**
`sync.fieldOwnership.assignee` defaults to `"push"`; it was absent
before, and absent meant inert. From this version `/spec-start` stamps the
developer on the spec and the push assigns the issue, and `/spec-complete`
releases it — on every repo that has not said otherwise.

**To decline it**, one line in `specs/.core/linear.config.json`:

```jsonc
"sync": {
  "fieldOwnership": {
    "assignee": "none"
  }
}
```

`none` is a new value in the ownership enum (`both|pull|push|none`) and means
*this repo does not own the field*: nothing is written, no hash is recorded in a
snapshot, and `spec-sync status` prints no assignee line — identical in every
respect to the old behaviour of never listing it. It has to be a value rather
than an omitted key, because the map merges **per key** onto the defaults: once
a field is owned by default, there is nothing an absent key can subtract.

**An explicit `"assignee": "push"` you already had is now redundant and harmless.**
Nothing rewrites it and nothing needs to.

### It cannot overwrite a PM's triage, and that is by construction

The concern this default has to answer is whether upgrading re-assigns or
un-assigns issues someone else owns. It cannot, for two reasons that predate it:

- **A spec that records no assignee sends none.** Only a spec the repo itself
  stamped is ever pushed, so an issue a PM assigned in Linear is left alone.
- **A snapshot with no assignee key means "never pushed", not "was null".** Every
  spec linked before this existed has exactly such a snapshot, and the diff emits
  a *clear* only against an assignee it has a recorded hash for.

So the flip widens who gets **assigned** — specs you start from now on — and
cannot widen who gets **unassigned**. There is a regression test pinning this
(`sync-assignee-projection.test.js`, "THE UPGRADE CASE").

### `spec-sync init-config --assign` is gone; `--no-assign` replaces it

The flag's meaning inverted with the default, so it is removed rather than kept
as a silent no-op — a flag that still parses and does nothing would read as
"assignment configured" to anyone who wrote it before v16. `--assign` now fails
as an unknown flag, which is the louder and more useful answer. `--no-assign`
writes the `"none"` opt-out above.

### `spec-sync assign` now refuses a field the repo does not own

Previously it stamped the frontmatter in any repo and printed
`next: push it, so Linear agrees` — while `toFieldSet` dropped the field, so the
push never carried it. It now refuses, naming `sync.fieldOwnership.assignee` and
the value that enables it. Only `/spec-claim` enforced this before, so a script
or a direct CLI call got the untrue sentence.

## `@skitterbyte/skitterspec` v20 → v21 (the gate installs, and asking implies waiting)

If you upgraded to v20 and the commit gate never once fired, this is why. Two
independent bugs, either of which alone made it a no-op.

### Breaking change

**The hook ships as `.claude/hooks/review-gate.cjs`**, renamed from
`review-gate.js`. The script is CommonJS and it is copied *into your* project,
where your `package.json` decides how node parses a `.js` — so in any
`"type": "module"` project it died on its own first `require`, printing a stack
trace on **every Bash tool call**. `.cjs` settles the parse mode at the file,
which is the only place independent of the one file skitterspec does not
control. An ESM rewrite would have inverted the same problem onto CommonJS
projects, which are still the default for anything with no `"type"` set.

The upgrade migrates you: your existing `PreToolUse` entry has its path
**rewritten in place** — so a wrapper, a flag or a different interpreter you
added all survive — and the retired `review-gate.js` is deleted. If you edited
that file yourself it is **kept**, with a warning, and left for you to remove.

**Check whether you already had a `review-gate.cjs` of your own.** `.cjs` is the
obvious way to work around the v20 crash, so anyone who fixed it by hand most
likely picked this exact filename — and this upgrade is the moment skitterspec
starts managing that path. A file already sitting there is **kept**, the real
hook is therefore never installed, and `review-gate.js` is pruned out from under
it. A hand-written shim that only `require`d the old script then fails open, so
the gate is silently absent under an update that reported success.

Two lines settle it:

```
head -3 .claude/hooks/review-gate.cjs        # ours opens with a 'use strict' + a doc comment
npx @skitterbyte/skitterspec update --check  # a line naming this path means yours was kept
```

If it is yours, take ours — `npx @skitterbyte/skitterspec update --force`, or
delete the file and re-run `update`. Later versions report this case in its own
words rather than as `your edit — kept`, but the manifest records the path after
the first upgrade, so that wording cannot reach anyone who has already run one.

### Bug fix

**`skitterspec update` now registers the hook.** v20's notes said `init` and
`update` both did; only `init` did. `update` copied the script, reported
`created: .claude/hooks/review-gate.js`, and wired nothing — so every project
that upgraded into v20 got a hook file and no hook, with nothing saying so.

### What to do

1. **Upgrade** — `npx @skitterbyte/skitterspec update`.
2. **Commit `.claude/settings.json` and `.claude/hooks/review-gate.cjs`**, and
   the deletion of `.claude/hooks/review-gate.js`. A hook only a fraction of the
   team has is a gate that holds for a fraction of the team.
3. **Check it is actually on** — the update reports
   `updated: .claude/settings.json (review-gate hook)` the first time, and
   `unchanged` afterwards. If it says neither, your settings file could not be
   parsed; it was left untouched and the hook is not registered.

### Behaviour change — a bug fix and a hotfix now owe a verdict

**`/spec-bug` and `/spec-hotfix` now arm the review gate**, as `/spec-next`
already did. Both render the page at the end of red→green work, and both now
wait for your verdict instead of finishing — so in that spec's worktree a
`git commit` is **refused** until one of two things happens:

- you send a verdict from the page (or `/spec-reviewed` picks up one already
  waiting), or
- you run `skitterspec spec-env review skip "<reason>"`, which records the
  decision to move on.

The gate is still only armed by work that **finished**, it still fails open on
every cannot-tell, and `review.required: false` in `specs/.core/env.config.json`
still turns it off for a project.

**Why.** Those two skills used to render the page, ask *"want a written review
before you commit?"* and finish with nothing watching. A verdict pressed on that
page sat in the holding area until someone typed `/spec-reviewed` — which they
had no reason to do, because the run had said the page was *ready* rather than
that it was *waiting*. Two verdicts were stranded that way on one spec, and the
second existed only because the first appeared to do nothing.

### New, and not breaking — the `Continue` verdict

**A page rendered part-way through a run offers `Continue`** — *I have read it,
carry on* — instead of the committing buttons, via
`spec-env review <spec> --buttons midrun`. The default is unchanged, so a caller
that passes nothing renders exactly the page it rendered before. `Continue` can
never clear an armed gate: that still takes a committing verdict or a recorded
skip.

Nothing else changes: `review.required` still defaults to `true`, and the engine
and `/spec-next` held the gate throughout regardless of the hook.

## `@skitterbyte/skitterspec-linear` v14 → v15 (the gate installs, and asking implies waiting)

The same change as `@skitterbyte/skitterspec` v20 → v21 above — this
distribution composes the same lifecycle skills. Read that entry; nothing here
is Linear-specific.

## `@skitterbyte/skitterspec` v19 → v20 (a phase owes a verdict)

### Breaking change

**A phase that has ended now refuses to go further until you send a verdict.**
`/spec-next` **arms** a gate when it finishes a phase and renders its review
page. While it is armed, two things refuse:

- `/spec-next` will not build the next phase.
- `git commit` inside **that spec's own worktree** is blocked by a harness hook
  — which is what covers a bare `git commit`, a chained command, and
  skittership's `/commit` without skitterspec editing any of them.

Exactly two things clear it, and both are one command:

```
# press Commit or Commit & Continue on the review page — or:
skitterspec spec-env review skip "none: additive, nothing to revert"
```

The skip is deliberately not silent: the reason goes into the review outcome
log, on the same reasoning as the `Gating:` header — a reason is a decision a
reviewer can argue with, where silence is an oversight.

**It is on by default** wherever isolation is configured (`env.config.json`
present). To turn it off for a project, add to `specs/.core/env.config.json`:

```json
{ "review": { "required": false } }
```

Three things keep it a push rather than a wall, and they are worth knowing
before you reach for that setting. It is armed **only by a phase ending**, so a
mid-phase `/spec-diff` owes nothing. The exit is always one command. And it
accuses only on a positive signal — no engine, an unreadable payload, a commit
on the base branch or in another spec's tree, a repo with no isolation: every
cannot-tell lets the commit through.

### Breaking change

**`.claude/settings.json` is now written by the installer.** `skitterspec init`
and `skitterspec update` copy the hook script and register it as a `PreToolUse`
hook in your project's **committed** settings file. (In v20 `update` copied
without registering, and the script was named `review-gate.js` — both fixed in
v21; read that entry above if you are landing on the current release.) That is a
tracked file in most repos, so expect it in `git status` after upgrading — and
commit it, because a hook only a fraction of the team has is a gate that holds
for a fraction of the team.

A settings file that cannot be parsed is **reported and left alone**, never
rewritten. The hook is an extra layer: the engine and `/spec-next` hold the gate
without it.

### The review page can now reach your session — deliberately

This inverts an invariant the docs used to state outright: *a device that
reaches your page cannot reach your conversation*. It no longer holds, and the
change is the point. `/spec-next` now ends a phase by rendering the page and
**waiting** on it, so the button you press is what carries the work on — there
is no command to remember.

What replaced the old guard is two mechanisms and one rule:

- **The serve token** — 48 random bits in the URL path, minted per server —
  decides who can POST at all.
- **The wait window** — only a pass that arrives *while the session is waiting*
  is claimed for you, and two arrivals refuse rather than pick one.
- Outside that window nothing is claimed unasked. `/spec-reviewed`, or
  `/spec-reviewed 324199` to name one exactly, is still how a pass sent when
  nobody was waiting gets picked up — and it is still user-only, so the model
  cannot claim a pass on its own.

A `file://` page has no server to talk to, so it copies and you paste, exactly
as before.

### What to do

1. **Upgrade** — `npx @skitterbyte/skitterspec update`.
2. **Commit `.claude/settings.json` and the hook script.** Both are new in your
   working tree after the update.
3. **Nothing else to configure.** `review.required` defaults to `true` and
   `review.commitWith` defaults to `/commit`; neither needs adding unless you
   are changing it.

## `@skitterbyte/skitterspec-linear` v13 → v14 (a phase owes a verdict)

The same change as `@skitterbyte/skitterspec` v19 → v20 above — this
distribution composes the same lifecycle skills. Read that entry; nothing here
is Linear-specific.

## `@skitterbyte/skitterspec` v18 → v19 (starting a spec offers phase 1)

### Breaking change

**skitterspec now requires Node 22.13 or newer.** `engines.node` was `>=18`, and
that floor was a claim nobody was testing: the test suite cannot run without an
install, and pnpm 11.11 — the package manager this repo pins — itself requires
22.13. A floor CI cannot exercise is a promise rather than a guarantee, so it was
raised to the version the toolchain actually needs.

On Node 18 or 20, `npm install` now warns — or fails, under `engine-strict`.
Upgrade Node, or stay on v18 of skitterspec. Nothing in your config changes
either way.

### Releases now carry provenance

Every release from v19 onwards is built and signed by GitHub Actions through npm
Trusted Publishing, so no publish token exists anywhere to be leaked. Each
published version carries a signed attestation you can verify back to the commit
it was built from:

```
npm view @skitterbyte/skitterspec@19.0.0 dist.attestations
```

Nothing to do — it is a property of the package you receive.

### Breaking change

**`/spec-start` no longer pushes the spec's branch.** It provisions the worktree
and commits the spec's move to `in-progress/` exactly as before, and then stops.
Publishing is yours to do, whenever you want the work somewhere other than your
machine:

```
git -C <worktreePath> push -u origin <branch>
```

Two things change for you, and neither is in your config:

- **Spec branches stop appearing on the remote.** Nothing is lost — the branch
  and its commits are in the worktree — but a branch you have not pushed is on
  one machine only, and that is now the default rather than something the
  tooling quietly undid.
- **Cancelling a spec with unpublished work now refuses.** `/spec-cancel` has
  always respected `guards.refuseTeardownIfUnpushed`, but the guard could never
  fire while provisioning published every branch. It fires now, at the one moment
  it was written for: the work really is about to be destroyed, and the worktree
  is the only copy. `/spec-cancel` names both ways out — publish the branch and
  re-run, or `spec-env down <name> --force` accepting the loss. Nothing was
  removed from your config and nothing needs adding to it.

The justification for the old behaviour does not survive reading, which is why
it went rather than becoming a setting: it claimed to fire the tracker's branch
automation, and that needs `{identifier}` in `branch.pattern`, which the shipped
default does not carry. `/spec-bug` never pushed and `/spec-hotfix` forbids it,
so this also makes the three consistent.

**The `open.command` config key is gone.** It was the editor/terminal-agnostic
opener — `code {worktreePath}`, a `tmux` command, a `warp://` deeplink — that
`/spec-start` ran when it could not move your session into the worktree.

**Leaving it in `env.config.json` is harmless and silent** — which is the part
to watch. The config merge copies known keys only, so a leftover `open` block is
ignored rather than rejected: nothing errors, and your editor simply stops
opening. If you set it deliberately, that absence is the only signal you get.

**`/spec-start` no longer moves your session into the worktree either.** It
provisions the worktree, does the housekeeping there, prints the path, and stops.
This **supersedes the "opens a session in it" half of v17 → v18 below** — the
branch still never leaves its worktree, but nothing tries to relocate your shell
to reach it.

| v18 | v19 |
|-----|-----|
| Three paths through `/spec-start`: enter the session, or fall back two ways | **One path.** Provision, bootstrap, print the path. |
| Reaching the work meant getting a shell or a window into the worktree | **`/spec-diff`** renders the worktree's diff as a page you read anywhere |
| `open.command` opened an editor on the fallback path | Removed. Nothing opens anything. |

### What replaced it

**`/spec-diff`** — a new skill, and the reason the opener had nothing left to do.
A phase is built in its own worktree, so `git diff` in your terminal answers
about the base branch. `/spec-diff` collects that worktree's changes with
`git -C` and writes a self-contained HTML page: whole-file context that folds
away, a file tree, untracked files included. Open it locally, or publish it and
read it on a phone.

The page lands in `.spec-env/reviews/<spec>.html` (gitignored), and
**the diff never passes through the model** — so it costs no context tokens
however large it is. The optional *written* review is the part that costs, and it
is offered rather than assumed. `/spec-next` writes the page at the end of every
phase. Beneath it, `skitterspec spec-env review <spec> [--branch]` is the engine.

### `/spec-start` lands you in the worktree, and offers phase 1

Two changes to the same moment. In `worktree` mode `/spec-start` used to
provision the branch, print the path and leave your session where it was; opening
a session in the worktree was then yours to do. It now
**moves your session into the worktree** as part of bootstrapping it, and asks
whether to build phase 1:

```
worktree ready — this session is now in it:
  ../myrepo-wt/sort-inbox

build phase 1 now?
  yes -> carries on into /spec-next
  no  -> you are already there; type /spec-next whenever you like
```

**Your shell will not be where it was.** A session that was on `main` in the
primary checkout is standing in the spec's worktree afterwards, on the spec's
branch — so the next command you type runs there. That is the point of it, and it
is still a real change to plan for. The move is a plain `cd`: nothing prompts you
for approval, nothing opens a new terminal or window, and your primary checkout
is untouched and still on the base branch.

**`/spec-next` needs no argument now.** Say **yes** and `/spec-start` carries on
into a bare `/spec-next`; say **no** and typing `/spec-next` an hour later does
the same thing, because you are already standing in the right place. Neither is
assumed, because provisioning is cheap and reversible while a phase build is
neither.

**This is not a loosened refusal.** A bare `/spec-next` still refuses to build a
spec it is not standing in, exactly as before — what changed is where you are
standing, not how weakly the rule reads. `--worktree <path>` survives beside it as
the explicit way to build a spec you are *not* in, and a path you pass is still
not a path anything guessed.

**Leaving is a `cd` too.** `/spec-complete` and `/spec-cancel` delete the
worktree, which is now the directory you are standing in, so both tell you to `cd`
to the primary checkout first. `git worktree remove` **succeeds** on the tree you
occupy rather than refusing — the teardown looks fine and every command after it
dies with `Unable to read current working directory`.

**The `--worktree` build checks itself.** On that path, `/spec-next` first records
what your primary checkout looked like, and afterwards reports anything that
appeared in it — the signature of a relative path that missed the worktree. It
reports rather than accuses: it cannot know who wrote a file, so it names both
readings and deletes nothing.
`skitterspec spec-env resolve <spec> --record-primary` and
`--assert-primary-clean` are the engine underneath, usable on their own.

### What to do

1. **Upgrade** — `npx @skitterbyte/skitterspec update`.
2. **Delete the `open` block from `specs/.core/env.config.json`**, if you have
   one. Optional — it is ignored either way — but leaving it implies a setting
   that no longer does anything.
3. **Answer the question `/spec-start` now asks.** In `worktree` mode it offers
   phase 1 before it finishes. Take the offer and it is built there and then;
   decline and you are left standing in the provisioned worktree, free to type
   `/spec-next` whenever you like. Both endings are fully supported — decline when
   the phase is a big one and you would rather spend a fresh context on it.
4. **Expect your shell to move, whichever you answer.** Anything you had queued
   for the primary checkout — a `git` command, a script, a relative path — now
   runs in the worktree instead. `cd` back when you want the base branch, and note
   that `/spec-complete` and `/spec-cancel` require exactly that before they tear
   the worktree down.
5. **Use `/spec-diff` to read the work** rather than reaching for a terminal in
   the worktree. It is gated on nothing — half a phase, a hand edit, or a
   colleague's branch are all ordinary inputs.

`checkout` mode is unchanged.

## `@skitterbyte/skitterspec-linear` v12 → v13 (starting a spec offers phase 1)

The same change as `@skitterbyte/skitterspec` v18 → v19 above — this
distribution composes the same lifecycle skills. Read that entry first.

### Breaking change

**`spec-sync push` is now `spec-sync plan`.** The verb computes a create/update
plan and performs no network I/O; `spec-sync apply` is what writes to Linear.
Calling it `push` put three unrelated things behind one word — this verb, the
`/spec-push` skill, and `git push` — and it was the one that pushes nothing.

```
skitterspec spec-sync plan <spec> --workspace-states <file> --json > plan.json
skitterspec spec-sync apply <spec> --plan plan.json
```

The old name is **not** aliased. It is recognised and exits 1 naming its
replacement, so a script that calls it fails loudly with the fix in the message
rather than drifting on a name that will be removed later.

**Your `linear.config.json` needs no change.** The `"push"` values under
`sync.fieldOwnership` — `assignee: "push"`, `description: "push"`,
`workflowState: "push"` — are a different vocabulary: they name a direction of
ownership, not a subcommand. They are untouched and still mean what they meant.
Do not search-and-replace `push` in your config.

### What else is here

**One thing here is Linear-specific.** `/spec-start` now pushes to Linear itself,
right after it commits the spec's move to `in-progress/`. It used to push nothing
and leave the mirror to the refresh `/spec-next` runs — immediate in `checkout`
mode, but in `worktree` mode hours away or never. Until it came, the issue sat in
its old workflow state with nobody assigned while the repo read `in-progress`
with a developer on it. Expect one more Linear call per `/spec-start`, and expect
the issue to be current the moment the spec is in flight. Nothing else changes:
sync is still one-way, and an unlinked spec is still skipped rather than minted.

## `@skitterbyte/skitterspec` v17 → v18 (a spec is built in its own worktree)

### Breaking change

**`/spec-start` no longer moves the branch into your checkout.** In `worktree`
mode it provisions the spec's worktree, does the housekeeping there, opens a
session in it, and stops. The spec is built where it was provisioned — which is
what worktrees are for, and why `main` stays free.

This **supersedes the "one checkout holds one spec in flight" rule** described
under v16 → v17 below. That rule was a consequence of moving the branch into the
primary checkout; with the move gone, so is the restriction:

| v17 | v18 |
|-----|-----|
| `/spec-start` refused while another spec held your checkout | In `worktree` mode it only requires a **clean tree**. Several specs in flight is what the mode is for. |
| Starting a spec took two invocations, with a `/spec-live <name>` you typed in between | **One invocation.** No hand-off command, no re-run. |
| `/spec-live main` was one of the ways out of the gate | The ways out are `/spec-complete` and `/spec-cancel`. Parking to free a workbench is a one-workbench answer, and only `checkout` mode holds one spec now. |

**`/spec-live` is for testing only** — reusing your running dev server to reach a
spec at the canonical URL. It was never meant to be how work gets started, and no
lifecycle skill calls it.

`checkout` mode is unchanged: the branch is built in the primary checkout, the
gate still requires the workbench free, and `/spec-start` carries straight on
into phase 1 in the same session.

### What to do

1. **Upgrade** — `npx @skitterbyte/skitterspec update`.
2. **Expect a session, not a swap.** After `/spec-start` in `worktree` mode, run
   `/spec-next` from the session it opens in the worktree. `/spec-next` builds
   the spec it is *standing in* and refuses to build one from elsewhere.
3. **Nothing to configure.** `spec.companionPaths` in `env.config.json` is new
   and optional — it names paths that belong to a spec alongside its own folder
   (a tracker's per-spec snapshot), so `/spec-start` can commit them together.
   Empty by default; `/spec-linear-setup` sets it for you.

## `@skitterbyte/skitterspec-linear` v11 → v12 (a spec is built in its own worktree)

The same change as `@skitterbyte/skitterspec` v17 → v18 above — this
distribution composes the same lifecycle skills. Read that entry; nothing here
is Linear-specific.

## `@skitterbyte/skitterspec` v16 → v17 (`/spec-go` splits in two)

### Breaking change

**`/spec-go` is removed.** It did two jobs — set an environment up, and build a
phase — and the seam between them is where the worktree hand-off hurt: you ran
the same command twice, once to provision and once, from another session, to
build. They are now two commands with one job each:

| Removed | Use instead |
|---------|-------------|
| `/spec-go <name>` (first run — start a spec) | **`/spec-start <name>`** — puts the spec in flight on this checkout, moves it to `in-progress`, then builds phase 1. |
| `/spec-go` (later runs — build the next phase) | **`/spec-next`** — builds the next phase of whichever spec is in flight. Re-run it per phase. |
| `/spec-go --here` | **Nothing — `/spec-start` *is* here.** It puts the branch in the checkout you are in, which is what the flag was reaching for. |

**One checkout holds one spec in flight.** `/spec-start` refuses while another
spec holds your checkout, naming it and the three ways to free the workbench
(`/spec-complete`, `/spec-cancel`, or `/spec-live main` to park it). It will not
stash, commit or switch on your behalf — moving unfinished work is a decision,
not a side effect.

**`/spec-next` refuses when nothing is in flight** rather than guessing a spec
from the conversation. It writes real code; a wrong guess produces commits on a
branch nobody asked for.

### What to do

1. **Upgrade** — `npx @skitterbyte/skitterspec update` removes the retired
   `/spec-go` skill and installs the two replacements. A `/spec-go` you edited
   yourself is kept with a warning rather than deleted; remove it by hand.
2. **Retrain the muscle memory** — `/spec-start <name>` to begin, `/spec-next` to
   carry on, unchanged `/spec-complete` to finish.
3. **Providers**: the `spec-go-start` seam is now **`spec-next-start`**. A
   provider distribution must rename its fragment file to match, or the build
   fails on an orphaned seam.

## `@skitterbyte/skitterspec-linear` v10 → v11 (`/spec-go` splits in two)

The same change as `@skitterbyte/skitterspec` v16 → v17 above — this
distribution composes the same lifecycle skills, so `/spec-go` is removed here
too and replaced by `/spec-start` + `/spec-next`. Read that entry; nothing here
is Linear-specific. (Backfilled: the base entry was written when the change
landed and this one was missed.)

## `@skitterbyte/skitterspec-linear` v9 → v10 (`push` validates your issue states)

**`spec-sync push` now refuses to run until the configured `states` names have been checked against your Linear workspace.** The check itself is not new — it
already existed on `spec-sync status --workspace-states` — but it was advisory,
and skipping it sent a state name Linear **silently ignores**: the description
lands, the issue never moves, and nothing errors. The base
`@skitterbyte/skitterspec` is unaffected.

### Breaking change

| | v9 | v10 |
|---|-----|-----|
| `spec-sync push <spec>` | runs | **exits 1** unless `--workspace-states <file>` or `--skip-state-check` is passed |
| A configured state absent from the workspace | pushed, silently no-op | **exits 1**, naming the workspace's real states |

`/spec-push` handles this for you — it fetches the workspace's issue
workflow-state names over MCP and passes them on. **Nothing changes if you drive sync through the skill.** Only a direct CLI caller needs updating.

### What to do

1. **Using `/spec-push`?** Nothing. Run `update` and carry on.
2. **Calling `spec-sync push` from CI or a script?** Supply the workspace's issue
   workflow-state names as a JSON array and pass the file:

   ```sh
   # names come from your Linear workspace, e.g. via the MCP server or the API
   echo '["Backlog","Todo","In Progress","Done","Canceled"]' > states.json
   skitterspec spec-sync push my-spec --workspace-states states.json --json
   ```

   Or opt out deliberately with `--skip-state-check`. Don't reach for it to get
   past a *failing* check — that check is the only thing standing between you and
   a push that moves nothing.
3. **If the check refuses,** it tells you what your workspace actually has and,
   where the lifecycle bucket makes it unambiguous, which name to use:

   ```
   spec-sync push: refusing — configured state name(s) not in the workspace

     states.complete: "Done" is not an issue state in this workspace
       use "Completed" instead

     available: Backlog, Todo, In Progress, Completed, Canceled
   ```

   Fix `specs/.core/linear.config.json` → `states`. `/spec-push` will offer to
   apply the fix for you.

### Also in v10 (not breaking)

- **A pre-9.0 mirror is detected before it can be orphaned.** A spec still
  carrying `linear_project_id` / `linear_milestone_id` reads as unlinked to v9+,
  so `push` would emit an all-creates plan and abandon the live mirror. The plan
  now carries a `legacy` field naming how many objects that would strand, and
  `/spec-push` stops. **If you skipped the v8 → v9 migration below, read it now** —
  this is the guard that catches you, not a substitute for it.
- **`update` says what it skipped** — each `customized (kept)` file now reports
  `+added −removed`, with `--diff` to see the upstream changes you declined.
- **This guide now ships inside the package** (it wasn't in the published tarball
  before v10 — `files` listed only `bin`/`src`/`assets`).

## `@skitterbyte/skitterspec-linear` v8 → v9 (a spec is an Issue, phases are sub-issues)

**v9 remaps the Linear mirror.** A spec is now a Linear **issue** (not a Project),
each phase a **sub-issue** (not a Milestone), and **tasks are no longer synced**
(they stay in the repo phase files). This collapses a large spec from ~1 project +
N milestones + dozens of task-issues down to **one issue + one sub-issue per phase**. The base `@skitterbyte/skitterspec` is unaffected (still v15).

### Breaking changes

| Area | v8 | v9 |
|------|-----|-----|
| `linear.config.json` → `mapping` | `{specFolder:"project", phases:"milestone", tasks:"issue"}` | `{specFolder:"issue", phases:"subissue", tasks:"none"}` |
| `linear.config.json` → `linear` | `initiativeId` | `projectId` (the project picker's default) |
| `linear.config.json` → `states` | Linear **Project** statuses (e.g. `Completed`) | Linear **issue** workflow states (e.g. `Done`) |
| `linear.config.json` → `sync.fieldOwnership` | `{description, milestones, tasks, workflowState}` | `{description, subIssues, workflowState}` |
| Phase frontmatter | `linear_milestone_id` | `linear_issue_id` (the sub-issue id) |
| Overview frontmatter | `linear_project_id` + `linear_identifier` | `linear_identifier` (the spec issue) |
| Last-pushed snapshot | `{project, milestones, issues}` | `{issue, subIssues}` |

### What to do

1. **Upgrade and re-run `update`:** `npx @skitterbyte/skitterspec-linear update`.
   It refreshes the skills, the `linear.config.md` / `SETUP.md` docs, and the
   config example.
2. **Edit `specs/.core/linear.config.json`** to the new keys above (or delete it
   and re-copy `linear.config.json.example`). Point `states` at your workspace's
   **issue** states; set `linear.projectId` if most specs belong to one Project —
   it pre-selects the picker's default rather than fixing every spec there.
3. **Optionally add `intake`** to start specs from issues someone else filed:

   ```jsonc
   "intake": {
     "label": "web-app",      // the inbox `/spec --from-issue` browses
     "bugLabels": ["bug"]     // issues with these route to /spec-bug
   }
   ```

   Without it, `/spec SKI-123` still adopts an issue by id; only the browsable
   inbox and the bug routing need the labels.
4. **Existing pushed specs:** the snapshot format changed, so the first
   `/spec-push` after upgrading **re-creates** the mirror (a fresh issue +
   sub-issues). Delete any stale `specs/.core/linear-base/*.base.json` and the old
   `linear_project_id` / `linear_milestone_id` frontmatter first. If you were
   pre-first-push, there's nothing to reconcile.
5. **Task-level issues** created under v8 are no longer managed by the sync —
   close or repurpose them in Linear by hand.

## `@skitterbyte/skitterspec-linear` v7 → v8 (sync goes one-way; `/spec-pull` removed)

**v8 made sync one-way.** The repo became the sole source of truth and Linear a
**generated mirror**: content is pushed up, never read back or merged. The
three-way merge engine and everything that fed it were retired.

### Breaking changes

| Area | v7 | v8 |
|------|-----|-----|
| Skills | `/spec-status`, `/spec-push`, **`/spec-pull`** | `/spec-status`, `/spec-push` |
| `spec-sync` subcommands | `normalize`, `push`, `status`, **`pull`** | `normalize`, `push`, `status`, **`record`** |
| Sidecar | a three-way merge base | the **last-pushed snapshot** (`record` writes it) |
| `sync.fieldOwnership` | `pull` / `both` values were load-bearing | still parsed; nothing is pulled |

### What to do

1. **Drop `/spec-pull` from any workflow that calls it.** There is no
   replacement: editing the mirror in Linear is no longer an input. A person
   editing the issue will see it overwritten by the next push.
2. **Replace `spec-sync pull` in scripts with `spec-sync record`** — it writes the
   snapshot from the current repo files after a push is applied.
3. **Delete stale merge-base sidecars** under `sync.baseDir`; the first push after
   upgrading writes the new snapshot format.

## `@skitterbyte/skitterspec-linear` v1 → v7 (no breaking changes)

Every major in this range was a **routine version bump**, not a breaking
contract. The skills (`/spec-status`, `/spec-push`, `/spec-pull`) and the
`spec-sync` subcommands (`normalize`, `push`, `pull`, `status`) were identical at
v1 and at v7. Upgrading anywhere inside this range needs **no action** beyond
re-running `update`.

One thing did change quietly, at **v4**: `sync.fieldOwnership` lost its
`milestones`, `phaseBodies`, `acceptanceCriteria` and `taskBreakdown` entries when
that detail moved inside `description`. A config still listing them does not
error — unknown keys merge in and *join the compared set* — so remove them if
you have them, or they will be compared against fields that no longer exist.

## `@skitterbyte/skitterspec` v3 → v16 (no breaking changes)

**Nothing in this range requires action.** Thirteen majors sounds like thirteen
migrations; it was one habit. Every release in this period was cut as a major
bump regardless of size (see `RELEASING.md`), and the base package's contract
never broke: **no skill was ever removed and no CLI flag was ever removed** — the
surface only grew. The spec folder layout
(`.core`/`backlog`/`in-progress`/`complete`/`cancelled`) is unchanged throughout.

The `feat(sync)!` commits that appear in this window changed
`@skitterbyte/skitterspec-linear`, which ships separately; the base was bumped
alongside it in lockstep. If you are on the **superset**, read the provider
entries above — those are the ones with work in them.

What each major actually added, so you can see what you gain by upgrading:

| Major | What landed |
|-------|-------------|
| v4 | `setup` commands bootstrap a fresh worktree's dependencies |
| v5, v6 | version bumps only |
| v7 | release docs refreshed; stale scripts dropped |
| v8 | version bump only |
| v9 | released alongside the provider's Linear body round-trip |
| v10, v11 | version bumps only |
| v12 | install manifest + `update --resync` / `--reset`; **`/spec-live`** overlay |
| v13 | **`/spec-hotfix`**, **`/spec-to-main`**, `spec-env prune` for orphaned test DBs |
| v14 | **Impact map** in the spec templates; live-aware `/spec-go`; the docs site |
| v15 | released alongside the provider's one-way sync switch |
| v16 | spec `Name:` handle; `/spec-complete` · `/spec-cancel` commit their own edits |

**Spec files written under an older version still read.** The template grew
(the Impact map at v14, the `Name:` header at v16) but the lifecycle skills treat
both as optional — `/spec-review` adds them if you want them.

## `@skitterbyte/skitterspec` v2 → v3 (slimmer surface + local traffic diversion)

**v3 shrinks the everyday command surface to five verbs — `spec → go → connect → commit → complete` — by folding provisioning, teardown, and grooming into the lifecycle skills, and adds `/spec-connect` for testing a worktree at your normal `localhost` URL.** (`@skitterbyte/skitterspec-linear` moves to v2.0.0 in lockstep.)

### Removed skills (breaking) → where they went

| Removed skill | Replaced by |
|---------------|-------------|
| `/spec-env` | **Automatic in `/spec-go`** — it provisions the worktree and (with your OK) starts the spec's dev servers. Escalate Docker later with the CLI: `skitterspec spec-env up <name>`. |
| `/spec-env-down` | **Folded into `/spec-complete` and `/spec-cancel`** — they tear the environment down (dev servers, worktree, stack, slot) as part of finishing/abandoning a spec. |
| `/spec-ready` | **Folded into `/spec`** — grilling now writes a `Ready` spec directly (or `Draft` if you deliberately leave open questions). Go straight to `/spec-go`. |

The **`skitterspec spec-env` CLI engine stays** (`up`, `down`, `dev`, `connect`,
`integrate`, `status`, `resolve`) — only the three *skills* were removed. Anything
that scripted those CLI verbs keeps working.

### New — `/spec-connect` and two config blocks

- **`/spec-connect <name>`** points your canonical `localhost` ports at a spec's
  running dev servers (so you can test a worktree's UI/API at the normal URL);
  `/spec-connect main` hands the ports back. It's a small bundled Node reverse
  proxy — no external install. Exclusive: one spec exposed at a time.
- **`env.config.json` gains `dev` and `proxy` blocks.** `dev` lists the host dev
  servers `/spec-go` starts (`{ name, command, portVar, health?, frontPort? }`);
  `proxy` configures the front-door proxy (`{ enabled, host }`). Both default to
  off/empty, so existing projects are unaffected until you fill `dev` in.

### What to do

1. **Upgrade and re-run `init`** (or `update`): `npx @skitterbyte/skitterspec
   update`. It stops installing the three removed skills, installs `/spec-connect`,
   and refreshes the CLAUDE.md section + `spec-planning` rule. Your specs and
   `env.config.json` are untouched.
2. **Remove muscle memory for the old commands** — use `/spec-go` to bring a spec
   up, `/spec-complete`/`/spec-cancel` to tear it down, and `/spec` (no separate
   `/spec-ready`) to reach a Ready spec.
3. **To test UI/API worktrees:** add a `dev` block to `env.config.json` (see
   `specs/.core/env.config.md`), then `/spec-go` → `/spec-connect <name>`.

## `@skitterbyte/skitterspec` v1 → v2 (tracker-free base)

**v2 of the base package is tracker-free.** The Linear sync feature — the
`/spec-status`, `/spec-push` skills, the `spec-sync` CLI, the
Linear-aware steps of `/spec` and `/spec-go`, and the `linear.config.*`
templates — moved out of `@skitterbyte/skitterspec` into a separate **superset**
distribution, `@skitterbyte/skitterspec-linear`. You now install exactly one:

| If you… | Install |
|---------|---------|
| don't sync specs to a tracker | `@skitterbyte/skitterspec` (v2) |
| use (or want) Linear sync | `@skitterbyte/skitterspec-linear` |

Everything else — the spec lifecycle and per-spec isolation — is unchanged and
present in **both**.

### If you did NOT use Linear sync

Nothing to do. Upgrade to v2 and re-run `init` (or `update`) as usual. The base
never installed the Linear skills for you, so there's nothing to remove.

### If you DID use Linear sync

Switching is one install plus a re-`init`:

1. **Install the superset** (in place of the base):

   ```sh
   npm rm @skitterbyte/skitterspec        # if it was a dependency
   npx @skitterbyte/skitterspec-linear init
   ```

2. **Re-run `init`.** It re-installs the shared skills (now composed with the
   Linear steps) and the three sync skills, and re-scaffolds the config
   templates. Your existing files are preserved — `init` never overwrites without
   `--force`.

3. **Your config is unchanged.** The live config path is still
   `specs/.core/linear.config.json`, and the committed base sidecars under
   `specs/.core/linear-base/` are read as-is. No re-linking, no re-sync.

That's it — `/spec-status`, `/spec-push`, and `skitterspec-linear
spec-sync …` work exactly as before.

### One config note — branch naming

Embedding the Linear identifier in a worktree branch name is now configured in the
**isolation** config, not the Linear config. In `specs/.core/env.config.json` set:

```jsonc
"branch": { "pattern": "{identifier}-{slug}", "identifierField": "linear_identifier" }
```

If you don't need the id in branch names, leave the default `{type}/{slug}` — the
old implicit Linear-branch behaviour is off unless you opt in this way. (This is
the only behavioural change beyond the package split.)

## Why the split

The base couldn't ship without a specific tracker's fingerprints baked into shared
skills and a `src/sync/` engine. Extracting the provider makes the base a clean,
tracker-free workflow and lets a new provider (e.g. Jira) ship as another superset
over the same base — without re-patching the base. See
`specs/complete/feat-extract-ticketing-provider/` for the full rationale.
