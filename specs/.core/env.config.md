# `env.config.json` — per-spec isolation config

Opt-in config for per-spec isolation (a git worktree and host dev servers per
in-progress spec).
Provisioning is folded into `/spec-start`, teardown into `/spec-complete` ·
`/spec-cancel`, trying a spec on your usual ports is `/spec-live`, and reading a
spec's diff is `/spec-diff`; the `skitterspec spec-env
<up|bootstrap|nospec|main|project|down|prune|dev|connect|integrate|disposition|handoff|hotfix|live|ide|code|review|stage|checks|selfcheck|sandbox|manual|steps|ask|needs|turn|status|resolve|resume|wait|run|base|title>` CLI is
the engine beneath them.

**Once this file is present, isolation is the default policy:** `/spec-start` gives
**every** in-progress spec its own git worktree automatically. There are no
per-spec Docker stacks: they were removed, and a `docker` block or a
`> **Stack:** worktree + docker` header left over from them is ignored with a
notice. A spec takes a registry slot and a port block only when `spec-env dev
up` starts its dev servers.

**Adopt it** with `skitterspec init --isolation` (or copy
`env.config.json.example` → `env.config.json` here) and edit the values. While
`env.config.json` is absent the feature is simply unused — every skill behaves
exactly as it does today.

The loader (`src/env/config.js` → `loadEnvConfig`) merges your file over the
frozen defaults below and returns `{ config, present, unknown, deprecated }`;
`present:false` means no live `env.config.json` was found.

**A key not listed below is ignored — and says so.** Every `spec-env` command
prints one advisory line per unrecognised key, top-level or nested:

```
spec-env: env.config.json — unknown key "ports.bsae" is ignored.
```

It is advisory in the strongest sense: the key is dropped exactly as it always
was, nothing refuses, and the exit status is unchanged. It exists because the
two things an unknown key can be — a deliberate forward-compat entry and a typo
— are indistinguishable from here, and only one of them is a mistake you would
want to hear about. A mis-typed `review.required` leaves the commit gate on and
a mis-typed `teardown.deleteRemoteBranch` reverts to `prompt`; before this, the
only signal either gave was that nothing happened.

A **known** key whose value is rejected — `mode: "Checkout"`,
`teardown.deleteRemoteBranch: "yes"` — is not reported here. Each of those falls
through to a documented conservative default; see the field notes below.

## Fields

```jsonc
{
  // Where sibling worktrees are created and how their dirs are named.
  // Where a spec's branch gets built.
  //
  //   "worktree"  (default) — every spec gets its own git worktree. Several
  //               specs run side by side and `main` stays free. `/spec-start`
  //               moves your session into the spec's worktree with a `cd`, so
  //               the terminal you are already in follows the work.
  //   "checkout"  — the branch is built in the primary checkout instead. One
  //               spec at a time, and nowhere else to stand: the work comes to
  //               your terminal rather than your terminal going to it.
  //
  // Pick it for how you work, not for what this repo contains — a project with
  // no dev servers may still want several specs in flight. An unrecognised
  // value falls back to "worktree" rather than erroring.
  //
  // Not to be confused with `seedFiles.mode`, which is "symlink" | "copy".
  "mode": "worktree",

  // What this project is called and which group it belongs to.
  "project": {
    "name": "",               // heads every generated page — reviews, the
                              // served index, the epic page, the ta-da page.
                              // Empty: the primary checkout's folder name. Read
                              // before the superseded `review.projectName`.
    "category": ""            // a free label — "work", "personal", a client.
                              // `skitterspec tada` run here reports only the
                              // projects with the same category (compared
                              // case-insensitively); empty here reports all.
  },

  "worktree": {
    "root": "../{repo}-wt",   // dir that holds all spec worktrees; sibling of
                              // the primary checkout, never nested inside it.
                              // Resolved against the REPO root, even for a
                              // project in a subfolder of its repo (below).
    "folderPattern": "{slug}" // per-spec worktree dir name.
  },

  // The port block each spec's host dev servers start on (`spec-env dev up`):
  // slot n → base + n*perSpec onwards. These were `docker.portBase` and
  // `docker.portsPerSpec` while per-spec Docker stacks existed; a config that
  // still sets those is read as this, with a notice, until `ports` is set.
  "ports": {
    "base": 3000,              // first port of slot 0's block
    "perSpec": 10              // block width
  },

  // Gitignored files seeded from the primary checkout into a fresh worktree by
  // `spec-env bootstrap`, after `git worktree add` and BEFORE `setup` runs — so a
  // fresh linked worktree (which starts with none of the repo's gitignored files)
  // has the .env / local secret overrides / local config that setup steps and
  // git hooks depend on. Without this any setup step that reads .env — a schema
  // or client generator, a codegen pass — hard-fails in the new worktree
  // because the file it expects isn't there.
  //   mode   "symlink" (default) points the worktree file at the main file, so it
  //          stays in sync; "copy" makes an independent copy.
  //   files  repo-relative paths to seed. A source absent in main is a printed
  //          no-op (not an error); a target that already exists is left untouched
  //          (idempotent — safe to re-run `spec-env bootstrap` over an existing
  //          worktree). Seeding is done by the engine itself, never printed as
  //          shell, so no command line ever names one of these files.
  // Shorthand: `"seedFiles": [".env", …]` == `{ "mode": "symlink", "files": […] }`.
  // `.env` is an ILLUSTRATION, not an expectation — skitterspec never reads any
  // of these files, it only links or copies them. Name whatever your stack keeps
  // out of git: `appsettings.Development.json` or a user-secrets file, `.envrc`,
  // `local.settings.json`, `config/local.yml`.
  // Seeded files are gitignored, so they never make the worktree "dirty" and
  // never block teardown; they vanish with the worktree at `spec-env down`.
  // [] (or absent) = seed nothing (current behaviour).
  "seedFiles": {
    "mode": "symlink",
    "files": [".env"]
  },

  // What a DOCUMENTS worktree (`/spec`'s `up --docs`) needs to COMMIT. That
  // mode skips `setup`, yet `core.hooksPath` is shared by every worktree, so a
  // hook that runs installed tooling fires there without it — husky's
  // `.husky/_/husky.sh: No such file or directory`. List what `setup` would
  // have produced for the hooks, and `bootstrap --docs` links each from the
  // primary checkout:
  //   "docs": { "seedFiles": [".husky/_", "node_modules"] }
  // Always symlinks. A link git would show as untracked (a directory ignored
  // only from inside itself, or by a trailing-slash pattern) is added to
  // `.git/info/exclude`, so teardown is not blocked. The flagless bootstrap —
  // `/spec-start` over the same worktree — unlinks each one that still points at
  // the primary checkout before `setup` runs, so `pnpm install` builds the
  // worktree's own rather than writing into the primary's. A real directory at
  // the path is never touched. [] (or absent) = documents mode as before.
  "docs": { "seedFiles": [] },

  // Bootstrap commands `spec-env bootstrap <spec>` runs IN the worktree, after
  // the seeds, on every provision including
  // re-attach — so a fresh worktree's dependencies exist and git hooks,
  // typechecks, builds and tests work immediately instead of failing on a
  // missing node_modules. An array, run in order, stopping at the first that
  // exits non-zero; [] = none. Each string is a shell command; {slug}/{branch}/{worktreePath}
  // expand (the cwd is already the worktree — the project folder inside it, for a
  // project in a subfolder of its repo — so {worktreePath} is usually
  // redundant). Example: ["pnpm install --frozen-lockfile"].
  // An entry may also be { "run": "<cmd>", "when": ["<glob>", ...] }. `when` is
  // IGNORED here — a fresh worktree always runs every setup step — and exists
  // so `afterLand` can re-run that step after a land that changes its inputs
  // (`{ "setup": true }`, below), and so `live take` warns to restart the dev
  // server when a branch changes one of those files. Name your stack's
  // manifests here, e.g. { "run": "dotnet restore", "when": ["**/*.csproj",
  // "Directory.Packages.props"] } — the npm/pnpm/yarn files always count.
  "setup": [],

  // Commands to run in the PRIMARY checkout after a land — the counterpart of
  // `setup`, for whatever landed code needs before the base branch is usable
  // locally (e.g. ["pnpm db:data-migration"] for imperative data migrations
  // your deploy runs and nothing runs on your dev DB). An array, run in order;
  // [] (or absent) = none, and every plan prints exactly what it always did.
  //   `spec-env integrate` prints them after the fast-forward (worktree and
  //   checkout mode), and also after "already landed" — a land on another
  //   machine leaves them pending here. `spec-env hotfix land` prints them
  //   after a carry that moved the base branch, and not at all when it moved
  //   nothing (held, already carried, or `hotfix.cherryPickMain` false).
  // The engine only plans: /spec-complete, /spec-land and /no-spec run
  // them (a /spec documents-only land does not). They stop at the first
  // failure, report it as a caveat, and never undo the land or block
  // teardown. Literal strings — tokens are NOT expanded, because they run on
  // the base branch where a spec's {slug} or {branch} mean nothing.
  //
  // CONDITIONAL ENTRIES. A plain string always runs. An entry may instead be
  // { "run": "<cmd>", "when": ["<glob>", ...] } (a single string `when` is
  // fine), which runs only when the land changes a file one of its globs
  // matches — so a generate or an install costs nothing on a land that does
  // not need it, and is not forgotten on one that does:
  //
  //   "afterLand": [
  //     { "run": "pnpm install --frozen-lockfile", "when": ["pnpm-lock.yaml", "**/package.json"] },
  //     { "run": "pnpm run db:generate", "when": ["prisma/schema.prisma"] },
  //     "pnpm db:data-migration"
  //   ]
  //
  // Globs are repo-relative: `*` stays within a directory, `**` crosses them
  // (`**/package.json` matches the root one too), `?` is one character. An
  // entry whose `when` holds no usable glob is DROPPED, never widened to
  // always-run.
  //   The changed files are what the land brings into the base branch:
  //   `base...branch` for `integrate` (read before the rebase, so it is the
  //   branch's own changes), and the carried fix commits — minus the release's
  //   version commit — for `hotfix land`. A PR-mode finish (the host has
  //   merged) reads `base...<remote>/<base>`: what the primary checkout's base
  //   gains by catching up, since the landed branch's own range is empty.
  //   When that cannot be known, the conditional entries RUN. That is the
  //   "already landed" plan (the land happened elsewhere, so its range is not
  //   here), a PR-mode finish whose base was already caught up by hand, and
  //   any diff git would not answer. A redundant generate costs
  //   seconds; a skipped one leaves the base red with nothing pointing at why.
  //   A land that changed no files is known, not unknown, and skips them.
  // The plan says why for every entry: a matched one ends in
  // `# <path> changed`, an unknown one in `# range unknown` with a line saying
  // so, and the rest are listed under `skipped (nothing in the land matched):`
  // with their globs. The reason is a shell comment, so a line run as printed
  // stays one command. Skipped lines are information — run only the list
  // under `then, … run`.
  //
  // REUSING A SETUP STEP. `{ "setup": true }` expands, in place, to every
  // `setup` entry that declares `when`, so the trigger lives in one list:
  //
  //   "setup": [
  //     { "run": "pnpm install --frozen-lockfile", "when": ["pnpm-lock.yaml", "**/package.json"] },
  //     { "run": "pnpm run db:generate", "when": ["prisma/schema.prisma"] }
  //   ],
  //   "afterLand": [{ "setup": true }, "pnpm db:data-migration"]
  //
  // Plain setup strings carry no trigger and are never pulled in. The command
  // is copied literally — afterLand expands no tokens — so a setup step that
  // relies on {slug}-style tokens is a poor one to reuse.
  "afterLand": [],

  // The project's own end-of-spec checks. `/spec-complete` runs them with
  // `spec-env checks <spec>` in the spec's worktree once the suite is green,
  // before it lands, and relays each one's output in its report. Shell strings,
  // run as written. ADVISORY: a non-zero exit is reported as `failed` and makes
  // the run ⚠️ — it never stops the land. A non-string entry is dropped.
  //   "complete": { "checks": ["node scripts/docs-freshness.js impact"] }
  "complete": { "checks": [] },

  // Host dev servers `spec-env dev up <spec>` starts on the spec's port block
  // (for apps that run via `pnpm dev` on the host).
  // An array so UI + API (or more) are supervised independently; [] = none.
  // Each entry:
  //   name       label used in logs/pid files (.spec-env/{logs,pids}/<spec>-<name>).
  //   command    the launch command, run detached in the worktree. {portVar} and
  //              {port} expand to the process's resolved port.
  //   portVar    env var the command reads for its port; injected into its env.
  //              Process i in the block gets portBase + slot*portsPerSpec + i.
  //   health     optional URL polled until it answers before reporting ready;
  //              {portVar}/{port} expand here too. Omit for no health gate.
  //   frontPort  optional canonical origin this process fronts (e.g. 3000 for the
  //              UI, 8080 for the API) — the port `live take` probes on `live.host`.
  //   reload     "hot" (default) or "restart". `live take` probes a hot entry's
  //              frontPort and refuses when nothing answers. A "restart" entry —
  //              an API run from Visual Studio or Rider — is never probed: take
  //              and release name it to restart instead. An unrecognised value
  //              reads as "hot". e.g. { "name": "api", "command": "dotnet run",
  //              "portVar": "ASPNETCORE_HTTP_PORTS", "frontPort": 5000,
  //              "reload": "restart" }
  "dev": [],

  // Machine-local slot registry (spec → slot index). Resolved against the
  // primary checkout root, shared by all worktrees, gitignored.
  "registry": ".spec-env/registry.json",

  // Git branch naming, provider-neutral. `pattern` expands {type} and {slug}
  // (e.g. "feat/add-widget"). When a ticketing provider is linked and you want
  // tracker ids in branch names, use {identifier} in the pattern and point
  // `identifierField` at the 00-overview.md frontmatter field the provider
  // writes the id into — pushing that branch can then fire the tracker's
  // automation. Empty `identifierField` (or a spec missing that field) makes a
  // pattern with {identifier} fall back to {type}/{slug}.
  "branch": {
    "pattern": "{type}/{slug}",
    "identifierField": ""
  },

  // Paths that belong to a spec ALONGSIDE its own `specs/<bucket>/<name>/`
  // folder. `/spec-start` uses this to tell "the spec you just wrote, not yet
  // committed" apart from someone else's uncommitted work: if every dirty path
  // belongs to the spec being started it is committed for you, and if a single
  // path does not, the start is refused as before.
  //
  // Provider-neutral by design — the base engine must not know that any
  // particular tracker exists — so you declare the shape here. `{slug}` and
  // `{identifier}` expand exactly as in `branch.pattern` above, `{identifier}`
  // via `branch.identifierField`.
  //
  // A pattern using {identifier} matches NOTHING when no identifier resolves
  // (no `identifierField` set, or a spec never pushed to a tracker). That is
  // deliberate: the file it names then belongs to some other spec, and the safe
  // failure is a refusal you clear with /commit, not a stranger's file swept
  // into your commit. Default: none — a spec owns only its own folder.
  //
  // THIS DISTRIBUTION SEEDS BOTH KEYS. `skitterspec init --isolation` writes an
  // `env.config.json` already carrying
  // `"companionPaths": ["specs/.core/github-base/{identifier}.base.json"]` and
  // `"identifierField": "github_identifier"`, because the GitHub snapshot is
  // written by this package, and only this package knows where. What follows is
  // the base engine's default — what you get if you clear them.
  //
  // Both or neither: `{identifier}` resolves through `branch.identifierField`,
  // so `companionPaths` on its own expands to nothing and owns nothing.
  "spec": {
    "companionPaths": []
  },

  // Integration base branch — the branch specs fork from and land back onto
  // (used by the teardown "merged?" guard and, later, the integrate step).
  // Empty = auto-detect: origin/HEAD → main → master. Set it when your default
  // branch isn't discoverable (e.g. no remote) or differs (trunk, develop, a
  // release-candidate branch). An explicit value always wins — it is the pin.
  "baseBranch": "",

  // A base that ROLLS: a glob over the remote's branch names (e.g. "20??/Q?")
  // for teams that work off a release candidate versioned per release. The
  // base is the NEWEST match by commit date, so cutting the next rc is all it
  // takes to move every spec onto it — no config edit per release, no message
  // to the team. Precedence: baseBranch (pin) → this pattern → origin/HEAD →
  // main → master.
  //   - Matched against `refs/remotes/<land.remote>/*`, never the network:
  //     `spec-env up`, `integrate` and `spec-env base` fetch first; everything
  //     else reads what the last fetch saw.
  //   - git's glob does not cross "/": "rc/*" matches rc/2026-11 but not
  //     rc/a/b. Spell each segment ("20??/Q?").
  //   - No match REFUSES, naming `spec-env base` — it never falls back to
  //     origin/HEAD UNASKED, because zero matches usually means "not
  //     fetched", and the default branch is exactly where a rolling base must
  //     not land by accident. Between rcs (one merged, the next not cut) the
  //     refusal OFFERS `baseBranchFallback` below; accepting it pins that
  //     branch locally until a match appears, for every command at once.
  //   - Newest-by-date is only right when one rc is live at a time (the next
  //     is cut after the last merges). If your rcs overlap, pin `baseBranch`.
  //   - A spec that outlived a roll lands on the new rc; the integrate plan
  //     says `retarget:  forked from <old> · landing onto <new>`, and switches
  //     a primary checkout still on the old rc before the fast-forward.
  // A pattern holding whitespace or ".." is dropped (treated as unset).
  // `spec-env base` lists the matches, the base, and specs on an older one.
  "baseBranchPattern": "",

  // The branch OFFERED as the base while `baseBranchPattern` matches nothing —
  // the gap between one rc merging and the next being cut. Empty = the
  // remote's default branch (`<land.remote>/HEAD`). It is never used unasked:
  // the refusal offers it, and accepting (`spec-env base --use-fallback`)
  // writes a local, gitignored pin in `.spec-env/base-pin.json` that clears
  // itself the moment a branch matches again. Name a branch here when you
  // release from something other than the default (a test branch). A value
  // that names no branch, or neither resolving, means no offer — a plain
  // refusal, because a guessed base is worse. Ignored without a pattern.
  "baseBranchFallback": "",

  // The project's default IDE for `/spec-ide` (`spec-env ide`): a launcher
  // (`code`, `cursor`, `zed`, `idea`, `webstorm`, `rider`) or a command with
  // `{path}` (`"code -n {path}"`). It is the LOWEST of the settings, because an
  // editor is a personal choice. Most specific first:
  //   --with <ide>                 this run only
  //   .spec-env/local.json "ide"   you, this project, this machine (gitignored;
  //                                written by `spec-env ide --set <ide>`)
  //   SKITTERSPEC_IDE              you, every project (shell profile)
  //   "ide" here                   the project default, for everyone
  //   detection                    the terminal you run in, then PATH
  // Empty (the default) leaves it to the rungs above and detection.
  "ide": "",

  // Whether a running session is told when a newer skitterspec is installed
  // than the one that last set this project up (the update-check hook, on
  // session start and every prompt). It compares the manifest's
  // `installedVersion` with the version this project's commands would run:
  // `node_modules` first, else the first bin on PATH. A local install then
  // updates itself; a team install is offered the update through /no-spec.
  // Once per version per session, file reads only. `false` silences it.
  "update": { "detect": true },

  // How a finished branch reaches the base branch.
  //   strategy: "ff" (default) — trunk-based: rebase + local `merge --ff-only`,
  //             exactly as always; nothing below applies.
  //             "pr" — the branch is pushed and a pull request carries it; the
  //             base branch moves only when the host merges. `spec-env
  //             integrate` then plans a rebase onto <remote>/<base> and a
  //             consent-gated push (`--push` consents; already-pushed-at-HEAD
  //             counts as consent; otherwise the plan holds), and a landed
  //             branch prints the finish — base catch-up plus the deferred
  //             `afterLand`. `--strategy ff|pr` on integrate overrides this per
  //             invocation; an unrecognised config value falls back to "ff".
  //   remote:   where the branch is pushed. Default "origin".
  //   draft:    mid-spec PRs open as drafts (a draft cannot be merged, so
  //             nothing downstream can close a ticket early); /spec-complete is
  //             what flips the PR to ready. Default true.
  //   specDocs: where a SPEC DOCUMENT lands. "trunk" keeps the authoring land
  //             — needs direct push for docs under "pr". "branch" has the spec
  //             ride its feature branch and land with the work; the backlog is
  //             then found via the tracker listing, and the authoring worktree
  //             stays (it is the document's only copy). Default "trunk" —
  //             unless a ticketing provider is configured (its config file in
  //             specs/.core/) and this key is unset, under either strategy:
  //             then "branch", because the tracker already is the backlog.
  //             Setting the key, to either value, always wins.
  // The merged-check and PR commands need the host's CLI — `gh` on github.com,
  // `az` on dev.azure.com — detected from the remote URL, never configured. An
  // unknown host (Enterprise/Server domains included) degrades to the ancestry
  // test plus generic printed commands, and every failed lookup is a
  // cannot-tell: teardown then HOLDS the worktree rather than guessing.
  "land": {
    "strategy": "ff",
    "remote": "origin",
    "draft": true,
    "specDocs": "trunk"
  },

  // Teardown safety. --force overrides both. refuseTeardownIfUnpushed only
  // blocks when the commits are ALSO unmerged into the base branch — a branch
  // already landed on base tears down (and its branch is deleted) without
  // --force, even with no remote.
  //
  // `projectBoundary` (default true): a session works on the project it was
  // started in. The project-guard hook refuses a write, a git change or a
  // skitterspec lifecycle command aimed at ANOTHER skitterspec project (a
  // checkout with specs/.core/); reads and every other program pass. The user
  // lifts it for one session with /allow-project <name>; false turns it off
  // for this project. Its sibling `baseIsLandingZone` is the main guard's switch.
  //
  // `secretFiles` (default true): the secret-guard hook refuses Claude every
  // read, search, edit or shell command that reaches the credentials store,
  // a .env file, a seedFiles / docker.envFile path or a secret env var. It is
  // never lifted for Claude, and Claude may not edit this key. false turns it
  // off — a person's decision, written by hand.
  "guards": {
    "refuseTeardownIfDirty": true,
    "refuseTeardownIfUnpushed": true,
    "projectBoundary": true,
    "secretFiles": true
  },

  // What teardown cleans up beyond this machine. Nothing publishes a spec
  // branch unasked — a remote copy exists because you pushed it by hand, or
  // because a PR-mode land pushed it behind the consent gate — and without this
  // a completed spec leaves that merged branch on the remote forever. (Hosts
  // that auto-delete the branch on merge make the planned delete an
  // already-gone no-op, reported as such, never as a failure.)
  // `deleteRemoteBranch`:
  //   "prompt"  (default) — plan `git push <remote> --delete <branch>` in its own
  //             "confirm with the user first" section; /spec-complete and
  //             /spec-cancel ask before running it.
  //   "never"   — omit it; clean the remote up yourself.
  //   "always"  — fold it into `run these:` and never ask.
  // Only ever planned for a branch that has LANDED (merged into base, or captured
  // by a hotfix's deploy tag) and whose remote-tracking ref this clone can
  // actually see. Until a branch lands, the remote copy is its only backup, so
  // --force does NOT enable this. A branch pushed from another machine has no
  // local ref here and is simply missed — teardown under-cleans rather than
  // deleting something it cannot see. An unrecognised value means "prompt".
  "teardown": {
    "deleteRemoteBranch": "prompt"
  },

  // Autonomous runs (`spec-env run`, `/spec-next --auto`). A spec builds every
  // phase to the end, committing each and keeping each phase's page as a
  // snapshot, instead of stopping on every phase for a verdict.
  //   default: "supervised" (stop per phase, as always) or "auto". A spec's
  //            `> **Run:**` header overrides it, and `--auto` / `--supervised`
  //            on the command override both.
  //   then:    how an autonomous run ends — "pause" (one final page that
  //            waits: Complete · Push branch · Open PR), "push" (push the
  //            branch) or "pr" (`/spec-complete`'s PR run). Setting push or pr
  //            here IS the push consent for runs that take it. `--then`
  //            overrides it.
  //   maxFixAttempts: tries at a red phase before the run stops and waits.
  //            Also the rounds a blocking review finding gets: fixed and
  //            reviewed again up to this many times, then the run stops.
  //   gate:    "blocking" (the default) or "off". With a reviewer in
  //            `review.reviewers`, "blocking" holds each phase's commit until
  //            the reviewers have read that exact diff and raised no `error`;
  //            a reviewer that did not run stops the run, with a once-per-phase
  //            offer to commit unreviewed. The commit hook enforces it. "off"
  //            commits whatever the tests pass. With no reviewer it does
  //            nothing. Only a literal "off" turns it off.
  // An unrecognised value falls back to its default, never to "auto".
  "auto": {
    "default": "supervised",
    "then": "pause",
    "maxFixAttempts": 3,
    "gate": "blocking"
  },

  // Session titles. `title` (default true): each Claude Code session in this
  // project is named for what it is working on, state first, because the
  // phone's session list shows only about 27 characters:
  //   in a spec's worktree   SKS 🔄 <done>/<total> <spec>   (🔄 4/4 = built,
  //                          owing /spec-complete)
  //   anywhere else          SKS · <the session's first prompt, cut to 40
  //                          characters>
  //   after /spec-complete   SKS ✅ <spec>   (SKS ➖ <spec> after /spec-cancel)
  // A spec linked to a ticket carries its number joined to the code:
  //   SKS-132 🔄 <done>/<total> <spec>, SKS-132 ✅ <spec>, for ticket #132.
  //   Azure Boards' AB#132 reads the same, SKS-132: the AB# is dropped.
  //   A tracker key that already starts with the code is shown as it is
  //   (SKS-29), and any other key beside the code (SKS ENG-29).
  // SKS is this project's three-letter code. `code` sets it for everyone on
  // the project; unset, it is derived from the project's name on first use,
  // skipping codes the other projects on this machine hold, and kept on this
  // machine. With products (products.json), a session in a spec shows its
  // product's `code`, and one in no spec the default product's.
  // `code: false` drops the code and puts `· <project>` at the end.
  // The `session-title` hook sets it on every prompt, so a new phase, or a
  // move to another spec, shows on the next one. A session you named
  // yourself (`/spec-tab <name>`) is left alone across phases, until you hand
  // it back with a bare `/spec-tab` or it moves to another spec. A name keeps
  // the prefix (`SKS · <name>`, or `SKS-132 · <name>` in a spec linked to a
  // ticket) unless you add `--no-prefix`. Handed back
  // outside a spec, it reads `SKS · No spec`. false stops all of it for this
  // project.
  // `title: "agent"` names each session `SKS 1`, `SKS 2`… instead: a fixed
  // number for its whole life, so a /clear or a spec switch never leaves it
  // stale. The number is the lowest one free for the code on this machine,
  // kept in ~/.skitterspec/hub/agents.json, and returns to the pool when its
  // session ends or is a day unseen. A name you give still wins, and a bare
  // `/spec-tab` brings the number back. "spec" is the same as true.
  // Agent mode also registers the agent-beat hook (on the next
  // `skitterspec update`): each session writes working, waiting or ended to
  // ~/.skitterspec/hub/agents/<session>.json for the hub to show.
  "session": {
    "title": true,
    "code": "SKS"
  },

  // Live overlay (`spec-env live` / `/spec-live`): test a spec on the already-
  // running dev server by checking its branch out in the primary checkout.
  // `migrations` is a list of globs (`**`, `*`, `?`) marking migration files; a
  // branch that changes any of them is treated as STATEFUL and `live take`
  // refuses it (code-only v1). Default: none.
  // Nothing is detected for you: an EF Core project wants
  // ["**/Migrations/**"], so a spec adding a migration is refused rather than
  // applied to the shared dev database.
  // A branch changing a manifest a `setup` entry's `when` names (or an npm
  // lockfile) is let through with a "restart your dev server" warning.
  // Under `land.strategy: "pr"` take fetches and rebases onto
  // `<land.remote>/<base>`, since local base moves only when you pull; a
  // failed fetch falls back to local base and says so.
  //
  // `afterSwitch` is `afterLand`'s grammar — a string, `{ "run", "when" }`, or
  // `{ "setup": true }` — run in the PRIMARY checkout after `live take` checks
  // the branch out, and again after `live release` switches back. Both decide
  // `when` against the same files (what the branch changes from base), since
  // release reverts what take brought in. Unlike `afterLand` the ENGINE runs
  // these, because `/spec-live` and the page's live action have no caller turn
  // to run anything after them: output is captured, the first failure stops the
  // list with the tail of its output, and the switch is never undone.
  // A separate list, not `afterLand`, because `afterLand` may hold a data
  // migration, which must never run for a branch that has not landed:
  //
  //   "afterSwitch": [{ "setup": true }]
  //
  // [] (or absent) = none, and take and release print what they always did. It
  // does not replace the "restart your dev server" warning — an install is not
  // a restart.
  //
  // `refusedReach` is how THIS project reaches a branch live refuses (it changes
  // migrations) — the refusal, and `/spec-next`'s manual-steps `Next`, name it:
  //   "worktree"     run it from the spec's worktree against your own database,
  //                  on its own dev ports (`spec-env dev up <spec>`)
  //   "pr"           share it as a draft PR for a pipeline to deploy (`/spec-pr`)
  //   "live-confirm" let live take it after a confirm: the refusal offers
  //                  `live take <spec> --allow-migrations` once per branch HEAD,
  //                  and every such take is recorded in .spec-env/live-bypass.json
  //   "snapshot"     snapshot the database first and restore it on hand-back:
  //                  the refusal offers `live take <spec> --snapshot` on every
  //                  take (nothing is weakened, so nothing is recorded)
  // Unset (the default) lists all four. Any other value reads as unset — never
  // as "live-confirm" — and `live take` says so.
  //
  // `snapshot` and `restore` are the two shell commands "snapshot" needs, both
  // run in the primary checkout with SPEC_ENV_SNAPSHOT set to a path the engine
  // owns (.spec-env/snapshots/<spec>-<stamp>). Without BOTH, "snapshot" reads as
  // unset and says why. The snapshot runs before any git command, and a failed
  // one switches nothing. The restore runs on `/spec-live off`, `live abort`
  // and the live-aware `integrate`, after the checkout and before
  // `afterSwitch`. Exit 0 deletes the snapshot. Anything else keeps the
  // switch and the file, writes .spec-env/live-restore.json, makes `live
  // status` warn, and `spec-env live restore` retries. Data written while the
  // spec was live is lost on restore:
  //
  //   "snapshot": "pg_dump -Fc appdb > \"$SPEC_ENV_SNAPSHOT\"",
  //   "restore":  "pg_restore --clean -d appdb \"$SPEC_ENV_SNAPSHOT\""
  //
  // `host` is where `live take` probes each hot `dev` entry's frontPort, and
  // the host the review page's `live:` URL names. Default "127.0.0.1". It
  // replaces the retired `proxy.host`, which is still read when `host` is unset.
  "live": {
    "migrations": [],
    "afterSwitch": [],
    "refusedReach": null,
    "snapshot": null,
    "restore": null,
    "host": "127.0.0.1"     // where `live take` probes the canonical dev ports
  },

  // Hotfix landing (`spec-env hotfix land` / `/spec-complete` on a Type: Hotfix
  // spec). A hotfix forks from a release tag and lands by release + push + carry,
  // not fast-forward; `hotfix land` runs those steps itself, in that order.
  //
  // `releaseWith` is a command run IN THE HOTFIX WORKTREE that cuts the release —
  // its version commit and its tag — and prints ONE JSON line on stdout:
  // {"tag","version","baseTag","branch","versionCommit","pushed"}. skittership
  // 2.1+ ships one: "node scripts/release-hotfix.cjs --json" (call node directly
  // rather than through `pnpm run`, so no run banner reaches stdout; anything but
  // the JSON line is a refusal). skitterspec never passes it `--push`, since it
  // owns the push. skittership refuses a branch outside its `hotfix.branchPrefix`
  // (default `hotfix/`) — the default `branch.pattern` already gives
  // `hotfix/<slug>` — and refuses a package.json with a `postversion` script
  // unless the command says `--allow-postversion`; add that yourself if you have
  // one. Empty (the default) = the built-in tagger.
  //
  // `bump` is the built-in tagger's strategy: "patch" (v33.16.4 -> v33.16.5) or
  // "hotfix-suffix" (v33.16.4 -> v33.16.4-hotfix.1, then -hotfix.2, ...). Under
  // either, a base that is already a hotfix tag continues its line
  // (v36.2.3-hotfix.4 -> v36.2.3-hotfix.5), so "patch" never takes a number the
  // mainline owns. When the patch tag already exists, the refusal names the
  // free hotfix tag that "hotfix-suffix" would cut. Any other value is refused
  // when `hotfix land` runs. Tags order X.Y.Z-rc.N < X.Y.Z < X.Y.Z-hotfix.N <
  // X.Y.(Z+1), the same as skittership.
  //
  // `cherryPickMain` carries the fix onto the base branch for the next release
  // (default true) — its commits minus the version commit and minus anything the
  // base already has. `targets` is an optional default list of extra base tags to
  // also patch (test/demo lines); `--also <tag>` adds more at run time. Targets
  // are TAG-ONLY: they get the built-in tagger, never `releaseWith`, and are not
  // pushed. The prod release is pushed (branch, then tag, to origin) only on
  // `hotfix land --push`; without it the land holds before the carry. The
  // worktree stays until `spec-env hotfix finish`. Default: built-in patch tag,
  // carry to main, no targets.
  //
  // `releaseBranch` makes hotfixes BRANCH-BASED, for a team whose release line
  // is a branch rather than a tag. Worked example — an rc flow:
  //   master   takes only rc merges and hotfixes; prod is whatever it holds
  //   2026/Q4  the current release candidate (`baseBranchPattern: "20??/Q?"`)
  //   Test/Demo/Live  env branches that take merges from master — OUT OF SCOPE:
  //            merging master into them stays your pipeline's job
  // With `"releaseBranch": "master"`, `spec-env up hotfix-<name> --docs` fetches
  // and forks from origin/master's head and prints the header to record —
  // `> **Base version:** master@<sha>`. `hotfix land` then rebases onto
  // origin/master and lands ON it by `land.strategy` (`--strategy` overrides):
  // "ff" pushes the hotfix onto master; "pr" opens a READY pull request and
  // holds until the host merges it. The fix is then carried to the resolved base
  // (the newest rc) — directly under "ff", through a `carry/<slug>` branch and
  // its own ready PR under "pr". `hotfix finish` tears down once both are
  // confirmed. Empty (the default) = the tag flow above, unchanged; a hotfix
  // keeps landing the way its own `Base version` says it was cut.
  //
  // `tag` (default true) keeps the release tag on a branch-based hotfix, bumped
  // from the newest tag the release branch has; false is for a team whose deploy
  // is driven by the env-branch merge rather than a tag. Under "pr",
  // `releaseWith` refuses — a squash or rebase merge leaves its tag on a commit
  // the release branch never has — so use the built-in tag there.
  "hotfix": {
    "releaseWith": "",
    "bump": "patch",
    "cherryPickMain": true,
    "targets": [],
    "releaseBranch": "",
    "tag": true
  },

  // Reading a spec's diff (`spec-env review`, `/spec-diff`).
  //
  // `reader` decides how the page's LOCATION IS WORDED. It no longer decides
  // the bind — `allowNetwork` does, see below — and it no longer decides which
  // tiers are offered, because every tier is now listed whatever it says.
  // WHAT THE SERVER
  // BINDS TO — and nothing else. It never decides whether to serve (`serve`
  // does) and never decides to PUBLISH. Three values:
  //   "local"  — you are at the machine holding the page; it binds 127.0.0.1.
  //   "remote" — you are not; it binds every interface so the page opens.
  //   "detect" — work it out (the default); cannot-tell binds 127.0.0.1.
  // SKITTERSPEC_READER=local|remote in the environment outranks this key: a
  // wrapper that runs the engine on another machine (a VM's `prlctl exec`)
  // speaks for that machine alone. A reader on another machine — this key or
  // that variable set to "remote", ssh, or a Windows session with no desktop
  // (no SESSIONNAME: `prlctl exec`, sshd, a scheduled task) — gets no `local` tier while
  // `network` has a URL, since 127.0.0.1 is the engine's machine.
  // An explicit "local"/"remote" is BELIEVED WITHOUT SNIFFING: you know where
  // you are reading, and no signal outranks being told. Detection is only the
  // default, and it has three outcomes rather than two — local, remote, and
  // unknown. Unknown behaves exactly as the tool did before any of this existed
  // (the file:// URL, no warning), because a wrong "local" prints a dead link
  // and a wrong "remote" warns at someone whose link works fine. An
  // unrecognised value falls through to "detect", so a typo cannot become a
  // confident answer. Default: detect.
  //
  // `servePort` is the port for `spec-env review serve`, which renders every
  // spec's diff per request on one local server. Two forms:
  //
  //   "auto" (the default) — derive it from this repo's path, as
  //     7700 + hash(realpath(repoRoot)) % 100. Two repos on one machine stop
  //     competing for one shared port without anyone configuring anything, and
  //     — the part that matters — THE SAME REPO GETS THE SAME PORT EVERY TIME.
  //     The derivation reads nothing on disk, so the port survives a restart, a
  //     reboot and a `--stop`, which is what lets a link handed out yesterday
  //     still resolve. A symlinked spelling of the tree resolves first, so one
  //     repo never lands on two ports.
  //   <a number> — pin it. An explicit number always wins, and pinning is what
  //     you do when you want a port you can memorise, or when two repos derive
  //     the same one.
  //
  // A derived port CAN still collide — a hundred slots is a small chance, not
  // no chance — and the server refuses rather than moving itself aside. The fix
  // it names is `servePort`, because that is what the next link is built from;
  // `--port` moves one run and leaves every link already handed out pointing at
  // the busy port. `spec-env review serve --status` prints the port and which
  // of the three chose it.
  //
  // An unrecognised value falls through to "auto", like every other typed key
  // here. Default: "auto".
  //
  // The server binds 127.0.0.1 unless `--host 0.0.0.0` is passed, which mints
  // an unguessable path token and prints the LAN URL including it — anyone
  // holding that URL can read every spec's diff while it runs.
  //
  // `serve` is whether a render stands the local server up at all:
  //   "always" — every render does (the default), so `local:` and `network:`
  //              are both http URLs the page can POST a verdict back to. The
  //              LAN address comes first with the rest listed under it, because
  //              the guess reads interface names and a VPN or an unusual
  //              adapter will fool it.
  //   "never"  — `local:` is a file:// URL instead. Note what that costs: a
  //              file:// page has no server to POST to, so its verdict buttons
  //              copy a command for you to paste rather than sending anything.
  // It replaced `serveOnRemote`, which gated serving on the reader — and so
  // handed a local machine a page it could read and not answer. A legacy
  // `serveOnRemote: false` is still read as `serve: "never"`.
  // Either way NOTHING IS PUBLISHED: a server is one process ended by one flag,
  // and nothing in this workflow publishes the page. Teardown names a server that
  // served the last spec, and `spec-env prune` reaps a pidfile whose process is
  // gone. Default: true.
  //
  // `allowNetwork` decides WHICH TIERS a render offers beyond `local`, and it
  // replaced the engine guessing where the reader was sitting. It guessed
  // for a while and got it wrong three separate ways in one day: a file:// page
  // on a session detected `unknown`, a LAN URL for a phone that had left the
  // network, and an address that changed underneath a reader mid-session. So
  // every tier is listed, labelled, and either a URL or the one command that
  // turns it on — and you pick the one that reaches you.
  //
  //   `allowNetwork` — whether the review server binds EVERY INTERFACE, so the
  //                    page opens on your phone (`network`, the LAN URL) and
  //                    over your tailnet (`remote`), or loopback only. THIS IS
  //                    WHAT CHOOSES THE BIND; `reader` no longer does.
  //                    Default: true, which matches what the engine already did.
  //   `allowRemote`  — RETIRED, and ignored if present. It permitted publishing
  //                    the page as a claude.ai artifact; that tier is gone, and
  //                    `remote` now names the tailnet address on
  //                    `allowNetwork`'s switch (feat-tailnet-remote-tier).
  //
  // `pairByLink` — a write from another device needs that device paired, and
  // pairing is per BROWSER. With this on (the default), the `network` and
  // `remote` links a render prints carry a code: the browser that opens one
  // may send that ONE spec's verdict, answers and step results, until a
  // committing verdict is claimed or 72 hours pass. It never drives the hub
  // or switches a run's mode. Anyone the link is forwarded to gets the same,
  // so `false` leaves `skitterspec host pair` at the machine as the only way.
  //
  // `viaHub` — the stack a render prints opens the HUB on the spec
  // (`/<hub token>/?row=<project>/<spec>`), starting the hub when it is down.
  // A hub that cannot start leaves the review server's own links and a
  // `hub:` line saying why. `--json` keeps the review server's tiers as
  // `direct`. `false` prints the review server's links, as before.
  //
  // `local`, `network` and `remote` are three doors into ONE ROOM — the page
  // POSTs to `location.pathname`, so each reaches the same server and the same
  // waiting verdict, and one wait covers them all.
  //
  // It is toggled by `spec-env review allow network --set [on|off]`, where an
  // empty value toggles. It writes
  // THIS FILE in the primary checkout, so it changes for everyone who pulls and
  // leaves that tree dirty; the engine says so when it does.
  //
  // `commitWith` names the skill a COMMITTING verdict hands off to. A review
  // page ends in a verdict — commit, commit & continue, request changes,
  // discuss — and the point of the first two is that the commit follows from
  // the reading rather than costing a separate decision. Skitterspec never
  // commits through a skill it vendored: `/commit` ships with skittership, a
  // different package, and a copy living here would fork it. Two shapes:
  //   "/commit"  — the default; hand off to skittership's commit skill.
  //   "<name>"   — any other skill your project installs.
  // With the named skill unavailable, the committing branch commits directly —
  // stage, typecheck, test, conventional message — and SAYS it took that path,
  // because a commit made under rules nobody configured must not read as one
  // made under /commit.
  //
  // `projectName` is SUPERSEDED by `project.name` and still read beneath it,
  // so a config that set it keeps its name. Set `project.name` instead.
  // Default: "".
  //
  // THERE IS NO OFF SWITCH. `"none"` existed and was removed: it produced a
  // verdict that records itself and does nothing, which is the one thing a
  // review page must not offer — a review is the guard in front of an action.
  // Recording an approval for SOMEONE ELSE to act on is a separate mechanism,
  // not a value of this key. Default: "/commit".
  //
  // `required` decides whether a phase that has ended owes a verdict before its
  // work is committed or the next phase is built. The gate is armed when a
  // phase's page is rendered and cleared by exactly two things: a COMMITTING
  // verdict, or `spec-env review skip "<reason>"` — allowed, and on the record,
  // which is the whole difference between skipping and drifting.
  //   true   — the default. A review is the normal exit from a phase.
  //   false  — nothing is ever owed; `review gate` answers "cannot tell" and
  //            the commit hook (if installed) defers to it, so this one key
  //            turns the whole thing off.
  // Only a literal `false` opts out: a typo leaves a check that REFUSES in
  // place rather than quietly disabling it. Default: true.
  //
  // `reviewers` lists EXTERNAL CODE REVIEWERS whose findings render on the page
  // as CHECKS, beside (or instead of) a written review. Empty by default, and
  // `init` never writes one.
  //
  //   READ THIS BEFORE ADDING ONE. A reviewer is a command run in the spec's
  //   worktree, and every hosted one sends that worktree's diff to a third
  //   party. Nothing else in skitterspec leaves your machine — the page is a
  //   local file, the server binds your own network, and the diff never reaches
  //   a model. Configuring a reviewer changes that, deliberately and only
  //   because you asked. Every finding on the page is badged with the reviewer
  //   that produced it, so it stays visible where the code went.
  //
  // Two entry shapes, told apart by which key is present:
  //   { "use": "<adapter>" }
  //       A bundled adapter. The engine owns its command line and its parser,
  //       so this is the whole configuration. Two ship today:
  //       "coderabbit" drives `cr review --agent` (a free tier, rate-limited
  //       per hour; `cr auth login` first).
  //       "claude" runs a FRESH headless session of your own `claude` CLI in
  //       the worktree (`host.claude` names it when it is not on PATH), hands
  //       it the diff, the phase file and the spec's acceptance criteria, and
  //       asks whether the diff does what the phase says, whether each
  //       criterion is proven by its named test, and for correctness bugs.
  //       It can read and search the worktree and nothing else: no write,
  //       edit, shell or MCP tool exists in the session, and nothing it is
  //       refused can become a prompt. It needs no key: the CLI holds the
  //       login. Optional `model` picks the model, and `timeoutMs` overrides
  //       its 5-minute default. A finding it marks `error` is a flag; the
  //       rest are advisory. An answer with neither a finding nor its explicit
  //       pass line is `did not run`, never clean.
  //         { "name": "independent", "use": "claude", "model": "…" }
  //       A `use` this build does not have is reported on stderr and does not
  //       run.
  //       An adapter also does the one thing a shell script cannot: it tells
  //       ITS OWN refusals — not authenticated, rate limited, no network,
  //       not installed — apart from a review that ran and found nothing.
  //   { "name": "<label>", "command": "<shell>", "format": "rdjsonl" }
  //       Bring your own. `name` is what the page badges findings with, and
  //       `command` is a shell line run with the worktree as its cwd.
  // Both take an optional `timeout` in seconds (default 180; 300 for "claude"),
  // or `timeoutMs` in milliseconds, which wins where both are set.
  //
  // YOUR OWN REVIEWERS, ON THIS MACHINE ONLY. This file is committed and shared,
  // so a reviewer listed here runs for everyone, and one pointing at a script on
  // your machine fails for everyone else. List it instead in
  // `.spec-env/env.config.local.json` in the primary checkout, which no install
  // commits:
  //   { "review": { "reviewers": [ { "name": "…", "command": "…" } ] } }
  // Same entry shapes as here. Local reviewers run after the team's, never
  // instead of them, from every worktree. That file may carry
  // `review.reviewers` and nothing else; any other key is reported and ignored.
  //
  // `format` is the output contract, and today there is one: `rdjsonl` — one
  // JSON object per line, reviewdog's diagnostic shape:
  //   {"path":"src/a.js","range":{"start":{"line":12}},"severity":"ERROR","message":"…"}
  // A flat `"line": 12` is read too. Most linters already emit this, so a
  // project gets non-AI checks on the same page for free, and an adapter for
  // anything else is a twenty-line script that prints rdjsonl.
  //
  // `command` may carry `${scope}` (`working` | `branch`), `${base}`,
  // `${spec}` and `${worktree}`. `scope` matches the render's own two modes —
  // a phase-end render is `working` (uncommitted + untracked in the worktree)
  // and `--branch` is the whole spec against its base — so what the page shows
  // is what was reviewed. An unknown `${…}` is left verbatim rather than
  // blanked, so a typo shows up in the command that failed instead of silently
  // becoming an empty argument.
  //
  // `severity` maps to the page's levels: `ERROR` → `flag`, everything else →
  // `confirm`. Never `good` — that means "I read this and it is right", which
  // is a thing a person says.
  //
  // FINDINGS NEVER GATE A COMMIT. They are checks, and `judgeVerdict` refuses a
  // committing verdict only while a COMMENT is unresolved. A comment is
  // something a person asked for; twelve machine findings are not. Reply to one
  // on the page and that reply IS a comment — which does gate, because now
  // someone asked. There is deliberately no severity threshold that blocks:
  // that is the counting gate this whole design exists against, and it makes a
  // reviewer's bad day into a wall.
  //
  // ONE SEAM ASKS, and it is not a commit. When `/spec-pr` readies a PR,
  // `spec-env disposition --reviewers` runs them over the whole branch, and an
  // open `ERROR` finding — or a reviewer that did not run — is a loose end the
  // operator disposes before the PR can go ready: fix it, spin it off, or drop
  // it with a reason (`Finding disposed: <id> — <how>` in the Changelog). It
  // asks rather than walls: every exit is one answer. So tell a reviewer to
  // emit `ERROR` only for what should stop a merge, such as correctness,
  // security or the spec not being met.
  //
  // A REVIEWER THAT COULD NOT RUN SAYS SO, rather than staying silent — the one
  // place `.claude/rules/negative-checks.md` inverts. Silence is normally the
  // safe branch; here a rate-limited or unauthenticated reviewer would render
  // identically to one that read the diff and found nothing, on the page a
  // commit decision is made from. So every configured reviewer gets a line:
  // `12 findings` · `clean` · `cached` · `did not run — <why>`. Nothing exits
  // non-zero and nothing refuses — a reviewer that could not run never blocks a
  // render, a verdict or a commit.
  //
  // They run in SEQUENCE, at the end of a phase and on demand (`/spec-diff
  // --reviewers`), and the results are cached against a hash of the diff — so
  // re-rendering unchanged work reuses them rather than spending another review
  // against an hourly limit. An entry that is neither shape is dropped and
  // REPORTED on stderr; it cannot be caught by the unknown-key check, because
  // this default is an array. Default: [].
  // `hub.canary.every` (feat-run-canary) has this machine's hub run
  // `skitterspec canary run` on an interval: "24h", "90m" or "7d", an hour
  // at least. The canary is the machine's, not the project's (it runs the
  // hub's engine in a scratch project of its own), so the shortest interval
  // any project on the machine sets is the one used, re-read every minute.
  // One run at a time. A scheduled run that fails is a need on the hub.
  // Every run spends a real claude session's tokens, so null, the default,
  // runs nothing.
  "hub": {
    "canary": { "every": null }
  },
  "review": {
    "reader": "detect",
    "servePort": "auto",
    "serve": "always",
    "commitWith": "/commit",
    "required": true,
    "projectName": "",
    "reviewers": []
  }
}
```

## A project in a subfolder of its repo

Most projects ARE their repo: `specs/` and `.claude/` sit at the git root. Some
cannot — a Visual Studio solution folder beside `Sql/` and a prototype or two,
where sessions start in the solution folder, so that is where `.claude/` must be
for its skills and hooks to load, and where `specs/` belongs. That works with no
configuration:

```
C:\Code\LSC App\                ← git root
├── FF.CSC.Solution\             ← the project: specs/, .claude/, run Claude here
├── Sql\
└── Prototype\
C:\Code\LSC App-wt\<spec>\       ← each spec's worktree, beside the repo
```

- **The project is found, not configured.** Every `spec-env` verb walks up from
  where it is run to the nearest folder holding `specs/.core/`, stopping at the
  git root. Found at the root, it behaves exactly as it always has; found in a
  subfolder, that subfolder is the project — from inside it or anywhere beneath
  it. `spec-env resolve` and `skitterspec status` print a
  `subfolder:  FF.CSC.Solution/ (in repo C:\Code\LSC App)` line when it is not
  the root, and nothing extra when it is. Several projects in one repo are not
  supported: the nearest `specs/.core/` wins.
- **Repo-level things resolve against the repo root**: `worktree.root`, `{repo}`
  (`LSC App`, not the project folder's name) and therefore the worktree layout.
  A spec's worktree is a checkout of the whole repo, with the project at the same
  place inside it.
- **Everything in this file is project-relative**: `setup`, `dev`, seed files,
  `registry`, `spec.companionPaths`,
  and the folder `/spec-start` moves the session into
  (`<worktree>/FF.CSC.Solution`). Git commands run against the worktree.
- **The review page lists git paths**, so the project's files carry its folder
  (`FF.CSC.Solution/specs/…`) and a change beside it (`Sql/…`) is shown as code.
- **The main guard covers the whole primary checkout**, not only the project
  folder: a write to `Sql/` on the base branch is unreviewed work too.
- **Install skitterspec in the project folder or above it.** The hooks find the
  engine by walking UP from the session's folder to a `node_modules/.bin`; an
  install below the project (say an Angular `ClientApp/node_modules`) is not
  found, and the hooks fall back to `skitterspec` on your PATH.
- **Run `spec-sync` from the project folder.** The tracker providers take the
  project from where they are run (or `--dir`); `release.ignorePaths` are read
  against the project, so `specs/` means the project's.
- **Windows**: git prints `/` and paths with spaces are quoted in every command
  the engine prints. A deep spec folder inside a worktree can pass 260
  characters — set `git config --global core.longpaths true` once.

## Token expansion

- `{repo}` — the repo root's dir basename (e.g. `skitterspec`) — the primary
  checkout's root, which for a project in a subfolder is the folder above it.
- `{repoSlug}` — `{repo}` lower-cased, non-alphanumerics collapsed to `-`.
- `{slug}` — the spec slug (folder name minus its `feat-`/`bug-`/`hotfix-`/`chore-` prefix).

## `spec-env prune`

Per-spec Docker stacks, and the test-DB volumes this verb used to reap, were
removed. `skitterspec spec-env prune` now deletes the review server's pidfile
when its process is gone, and otherwise says `nothing to prune`. It still
accepts `--older-than <days>` and ignores it, so an old script keeps working.
