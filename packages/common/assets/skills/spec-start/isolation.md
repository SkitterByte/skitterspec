# Isolation, worktrees and the live overlay

Applies only when `specs/.core/env.config.json` exists. Without it, every skill
works in the checkout it is standing in.

## Workspace modes (`mode` in `env.config.json`)

- **`worktree`** (the default): each spec gets its own checkout, so several can
  be in flight and the base branch stays free. `/spec-start` builds the branch there,
  moves the session in with a plain `cd`, and builds phase 1 without asking. The
  primary checkout stays on the base branch, so the base branch still shows an
  in-flight spec under `backlog`. `skitterspec status` reads each worktree's own
  copy.
- **`checkout`**: the branch is built in the primary checkout, one spec at a
  time, and the build carries straight on. `/spec-live` does not apply and says
  so.

**Omit the spec name anywhere** and the engine uses the worktree you are
standing in, or else the only provisioned spec.

## Per-spec isolation

`/spec-start` gives every in-progress spec its own worktree, a plain one: there
are no per-spec Docker stacks, and a `> **Stack:**` header left on an older spec
is ignored. `/spec-start` starts the host **dev servers** (`dev` in
`env.config.json`) on the spec's own port block (`ports` in `env.config.json`).
`/spec-live <name>` tries that spec on your normal `localhost` ports, and
`/spec-live off` hands them back. Teardown is part of `/spec-complete` and
`/spec-cancel`.

The engine is `skitterspec spec-env
<up|bootstrap|nospec|main|project|down|prune|dev|connect|integrate|disposition|handoff|hotfix|live|review|stage|checks|status|resolve|resume|run|base>`.
`up` plans the fork, and **`bootstrap` runs the worktree's own steps**: seeding
the gitignored files, then `setup`. Never reconstruct those steps as shell
commands.

A **hotfix** is the one spec that does not fork from the base branch. `/spec-hotfix` forks
from a release tag, and `/spec-complete` lands it through `spec-env hotfix land`
(release, push on consent, carry to the base branch without the version commit). Its
worktree stays until the deploy is out and a second `/spec-complete` runs
`spec-env hotfix finish`.

## The live overlay (`/spec-live`)

`spec-env dev up` runs a spec's own dev servers on its own ports. The live
overlay instead reuses the dev server you already have running. `/spec-live <spec>`, or a bare
`/spec-live`, rebases the branch onto the base (the fetched remote base under PR
landing), frees it from its worktree, and checks it out
**in the primary checkout**, so the running server hot-reloads it. The checked-out branch is the
lock, so only one spec is live at a time. `/spec-live off` hands the checkout
back. `/spec-complete` knows about live specs and lands them.

**While a spec is live, its work is written in the primary checkout.**
`spec-env resolve <spec>` says so on its `build:` line (`buildTree` in
`--json`), and every skill that writes code takes its target from there, never
from `worktree:`. Fixes and new phases then reach the running server as they
are saved, and commits advance the branch, so a change is never a reason to
release and take the spec live again.

- It is for **testing** a code-only spec, not for starting work, and no
  lifecycle skill invokes it.
- It **refuses** a branch that touches migrations, which would change the
  shared database. `live.refusedReach` names how this project reaches one. Under
  `live.refusedReach: "snapshot"`, the migrations refusal instead offers to
  snapshot the database before the take, and every hand-back restores it.
- A migration **written while live** is not refused: it goes live like any
  other edit. `live status` and the page's `live:` line name it
  (`migrations changed since take`). Under `refusedReach: "snapshot"` a skill
  runs `spec-env live snapshot <spec>` before writing the first one, so the
  hand-back still restores the database.
- `live.afterSwitch` entries (`{ run, when }`) run in the primary checkout after
  taking and after releasing. The engine runs them itself.
- The engine is `skitterspec spec-env live <take|release|abort|status|snapshot>`.

## Authoring a spec off the base branch

With isolation, `/spec` grills first, then runs `spec-env up <name> --docs`,
moves into that worktree and writes the spec there. `--docs` skips `setup`, so
the tree costs one `git worktree add`. `/spec-start` later re-runs
`up` without the flag, and the install happens then.

Both committing verdicts on the authoring page (`Commit & Start`, `Commit`)
commit on the branch, then `spec-env integrate` rebases and fast-forwards, so
the base gains the spec as one commit. `Commit & Start` keeps the worktree and
carries into `/spec-start`. `Commit` tears it down. The authoring page arms
nothing, because a backlog spec owes no phase.

**`land.specDocs: "branch"`** (the default once a ticketing provider is
configured and the key is unset) keeps the spec on its feature branch, to land
with the work. Both verdicts commit and skip the integrate, plain `Commit` keeps
the branch and worktree, and the backlog is found through the tracker. Setting
the key, to either value, always wins.

## Staging one spec and not another

`skitterspec spec-env stage [<spec>] [--json]` splits the uncommitted tree you
are standing in into what belongs to this spec and what does not. **Owned** is
the spec's folder in any bucket plus each `spec.companionPaths` entry. Code is
always **foreign**, because the commits this bounds are the lifecycle ones.
Nothing here refuses. Commit with the pathspec on both `git add` and
`git commit`.
