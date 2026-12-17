'use strict'

/**
 * Config loader for the per-spec isolation feature (`/spec-env`).
 *
 * Reads `specs/.core/env.config.json` from the project root and normalises it
 * over frozen defaults. The feature is strictly opt-in: when the file is absent
 * the loader never throws — it returns the defaults with `present:false`, which
 * every caller treats as "feature unused".
 *
 * Mirrors the shape/idiom of `assets/scripts/lib/config.js` (frozen defaults,
 * merge known keys only, forward-compatible on unknown keys). Zero-dependency.
 *
 * Shape (see specs/.core/env.config.md for field docs):
 *   {
 *     mode:     "worktree" | "checkout",  // where a spec's branch is built —
 *               // its own worktree (default), or the primary checkout in place.
 *               // NOTE: unrelated to `seedFiles.mode`, which is symlink|copy.
 *     worktree: { root, folderPattern },
 *     ports:    { base, perSpec },  // each spec's host dev-server port block
 *     seedFiles:{ mode, files } | [ ".env", ... ],  // gitignored files copied/
 *               // symlinked from the main checkout into a fresh worktree before
 *               // setup runs (mode: "symlink" default | "copy"); empty = none
 *     setup:    [ "cmd" | { run, when }, ... ],  // bootstrap commands run in
 *               // the worktree right after `git worktree add` (e.g. install
 *               // deps); `when` is ignored there — normalised to strings, with
 *               // the triggered entries also kept as `setupTriggers`
 *     afterLand:[ "cmd" | { run, when } | { setup: true }, ... ],  // commands
 *               // run in the PRIMARY checkout after a land (integrate's ff,
 *               // hotfix land's main cherry-pick), e.g. a data migration;
 *               // `when` globs gate an entry on the land's changed files, and
 *               // `{ setup: true }` expands to `setupTriggers`; literal, no
 *               // token expansion; normalised to `{ run, when }`; empty = none
 *     dev:      [ { name, command, portVar, health?, frontPort?, reload } ],  // host dev
 *               // servers started on the spec's port block (empty = none);
 *               // reload "hot" (default) | "restart" (IDE-hosted, `live` reminds)
 *     registry: ".spec-env/registry.json",
 *     branch:   { pattern, identifierField },  // git branch naming (provider-neutral)
 *     spec:     { companionPaths: [ "path", ... ] },  // paths that belong to a
 *               // spec alongside its own folder (provider-neutral; {slug} and
 *               // {identifier} expand); empty = the spec folder only
 *     baseBranch: "",          // "" = auto-detect (origin/HEAD → main → master)
 *     baseBranchPattern: "",   // glob over remote branch names; newest match
 *               // by commit date is the base (rolling release-candidate)
 *     baseBranchFallback: "",  // offered as the base while the pattern matches
 *               // nothing; "" = the remote's default branch
 *     land:     { strategy, remote, draft, specDocs },  // how a branch lands:
 *               // "ff" (default, trunk-based local fast-forward) or "pr"
 *               // (push + pull request; base moves when the host merges)
 *     guards:   { refuseTeardownIfDirty, refuseTeardownIfUnpushed },
 *     teardown: { deleteRemoteBranch },
 *     session:  { title, code },    // false stops the hook / the project's code
 *     live:     { migrations: [ "glob", ... ],  // migration globs → `live take`
 *               // refuses a branch that changes them (code-only v1)
 *                 afterSwitch: [ "cmd" | { run, when } | { setup: true }, ... ],
 *               // run in the primary checkout after `live take`/`release`
 *                 host: "127.0.0.1" }  // where `live take` probes the dev ports
 *     hotfix:   { bump, cherryPickMain, targets, releaseWith, releaseBranch, tag }
 *               // `hotfix land`: patch-bump the deploy tag, also cherry-pick
 *               // onto the base branch (main), and onto any extra base tags in
 *               // `targets` (test/demo lines). `releaseBranch` makes the hotfix
 *               // branch-based: it forks from <remote>/<releaseBranch> instead
 *               // of a tag; `tag` keeps (true) or drops the release-tag cut
 *   }
 */

const { createHash } = require('node:crypto')
const { existsSync, readFileSync, realpathSync } = require('node:fs')
const { join, resolve, sep } = require('node:path')
const { readBasePin } = require('./basepin.js')

const CONFIG_FILE = join('specs', '.core', 'env.config.json')

// The window `servePort: "auto"` derives a port from. 7700-7799 keeps the
// familiar neighbourhood — 7777, the old shared default, is inside it — while
// giving every repo on a machine its own slot without anyone configuring one.
//
// A hundred slots is a SMALL chance of two repos landing together, not no
// chance. That case is not papered over: the server still refuses the busy
// port and names `servePort` as the durable fix. Walking up to the next free
// port would remove the refusal and keep the staleness, because the port would
// then depend on which repo started first.
const PORT_BASE = 7700
const PORT_SPAN = 100

/**
 * The repo path the derivation hashes — `realpath`ed ONCE, here.
 *
 * A symlinked spelling of one tree (`/tmp` → `/private/tmp` on macOS, a
 * convenience symlink into a worktree root) is the same repo, and hashing the
 * two spellings separately would hand out two different ports for it — two
 * different URLs, one of them dead. Resolving once is what makes the port a
 * property of the tree rather than of how you typed it.
 *
 * WHAT WOULD FOOL THIS: `realpathSync` throws on a path that does not exist, so
 * it falls back to `resolve`. That is the cannot-tell branch and it is routed
 * to inaction (.claude/rules/negative-checks.md rule 4) — an absolute path is
 * still deterministic, so the worst case is a stable port for a directory that
 * is not there, never a crash on an unrelated command.
 */
function servePortRoot(dir) {
  try {
    return realpathSync(resolve(dir))
  } catch {
    return resolve(dir)
  }
}

/**
 * `PORT_BASE + hash(path) % PORT_SPAN` — a PURE function of the path.
 *
 * Purity is the whole point, not an implementation detail. A port that is
 * merely *free* is not a port a link handed out yesterday can still resolve, so
 * nothing here may read the registry, `.spec-env/`, or any other state on disk:
 * a port that depends on a file changes when the file is deleted, and this
 * exists precisely so it does not change. The same tree gets the same port
 * across a restart, a reboot, and a `--stop`.
 *
 * sha256 rather than a hand-rolled hash because its distribution is not
 * something this file has to argue for — with a hundred slots, clustering is
 * the only way the derivation could fail at its job.
 */
function derivedServePort(root) {
  const digest = createHash('sha256').update(root).digest()
  return PORT_BASE + (digest.readUInt32BE(0) % PORT_SPAN)
}

/**
 * The port `spec-env review serve` should use, and HOW it was chosen.
 *
 * Three sources, in precedence order: `--port` on this run, an explicit number
 * in `review.servePort`, else the derivation. The `source` rides along so
 * `--status` can answer "why is this on 7742?" from the tool rather than from
 * reading this file.
 *
 * Returns `{ port, source, root? }`; `root` is the resolved path that was
 * hashed, present only on a derived port.
 */
function resolveServePort(config, dir, override) {
  const flag = Number(override)
  if (override != null && override !== '' && Number.isFinite(flag)) {
    return { port: flag, source: 'flag' }
  }
  const configured = config && config.review ? config.review.servePort : undefined
  if (typeof configured === 'number' && Number.isFinite(configured)) {
    return { port: configured, source: 'configured' }
  }
  const root = servePortRoot(dir)
  return { port: derivedServePort(root), source: 'derived', root }
}

/** One sentence naming how a resolved port was chosen, for `--status`. */
function servePortReason(source) {
  if (source === 'flag') return 'this run only, from --port'
  if (source === 'configured') return 'pinned by review.servePort'
  if (source === 'derived') return "derived from this repo's path"
  return ''
}

const DEFAULT_CONFIG = Object.freeze({
  // Where a spec's branch is built. "worktree" gives every spec its own checkout
  // — parallel specs, `main` left free — at the cost of a terminal session per
  // spec. "checkout" builds the branch in the primary checkout instead: one spec
  // at a time, in the terminal you are already sitting in.
  //
  // Defaults to "worktree" so no installed repo changes behaviour on upgrade.
  // Never inferred from whether `dev`/`docker` are configured: a repo with no
  // dev servers may still want parallel specs, and absence of configuration is
  // not evidence of intent (see .claude/rules/negative-checks.md).
  mode: 'worktree',
  // What this project is called and which group it belongs to — facts about
  // the project, not about any one feature. `name` heads every generated page
  // (empty: the folder's name); `category` is a free label (`work`, a client's
  // name) that `skitterspec tada` scopes a report by.
  project: Object.freeze({ name: '', category: '' }),
  worktree: Object.freeze({ root: '../{repo}-wt', folderPattern: '{slug}' }),
  // The port block `spec-env dev up` starts a spec's host dev servers on:
  // spec slot N gets `base + N*perSpec` onwards. These lived under `docker`
  // until per-spec Docker stacks were removed (feat-drop-docker-stacks); the
  // old `docker.portBase`/`docker.portsPerSpec` are still read as a fallback.
  ports: Object.freeze({ base: 3000, perSpec: 10 }),
  // Gitignored files seeded from the main checkout into a fresh worktree by
  // `spec-env up`, right after `git worktree add` and before `setup` runs — so a
  // fresh worktree has the .env / local overrides that setup steps depend on.
  // `mode` is "symlink" (default, stays in sync with main) or "copy" (an
  // independent copy). `files` is a list of repo-relative paths. Default: none.
  seedFiles: Object.freeze({ mode: 'symlink', files: Object.freeze([]) }),
  // Documents mode (`up --docs` / `bootstrap --docs`). `seedFiles` are gitignored
  // paths linked from the primary checkout ONLY in a documents worktree — the
  // runtime its commit hooks need when `setup` (skipped there) is what would
  // have built it: `.husky/_`, `node_modules`. Always symlinks, kept out of
  // `git status`, and unlinked by the flagless bootstrap before `setup` runs,
  // so an install never writes through a link into the primary checkout.
  // Default: none, and documents mode is exactly as before.
  docs: Object.freeze({ seedFiles: Object.freeze([]) }),
  // Bootstrap commands run in the worktree by `spec-env up`, right after
  // `git worktree add` (before Docker/dev), on every provision. Array of shell
  // strings (e.g. "pnpm install"); {slug}/{branch}/… expand. Default: none.
  setup: Object.freeze([]),
  // The `setup` entries that declared `when` globs, as `{ run, when }`. Derived
  // at load, never configured directly: `afterLand`'s `{ setup: true }` expands
  // to these, so a setup step can re-run after a land that changes its inputs.
  setupTriggers: Object.freeze([]),
  // Commands run in the primary checkout after a land, printed by `spec-env
  // integrate` (including its already-landed no-op) and by `hotfix land` when
  // it cherry-picks onto the base branch. The skill runs them; the engine only
  // plans. Literal strings — no {slug}/{port} tokens, since they run on the base
  // branch where a spec's tokens mean nothing. Normalised to `{ run, when }`,
  // `when` null for an always-run entry. Default: none.
  afterLand: Object.freeze([]),
  // `/spec-complete` runs each `checks` command in the spec's worktree before it
  // lands (`spec-env checks`) and relays the output. Advisory: a failed check is
  // reported and never stops the land. Shell strings, run as written. Default:
  // none.
  complete: Object.freeze({ checks: Object.freeze([]) }),
  // Host dev servers started on the spec's port block by `spec-env dev up`.
  // Each: { name, command, portVar, health?, frontPort? }. Default: none.
  dev: Object.freeze([]),
  registry: '.spec-env/registry.json',
  // Git branch naming, provider-neutral. `pattern` expands {type}/{slug} and,
  // when a tracker provider is linked, {identifier}; `identifierField` names the
  // 00-overview.md frontmatter field a provider writes the ticket id into (empty
  // = no identifier, so patterns referencing {identifier} fall back to type/slug).
  branch: Object.freeze({ pattern: '{type}/{slug}', identifierField: '' }),
  // Paths that belong to a spec ALONGSIDE its own `specs/<bucket>/<name>/` folder
  // — a tracker provider's per-spec snapshot, for instance. Provider-neutral by
  // design: the base engine must not know that any particular tracker exists, so
  // the project declares the shape and `{slug}` / `{identifier}` expand exactly as
  // they do in `branch.pattern` ({identifier} via `branch.identifierField`).
  // Default: none, so a spec owns only its own folder.
  spec: Object.freeze({ companionPaths: Object.freeze([]) }),
  // Integration base branch. Empty = auto-detect (origin/HEAD → main → master).
  baseBranch: '',
  // A glob over the remote's branch names (`"20??/Q?"`) for a base that rolls:
  // the newest match by commit date is the base, so cutting the next release
  // candidate is all it takes to move every spec onto it. An explicit
  // `baseBranch` still wins. Empty = off, and resolution is exactly as before.
  baseBranchPattern: '',
  // The base to offer while `baseBranchPattern` matches nothing — the gap
  // between one release branch merging and the next being cut. Empty = the
  // remote's default branch. Only ever used once someone accepts the offer,
  // which writes a local pin (`env/basepin.js`); never consulted without a
  // pattern.
  baseBranchFallback: '',
  // The project's default IDE for `spec-env ide` — a launcher (`cursor`) or a
  // command with `{path}` (`code -n {path}`). Lowest of the settings: a
  // person's own `--set` and `SKITTERSPEC_IDE` both outrank it (env/ide.js).
  ide: '',
  // How a finished branch reaches the base branch. `strategy: "ff"` (the
  // default) is trunk-based landing exactly as it has always been: rebase, then
  // a local `merge --ff-only` — nothing changes for an installed repo on
  // upgrade. `"pr"` lands by pushing the branch and opening a pull request on
  // the host: the base branch moves only when the host merges, so integrate's
  // plan ends in a consent-gated push (the hotfix pattern: already-pushed is
  // honoured, `--push` is the recorded yes, otherwise the plan holds) and the
  // project's `afterLand` commands are deferred to the completion run that
  // follows the merge. `remote` names where the branch is pushed. `draft`
  // opens mid-spec PRs as drafts (a draft cannot be merged, so nothing
  // downstream can close a ticket early). `specDocs` decides where a spec
  // DOCUMENT lands: "trunk" keeps the authoring land (needs direct push for
  // docs under "pr"), "branch" has the spec ride its feature branch and land
  // with the work. The "trunk" here is only the base's default — with a
  // ticketing provider configured and the key unset, `applyProviderSpecDocs`
  // makes it "branch", whatever the strategy.
  land: Object.freeze({ strategy: 'ff', remote: 'origin', draft: true, specDocs: 'trunk' }),
  // `baseIsLandingZone` defaults ON wherever isolation is configured, matching
  // the review gate's precedent: the push toward not working on the base branch
  // is the normal path, and stepping off it is the deliberate act. That does
  // change behaviour for a project on upgrade, which is the honest cost — the
  // refusal names both exits (`/no-spec` and `/allow-base`) and this key.
  guards: Object.freeze({
    refuseTeardownIfDirty: true,
    refuseTeardownIfUnpushed: true,
    baseIsLandingZone: true,
    // A session acts on the project it was started in: writes and lifecycle
    // commands aimed at another skitterspec project are refused
    // (`env/projectguard.js`). On by default, like the main guard.
    projectBoundary: true,
    // The secret guard (feat-spec-settings): Claude never reads, searches or
    // prints the credentials store, `.env*` or seeded files. The hook reads
    // this key itself; false turns it off, and only a person may write that.
    secretFiles: true,
  }),
  // Teardown cleanup beyond this machine. `deleteRemoteBranch` decides what
  // `spec-env down` does about a branch the USER published by hand — nothing
  // publishes one at provisioning, so there is often no remote ref at all and
  // the plan then says nothing: "prompt" (default)
  // plans the delete in its own confirm-first section for the skill to ask about,
  // "never" omits it, "always" folds it into the run-blind command list. Only ever
  // planned for a LANDED branch — see teardown.js.
  teardown: Object.freeze({ deleteRemoteBranch: 'prompt' }),

  // `reader` decides how a diff's location is WORDED, and nothing else. It
  // once also decided whether the engine served — a gate that produced the
  // `file://` link on a local machine, where a `file://` page cannot POST and
  // so the verdict buttons had nowhere to go. `serve` owns that now.
  // It never decides to PUBLISH: publishing
  // leaves a page this tooling cannot remove, so it stays an explicit ask.
  // `detect` sniffs; `local`/`remote` are the operator's own answer and are
  // believed without sniffing, because they know where they are reading and no
  // signal can outrank that.
  // `commitWith` names the skill a COMMITTING verdict hands off to. `/commit`
  // ships with skittership, a different package — so it may not be installed,
  // and skitterspec must never vendor a copy of it.
  //
  // There is no off switch, and that is deliberate: `"none"` existed and was
  // removed, because it produced the one thing a review page must not have —
  // a verdict that records itself and does nothing. A review is the guard in
  // front of an action; recording an approval for SOMEONE ELSE to act on is a
  // different mechanism, not a value of this key.
  //
  // `required` decides whether a phase that ended owes a verdict before its
  // work can be committed or the next phase built. It defaults TRUE: the push
  // toward reading the diff is the point, and a project that would rather not
  // be pushed says so once. It is the only key anything reads to decide
  // whether the gate refuses, so turning it off turns off the hook with it.
  // `serve` decides whether a render stands the local server up: `always`
  // (the default) or `never`. It replaced `serveOnRemote`, whose name would now
  // claim to govern remote renders while governing every one of them — and a
  // config key that lies is what made a wrong fix look right. A legacy
  // `serveOnRemote: false` is still read as `serve: "never"`.
  //
  // THE BIND IS NOT THIS KEY'S BUSINESS, and that separation is what keeps
  // serving-everywhere free of new exposure: `reader` still decides it, so a
  // remote reader binds every interface exactly as before and a local or
  // unknown one binds loopback. Serving more never means listening wider.
  // `allowNetwork` is the switch for the served tiers a project permits. It
  // exists because the engine CANNOT KNOW where the reader is sitting and kept
  // being asked to guess: detection reported `unknown` on a local session and
  // produced a page whose buttons cannot POST, reported `remote` and produced a
  // LAN URL a phone off the network could not reach, and flipped mid-session
  // and changed the address underneath a reader. Each was fixed on its own; the
  // next reader position would have produced a fourth.
  //
  // So the reader picks instead. `allowNetwork` decides THE BIND — on binds
  // every interface, off binds loopback — which is the last decision detection
  // had. Its old sibling `allowRemote` permitted publishing, and is retired —
  // see `RETIRED_KEYS`.
  review: Object.freeze({
    reader: 'detect',
    servePort: 'auto',
    serve: 'always',
    allowNetwork: true,
    // A printed review link pairs the browser that opens it, for that spec's
    // page only (feat-review-link-pairs). `false` leaves pairing at the
    // machine (`skitterspec host pair`) as the only way.
    pairByLink: true,
    // The printed stack opens the hub on the spec (feat-hub-is-the-door).
    // `false` prints the review server's own links, as before.
    viaHub: true,
    commitWith: '/commit',
    required: true,
    // SUPERSEDED by `project.name`, and still read beneath it so a config that
    // set it keeps its name. The name was never the review page's alone.
    projectName: '',
    // External code reviewers whose findings render as CHECKS on the page.
    // Empty by default and never written by `init`: configuring one sends the
    // worktree's diff to whatever the command talks to, which is a decision
    // only the project can make. Two entry shapes — `{use}` names a bundled
    // adapter, `{name, command, format}` is bring-your-own.
    reviewers: Object.freeze([]),
  }),
  // Autonomous runs (`spec-env run`, feat-autonomous-run). `default` is the
  // mode a spec runs in when neither its `> **Run:**` header nor a flag says:
  // "supervised" (stop on every phase's page, today's behaviour) or "auto"
  // (build every phase, commit each, stop only on a stop condition). `then` is
  // how an autonomous run ends: "pause" (one final page that waits), "push"
  // (push the branch) or "pr" (`/spec-complete`'s PR run). Configuring push or
  // pr IS the push consent for runs that take it. `maxFixAttempts` bounds the
  // tries at a red phase before the run stops. An unrecognised value falls back
  // to its default — never to "auto": a typo must not make a run unattended.
  // `selfCheckTimeoutMs` bounds one `## Self-checks` script (feat-run-self-checks).
  // `gate` (feat-auto-review-gate): "blocking" refuses an auto run's commit
  // over a blocking reviewer finding, or a review that did not run for that
  // diff; "off" commits whatever the tests pass. It applies only where
  // `review.reviewers` lists one. Only a literal "off" turns it off.
  auto: Object.freeze({ default: 'supervised', then: 'pause', maxFixAttempts: 3, selfCheckTimeoutMs: 120000, gate: 'blocking' }),
  // HOSTED SESSIONS (feat-hub-hosted-agents). `skitterspec host` runs the
  // person's own `claude` CLI, one session per spec. `maxSessions` caps the
  // sessions working at once (phase 3); `permissions` widens or narrows the
  // policy in `host/policy.js` (`allow` and `deny` take Bash patterns as
  // regular-expression strings); `claude` names the CLI when it is not on PATH.
  host: Object.freeze({ maxSessions: 3, permissions: Object.freeze({ allow: Object.freeze([]), deny: Object.freeze([]) }), claude: null }),
  // `detect: false` silences the update-check hook (feat-update-detect), which
  // otherwise tells a session when a newer skitterspec is installed than the
  // one that last set this project up. The hook reads this file directly.
  update: Object.freeze({ detect: true }),
  // `title` (default true): the `session-title` hook names each Claude Code
  // session after its project, spec and phase (`env/title.js`). `"agent"`
  // names it `<code> <number>` for its whole life instead (`env/agents.js`).
  // False stops it for this project; a title somebody set by hand is never
  // touched either way.
  // `code` (default null, derived): the three letters titles lead with in
  // place of the project's name (`env/code.js`); false puts the name back at
  // the end. `session.colour` is retired: its `false` is read as `code: false`.
  session: Object.freeze({ title: true, code: null }),
  // `usageWarnAt` (feat-hub-context-usage): the % of the plan's 5-hour or
  // 7-day limit at which a spec page starts showing that window. The hub's
  // own page shows both always. An integer 1–100; anything else keeps 80.
  // `relay` (feat-hosted-hub-relay-reach-the): send this project's hub rows to
  // the machine's self-hosted relay. Only a literal `true` opts in.
  // `canary.every` (feat-run-canary): how often this machine's hub runs
  // `skitterspec canary run`, as "24h", "90m" or "7d", an hour at least. The
  // shortest any project sets wins. Null, the default, runs nothing.
  hub: Object.freeze({ usageWarnAt: 80, relay: false, canary: Object.freeze({ every: null }) }),
  // Live overlay (`spec-env live`). `migrations` is a list of globs marking
  // migration files; a branch that changes any of them is treated as stateful and
  // `live take` refuses it (code-only v1). Default: none (nothing is stateful).
  // `afterSwitch` is `afterLand`'s grammar, run in the primary checkout after a
  // take or a release — a separate list because `afterLand` may hold a data
  // migration, which must never run for a branch that has not landed.
  // `snapshot` and `restore` are shell commands run with `SPEC_ENV_SNAPSHOT`
  // set: the pair that makes `refusedReach: "snapshot"` usable.
  // `host` is where `live take` probes the canonical dev ports and what the
  // review page's `live:` URL names.
  live: Object.freeze({
    migrations: Object.freeze([]),
    afterSwitch: Object.freeze([]),
    refusedReach: null,
    snapshot: null,
    restore: null,
    host: '127.0.0.1',
  }),
  // Hotfix landing (`spec-env hotfix land`). `bump` is the version-bump strategy
  // for the new deploy tag: "patch" (X.Y.Z -> X.Y.(Z+1)) or "hotfix-suffix"
  // (X.Y.Z -> X.Y.Z-hotfix.N). The loader keeps whatever string it is given and
  // `nextTag` refuses an unknown one at land time — a loader that threw would
  // break every verb over a key only one of them reads. `cherryPickMain` also cherry-picks
  // the fix onto the base branch for the next release (default true). `targets` is
  // an optional default list of extra base tags to also patch (test/demo lines);
  // `--also <tag>` on the command adds more at run time. Default: patch, main, none.
  // `releaseWith` is a project's own release command, run in the hotfix
  // worktree in place of the built-in tagger — e.g. skittership's
  // `node scripts/release-hotfix.cjs --json`. Empty (the default) = built-in.
  // `releaseBranch` names a release LINE that is a branch rather than a tag
  // (e.g. "master", where prod is whatever master holds): the hotfix forks from
  // the remote's head of it and records `Base version: <branch>@<sha>`. Empty
  // (the default) = today's tag-based hotfix, unchanged. `tag` (default true)
  // keeps the release-tag cut; false is for a team whose deploy is driven by a
  // branch merge rather than a tag.
  hotfix: Object.freeze({
    bump: 'patch',
    cherryPickMain: true,
    targets: Object.freeze([]),
    releaseWith: '',
    releaseBranch: '',
    tag: true,
  }),
})

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * List the keys in a parsed config that `mergeConfig` will not read, as dotted
 * paths (`open`, `review.readr`). Advisory only — nothing here refuses, and the
 * merge below is unchanged: unknown keys are still dropped, they are just no
 * longer dropped in silence.
 *
 * The known set is DEFAULT_CONFIG itself rather than a list written out beside
 * it. That is not a shortcut: every key `mergeConfig` reads is necessarily a key
 * of the defaults, because a key with no default has nothing to merge onto — so
 * a hand-written list would be a second copy of the same contract, and a second
 * copy is how the two come to disagree. Adding a key to `mergeConfig` without
 * adding its default is already impossible; this check inherits that.
 *
 * It descends only where the DEFAULT is a plain object. An array's elements are
 * data, not keys — `dev` entries, `setup` commands, `spec.companionPaths`,
 * `live.migrations`, `hotfix.targets` — and walking into them would report every
 * path in the list as an unknown key.
 *
 * WHAT IT DELIBERATELY DOES NOT REPORT: a KNOWN key whose value was rejected for
 * its type or for not matching an enum (`mode: "Checkout"`,
 * `teardown.deleteRemoteBranch: "yes"`). Those already fall through to a
 * documented conservative default, each with a comment saying why, and folding
 * them in here would change what this line means from "I ignored a key you wrote"
 * to "I disagreed with a value you wrote".
 */
// Keys this engine once read and now ignores. A config that still sets one is
// a repo that has not tidied up, not a typo, so it is never reported as
// unknown: accusing a healthy config is the wrong branch of a cannot-tell
// (`.claude/rules/negative-checks.md` rule 4).
//
// `review.allowRemote` permitted publishing the review as a claude.ai page.
// That tier is gone, and `remote` is the tailnet on `allowNetwork`'s switch
// (feat-tailnet-remote-tier). `session.colour` turned the title's square off;
// squares gave way to codes (feat-product-colours), and its `false` is read as
// `session.code: false`.
const RETIRED_KEYS = new Set(['review.allowRemote', 'session.colour'])

// Keys RETIRED WITH A NOTICE: still never reported as unknown, for the reason
// above, but the feature behind them went away and a reader still setting one
// should hear so once. Dotted path → what happened. The whole subtree is
// covered, so `docker.enabled` and its siblings raise one line, not seven.
//
// `docker` configured per-spec Docker stacks (feat-drop-docker-stacks). Its
// port keys are still read as a fallback for `ports`.
//
// `proxy` configured the `spec-env connect` front door (feat-drop-spec-connect).
// Its `host` is still read as a fallback for `live.host`.
const DEPRECATED_KEYS = Object.freeze({
  docker:
    'per-spec Docker stacks were removed, so it is ignored; move docker.portBase/portsPerSpec to ports.base/perSpec',
  proxy:
    '`spec-env connect` and its proxy were removed, so it is ignored; proxy.host is read as live.host until you move it',
})

// The deprecated keys a parsed config sets, as `{ key, note }`, top level only —
// which is all `DEPRECATED_KEYS` holds.
function collectDeprecatedKeys(parsed) {
  if (!isObject(parsed)) return []
  return Object.keys(DEPRECATED_KEYS)
    .filter((key) => Object.prototype.hasOwnProperty.call(parsed, key))
    .map((key) => ({ key, note: DEPRECATED_KEYS[key] }))
}

// Keys RENAMED with no alias, old dotted path → new one. A config still setting
// the old name is reported as unknown like any other — the old value is not
// read, so the guard falls back to its default, which is ON — but the report
// names the new key, because "unknown" alone would send the reader hunting a
// typo (feat-pr-mode-verbs).
const RENAMED_KEYS = Object.freeze({ 'guards.mainIsLandingZone': 'guards.baseIsLandingZone' })

function collectUnknownKeys(parsed, known = DEFAULT_CONFIG, prefix = '') {
  if (!isObject(parsed)) return []
  const out = []
  for (const key of Object.keys(parsed)) {
    const dotted = prefix ? `${prefix}.${key}` : key
    if (RETIRED_KEYS.has(dotted) || Object.prototype.hasOwnProperty.call(DEPRECATED_KEYS, dotted)) continue
    if (!Object.prototype.hasOwnProperty.call(known, key)) {
      out.push(dotted)
      continue
    }
    if (isObject(known[key]) && isObject(parsed[key])) {
      out.push(...collectUnknownKeys(parsed[key], known[key], dotted))
    }
  }
  return out
}

// A fresh, deeply-mutable copy of the defaults to merge onto.
function defaults() {
  return {
    mode: DEFAULT_CONFIG.mode,
    project: { ...DEFAULT_CONFIG.project },
    worktree: { ...DEFAULT_CONFIG.worktree },
    ports: { ...DEFAULT_CONFIG.ports },
    seedFiles: { mode: DEFAULT_CONFIG.seedFiles.mode, files: [] },
    docs: { seedFiles: [] },
    setup: [],
    setupTriggers: [],
    afterLand: [],
    complete: { checks: [] },
    dev: [],
    registry: DEFAULT_CONFIG.registry,
    branch: { ...DEFAULT_CONFIG.branch },
    spec: { companionPaths: [] },
    baseBranch: DEFAULT_CONFIG.baseBranch,
    baseBranchPattern: DEFAULT_CONFIG.baseBranchPattern,
    baseBranchFallback: DEFAULT_CONFIG.baseBranchFallback,
    ide: DEFAULT_CONFIG.ide,
    land: { ...DEFAULT_CONFIG.land },
    guards: { ...DEFAULT_CONFIG.guards },
    teardown: { ...DEFAULT_CONFIG.teardown },
    review: { ...DEFAULT_CONFIG.review, reviewers: [] },
    auto: { ...DEFAULT_CONFIG.auto },
    update: { ...DEFAULT_CONFIG.update },
    session: { ...DEFAULT_CONFIG.session },
    hub: { ...DEFAULT_CONFIG.hub },
    host: { maxSessions: DEFAULT_CONFIG.host.maxSessions, permissions: { allow: [], deny: [] }, claude: null },
    live: { migrations: [], afterSwitch: [], refusedReach: null, snapshot: null, restore: null, host: '127.0.0.1' },
    hotfix: { ...DEFAULT_CONFIG.hotfix, targets: [] },
  }
}

// Copy a typed field from parsed[key] onto base[key] when it matches `type`.
// Strings are trimmed and must be non-empty to override.
function assign(base, parsed, key, type) {
  const v = parsed[key]
  if (type === 'string') {
    if (typeof v === 'string' && v.trim()) base[key] = v.trim()
  } else if (type === 'string?') {
    // string that may be intentionally empty
    if (typeof v === 'string') base[key] = v
  } else if (type === 'boolean') {
    if (typeof v === 'boolean') base[key] = v
  } else if (type === 'number') {
    if (typeof v === 'number' && Number.isFinite(v)) base[key] = v
  }
}

/**
 * Normalise a parsed `dev` array into well-formed process entries. Each entry
 * needs non-empty string `name`, `command`, and `portVar`; `health` (string) and
 * `frontPort` (finite number) are optional. Malformed entries are dropped
 * (lenient, like the rest of the loader) so a stray entry can't crash provisioning.
 */
function normalizeDev(parsed) {
  const out = []
  for (const raw of parsed) {
    if (!isObject(raw)) continue
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    const command = typeof raw.command === 'string' ? raw.command.trim() : ''
    const portVar = typeof raw.portVar === 'string' ? raw.portVar.trim() : ''
    if (!name || !command || !portVar) continue
    const entry = { name, command, portVar }
    if (typeof raw.health === 'string' && raw.health.trim()) entry.health = raw.health.trim()
    if (typeof raw.frontPort === 'number' && Number.isFinite(raw.frontPort)) {
      entry.frontPort = raw.frontPort
    }
    // An unrecognised value falls through to "hot", the conservative reading:
    // a typo keeps `live take`'s listening check rather than silently dropping it.
    entry.reload = raw.reload === 'restart' ? 'restart' : 'hot'
    out.push(entry)
  }
  return out
}

// Keep only trimmed, non-empty strings from an array of file paths (lenient).
function normalizeFileList(parsed) {
  const out = []
  for (const raw of parsed) {
    if (typeof raw !== 'string') continue
    const file = raw.trim()
    if (file) out.push(file)
  }
  return out
}

// How long a reviewer gets before it is killed, in seconds. A generous default:
// these tools take 30s-3min, and the render they precede is about to wait on a
// human for far longer.
const DEFAULT_REVIEWER_TIMEOUT = 180

// Per-adapter defaults, in seconds, where 180 is too short. Kept here rather
// than read off the adapter module, so this file answers a question about
// shape without loading the runner (see readReviewer).
const ADAPTER_TIMEOUTS = { claude: 300 }

// Output formats the runner can parse. `rdjsonl` is the native contract
// (reviewdog's interchange shape); a bundled adapter brings its own parser and
// declares no format at all.
const REVIEWER_FORMATS = ['rdjsonl']

/**
 * Read one `review.reviewers` entry. Returns the normalised entry, or `null`
 * with a reason — the caller decides whether to keep it or report it.
 *
 * Two shapes, and they are told apart by which key is present rather than by
 * guessing: `{use}` names a bundled adapter (the engine owns its command line
 * and its parser), `{name, command}` is bring-your-own. An entry carrying both
 * is refused BY NAME rather than resolved in some order — it is two
 * instructions, and picking one would run a reviewer the author did not ask for.
 *
 * WHETHER A NAMED ADAPTER EXISTS IS NOT CHECKED HERE, deliberately: the adapter
 * registry lives in the runner, and this module must not depend on it to answer
 * a question about shape. The runner reports an unknown `use` as its own
 * outcome.
 */
function readReviewer(raw) {
  if (!isObject(raw)) return { entry: null, reason: 'not an object' }
  const use = typeof raw.use === 'string' ? raw.use.trim() : ''
  const command = typeof raw.command === 'string' ? raw.command.trim() : ''
  if (use && command) return { entry: null, reason: 'carries both use and command — write one' }
  // A number that is not finite and positive is not a timeout. Falling through
  // to the default is safe in a way `0` would not be: a zero timeout kills every
  // reviewer instantly and would read, on the page, as one that never ran.
  const t = raw.timeout
  const ms = raw.timeoutMs
  const positive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0
  // `timeoutMs` wins over `timeout` (seconds) where both are set; an adapter
  // may carry its own default, because a fresh model session reading a diff
  // takes minutes where a linter takes seconds.
  const fallback = (use && ADAPTER_TIMEOUTS[use]) || DEFAULT_REVIEWER_TIMEOUT
  const timeout = positive(ms) ? ms / 1000 : positive(t) ? t : fallback
  if (use) {
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : use
    const entry = { name, use, command: null, format: null, timeout }
    // `model` is the one adapter option read here. A non-string is dropped,
    // which leaves the CLI's own default model: a run, not a refusal.
    if (typeof raw.model === 'string' && raw.model.trim()) entry.model = raw.model.trim()
    return { entry, reason: null }
  }
  if (!command) return { entry: null, reason: 'has neither use nor command' }
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : ''
  if (!name) return { entry: null, reason: 'has a command but no name' }
  // An unrecognised format is refused rather than defaulted to `rdjsonl`. The
  // scalars above can fall through because their default is what the author
  // most likely meant; here it is not — parsing one tool's output as another's
  // shape yields zero findings and reports the reviewer as clean, which is the
  // false clean this whole feature is built to avoid.
  const fmt = raw.format === undefined || raw.format === null ? 'rdjsonl' : raw.format
  if (!REVIEWER_FORMATS.includes(fmt)) {
    return { entry: null, reason: `format ${JSON.stringify(raw.format)} is not one of ${REVIEWER_FORMATS.join(', ')}` }
  }
  return { entry: { name, use: null, command, format: fmt, timeout }, reason: null }
}

function normalizeReviewers(parsed) {
  const out = []
  for (const raw of parsed) {
    const { entry } = readReviewer(raw)
    if (entry) out.push(entry)
  }
  return out
}

/**
 * List the `review.reviewers` entries the merge dropped, as
 * `{ index, reason }`. Advisory, like `collectUnknownKeys` — nothing refuses.
 *
 * It exists because `collectUnknownKeys` structurally cannot cover this: it
 * descends only where the DEFAULT is a plain object, and this default is an
 * array. Without this, a reviewer entry with a typo in it is dropped in exactly
 * the silence that check was added to end — and worse than an ignored key,
 * because the page would then show no line for it at all.
 */
function collectBadReviewers(parsed) {
  if (!isObject(parsed) || !isObject(parsed.review) || !Array.isArray(parsed.review.reviewers)) return []
  const out = []
  parsed.review.reviewers.forEach((raw, index) => {
    const { entry, reason } = readReviewer(raw)
    if (!entry) out.push({ index, reason })
  })
  return out
}

/**
 * Normalise a parsed `seedFiles` value into `{ mode, files }`. Accepts two forms:
 *   - the array shorthand `[".env", ...]` → { mode: 'symlink', files: [...] }
 *   - the object form `{ mode?, files? }` — `mode` is 'copy' or 'symlink'
 *     (anything else falls back to 'symlink'); `files` is a list of paths.
 * Malformed entries are dropped (lenient, like `normalizeSetup`) so a stray
 * value can't crash provisioning.
 */
function normalizeSeedFiles(parsed) {
  if (Array.isArray(parsed)) {
    return { mode: 'symlink', files: normalizeFileList(parsed) }
  }
  const mode = parsed.mode === 'copy' ? 'copy' : 'symlink'
  const files = Array.isArray(parsed.files) ? normalizeFileList(parsed.files) : []
  return { mode, files }
}

/**
 * Normalise a parsed `setup` array into bootstrap commands: keep only trimmed,
 * non-empty strings, drop everything else (lenient, like `normalizeDev`) so a
 * stray entry can't crash provisioning.
 */
function normalizeSetup(parsed) {
  return normalizeCommands(parsed).map((e) => e.run)
}

/**
 * Normalise a list of command entries into `{ run, when }`. A string is an
 * always-run entry (`when: null`); `{ run, when }` keeps its trigger globs, with
 * a string `when` coerced to a one-item list. An object whose `run` is blank, or
 * whose `when` holds no usable glob, is dropped rather than demoted to
 * always-run — a malformed trigger must not quietly widen into "every time".
 */
function normalizeCommands(parsed) {
  const out = []
  for (const raw of parsed) {
    if (typeof raw === 'string') {
      const run = raw.trim()
      if (run) out.push({ run, when: null })
      continue
    }
    if (!isObject(raw) || typeof raw.run !== 'string') continue
    const run = raw.run.trim()
    if (!run) continue
    if (raw.when === undefined) {
      out.push({ run, when: null })
      continue
    }
    const globs = typeof raw.when === 'string' ? [raw.when] : Array.isArray(raw.when) ? raw.when : []
    const when = normalizeFileList(globs)
    if (when.length) out.push({ run, when })
  }
  return out
}

// `afterLand` entries: `normalizeCommands`, plus `{ setup: true }` expanded in
// place to the triggered setup entries. With none declared it expands to
// nothing — the shorthand names a set, and an empty set is a valid one.
function normalizeAfterLand(parsed, setupTriggers) {
  const out = []
  for (const raw of parsed) {
    if (isObject(raw) && raw.setup === true) {
      for (const t of setupTriggers) out.push({ run: t.run, when: [...t.when] })
      continue
    }
    out.push(...normalizeCommands([raw]))
  }
  return out
}

/**
 * Merge a parsed config over the defaults. Only known keys are copied (unknown
 * keys ignored for forward-compat). Nested objects are merged field-by-field.
 */
function mergeConfig(base, parsed) {
  if (!isObject(parsed)) return base

  if (isObject(parsed.project)) {
    assign(base.project, parsed.project, 'name', 'string')
    assign(base.project, parsed.project, 'category', 'string')
  }

  if (isObject(parsed.worktree)) {
    assign(base.worktree, parsed.worktree, 'root', 'string')
    assign(base.worktree, parsed.worktree, 'folderPattern', 'string')
  }

  // `docker` is read for its two port keys and nothing else, and only where
  // `ports` does not say: a config written before the move keeps its dev
  // servers on the ports they already had. `ports` wins when both are set.
  if (isObject(parsed.docker)) {
    const { portBase, portsPerSpec } = parsed.docker
    if (typeof portBase === 'number' && Number.isFinite(portBase)) base.ports.base = portBase
    if (typeof portsPerSpec === 'number' && Number.isFinite(portsPerSpec)) base.ports.perSpec = portsPerSpec
  }
  if (isObject(parsed.ports)) {
    assign(base.ports, parsed.ports, 'base', 'number')
    assign(base.ports, parsed.ports, 'perSpec', 'number')
  }

  if (Array.isArray(parsed.seedFiles) || isObject(parsed.seedFiles)) {
    base.seedFiles = normalizeSeedFiles(parsed.seedFiles)
  }

  if (isObject(parsed.docs) && Array.isArray(parsed.docs.seedFiles)) {
    base.docs.seedFiles = normalizeFileList(parsed.docs.seedFiles)
  }

  if (Array.isArray(parsed.setup)) {
    const entries = normalizeCommands(parsed.setup)
    base.setup = entries.map((e) => e.run)
    base.setupTriggers = entries.filter((e) => e.when)
  }

  // Same rule as `setup`: a stray entry is dropped, never thrown on. Read after
  // `setup`, which `{ setup: true }` expands from.
  if (Array.isArray(parsed.afterLand)) {
    base.afterLand = normalizeAfterLand(parsed.afterLand, base.setupTriggers)
  }

  // Same rule as `setup`: a stray entry is dropped, never thrown on.
  if (isObject(parsed.complete) && Array.isArray(parsed.complete.checks)) {
    base.complete.checks = parsed.complete.checks.filter((c) => typeof c === 'string' && c.trim())
  }

  if (Array.isArray(parsed.dev)) {
    base.dev = normalizeDev(parsed.dev)
  }

  // `live.host`, else the retired `proxy.host` it replaced (feat-drop-spec-connect):
  // a project that pointed the proxy at a LAN address keeps that probe address
  // until it moves the key, and hears so once through `DEPRECATED_KEYS`.
  if (isObject(parsed.live) && typeof parsed.live.host === 'string' && parsed.live.host.trim()) {
    base.live.host = parsed.live.host.trim()
  } else if (isObject(parsed.proxy) && typeof parsed.proxy.host === 'string' && parsed.proxy.host.trim()) {
    base.live.host = parsed.proxy.host.trim()
  }

  if (isObject(parsed.branch)) {
    assign(base.branch, parsed.branch, 'pattern', 'string')
    assign(base.branch, parsed.branch, 'identifierField', 'string')
  }

  assign(base, parsed, 'registry', 'string')
  assign(base, parsed, 'baseBranch', 'string')

  // Dropped rather than thrown on, like every field here — and dropping is the
  // safe direction: an unusable pattern resolves the base exactly as an unset
  // one does. Whitespace and `..` can never name a branch, so a pattern holding
  // either is a typo, not a glob.
  if (typeof parsed.baseBranchPattern === 'string') {
    const pattern = parsed.baseBranchPattern.trim()
    if (pattern && !/\s/.test(pattern) && !pattern.includes('..')) base.baseBranchPattern = pattern
  }
  // A branch name, so the same two characters can never be in it.
  if (typeof parsed.baseBranchFallback === 'string') {
    const fallback = parsed.baseBranchFallback.trim()
    if (fallback && !/\s/.test(fallback) && !fallback.includes('..')) base.baseBranchFallback = fallback
  }
  if (typeof parsed.ide === 'string') base.ide = parsed.ide.trim()

  // Same treatment as `teardown.deleteRemoteBranch` below, for the same reason:
  // an unrecognised value falls through to the default rather than erroring or
  // being taken literally. The fallback direction matters — "worktree" is the
  // conservative one, so a typo ("Checkout", "in-place") costs an extra terminal
  // session, never a spec's work landing somewhere the author did not choose.
  if (parsed.mode === 'worktree' || parsed.mode === 'checkout') {
    base.mode = parsed.mode
  }

  // The enums fall through to their defaults on an unrecognised value, like
  // `mode` above — and the fallback direction matters the same way: "ff" is the
  // conservative strategy (nothing leaves the machine), so a typo ("PR",
  // "pull-request") costs a local land that was meant to be a push, never a
  // push that was meant to stay local. Same for `specDocs`: "trunk" is today's
  // behaviour.
  if (isObject(parsed.land)) {
    if (parsed.land.strategy === 'ff' || parsed.land.strategy === 'pr') {
      base.land.strategy = parsed.land.strategy
    }
    assign(base.land, parsed.land, 'remote', 'string')
    assign(base.land, parsed.land, 'draft', 'boolean')
    if (parsed.land.specDocs === 'trunk' || parsed.land.specDocs === 'branch') {
      base.land.specDocs = parsed.land.specDocs
    }
  }

  if (isObject(parsed.guards)) {
    assign(base.guards, parsed.guards, 'refuseTeardownIfDirty', 'boolean')
    assign(base.guards, parsed.guards, 'refuseTeardownIfUnpushed', 'boolean')
    assign(base.guards, parsed.guards, 'baseIsLandingZone', 'boolean')
    assign(base.guards, parsed.guards, 'projectBoundary', 'boolean')
    assign(base.guards, parsed.guards, 'secretFiles', 'boolean')
  }

  // An unrecognised policy falls through to the default rather than erroring or
  // being taken literally — a typo ("Always", "yes") must not silently become a
  // stronger setting than the author typed, and "prompt" is the one value that
  // cannot act without a human first.
  if (isObject(parsed.teardown)) {
    const policy = parsed.teardown.deleteRemoteBranch
    if (policy === 'prompt' || policy === 'never' || policy === 'always') {
      base.teardown.deleteRemoteBranch = policy
    }
  }

  // An unrecognised reader falls through to `detect`, which is the state that
  // claims least: it can answer "unknown", and unknown is wired to today's
  // behaviour. A typo must never become a confident `local`, because a confident
  // `local` is exactly the dead `file://` link this key exists to prevent.
  if (isObject(parsed.review)) {
    const reader = parsed.review.reader
    if (reader === 'local' || reader === 'remote' || reader === 'detect') {
      base.review.reader = reader
    }
    // Two accepted forms: a finite number pins the port, and the string "auto"
    // derives it from the repo's path. Anything else is refused BY NAME — the
    // default stands — exactly as `reader`, `mode` and `deleteRemoteBranch`
    // refuse a value they do not recognise.
    //
    // Falling through costs nothing here, and that is worth stating rather than
    // assuming: the only value a typo can fall through to is "auto", which is
    // also the only string that would have been accepted. So a misspelt "auto"
    // behaves identically to the spelling that was meant, and a misspelt number
    // was never a number. There is no reading of this key where silence hides a
    // port the author pinned.
    if (typeof parsed.review.servePort === 'number' && Number.isFinite(parsed.review.servePort)) {
      base.review.servePort = parsed.review.servePort
    } else if (parsed.review.servePort === 'auto') {
      base.review.servePort = 'auto'
    }
    // `always` | `never`; anything else leaves the default standing, so a typo
    // cannot quietly restore the dead `file://` link this key exists to end.
    if (parsed.review.serve === 'always' || parsed.review.serve === 'never') {
      base.review.serve = parsed.review.serve
    }
    // TOLERANCE, NOT MIGRATION — the same rule `readVerdict` follows for the
    // old `approve` spelling. These configs are committed, so a rename with no
    // tolerance breaks every other checkout on the next pull. Only `false` is
    // read: `serveOnRemote: true` said "serve where it matters", which is what
    // `always` now does anyway, so it needs no translation.
    //
    // An explicit `serve` wins, so a config carrying both is read the way its
    // author most recently meant.
    if (parsed.review.serve === undefined && parsed.review.serveOnRemote === false) {
      base.review.serve = 'never'
    }
    // An empty string leaves `/commit` standing, like every other string key
    // here. There is nothing it could mean instead: the hand-off has no off
    // switch, so a blank value is a typo rather than an instruction.
    assign(base.review, parsed.review, 'commitWith', 'string')
    // A blank name falls back to the folder's, like `commitWith` above.
    assign(base.review, parsed.review, 'projectName', 'string')
    // Same shape as `serveOnRemote`, and for a sharper reason: a non-boolean
    // leaves the gate ON. Turning off a check that refuses must be something
    // someone WROTE, never something a typo achieved on their behalf.
    assign(base.review, parsed.review, 'required', 'boolean')
    // Same shape as the two above: a non-boolean leaves the default standing, so
    // a typo cannot quietly widen a bind.
    assign(base.review, parsed.review, 'allowNetwork', 'boolean')
    assign(base.review, parsed.review, 'pairByLink', 'boolean')
    assign(base.review, parsed.review, 'viaHub', 'boolean')
    // An entry that is neither shape is DROPPED rather than refused, like every
    // other value here — but unlike the scalars above there is no default for it
    // to fall through to, so a dropped entry is a reviewer that silently never
    // runs. `collectUnknownKeys` cannot see it either: the default is an array,
    // and it deliberately does not walk into one. So the dropping is reported
    // separately, by `collectBadReviewers` below.
    if (Array.isArray(parsed.review.reviewers)) {
      base.review.reviewers = normalizeReviewers(parsed.review.reviewers)
    }
  }

  if (isObject(parsed.session)) {
    // `title`: true (or "spec") follows the spec; "agent" gives each session a
    // fixed number (feat-agent-names); false stops the hook. Anything else
    // keeps the default, as a typo must not switch titles off.
    const title = parsed.session.title
    if (typeof title === 'boolean') base.session.title = title
    else if (title === 'spec') base.session.title = true
    else if (title === 'agent') base.session.title = 'agent'
    // A code is three letters, stored upper-case; anything else is derived.
    const code = parsed.session.code
    if (code === false) base.session.code = false
    else if (typeof code === 'string' && /^[a-z]{3}$/i.test(code.trim())) base.session.code = code.trim().toUpperCase()
    // Squares are retired (feat-product-colours): a project that turned them
    // off read names, so it keeps reading names.
    if (parsed.session.colour === false && code === undefined) base.session.code = false
  }

  if (isObject(parsed.hub)) {
    const n = parsed.hub.usageWarnAt
    if (Number.isInteger(n) && n >= 1 && n <= 100) base.hub.usageWarnAt = n
    if (parsed.hub.relay === true) base.hub.relay = true
    if (isObject(parsed.hub.canary) && require('../hub/canary.js').parseEvery(parsed.hub.canary.every)) base.hub.canary = { every: parsed.hub.canary.every.trim() }
  }

  // HOSTED SESSIONS. Read since feat-run-canary: until then this key was
  // documented and never parsed, so `host.claude` was silently ignored. A
  // value of the wrong shape keeps its default.
  if (isObject(parsed.host)) {
    const n = parsed.host.maxSessions
    if (Number.isInteger(n) && n >= 1) base.host.maxSessions = n
    if (typeof parsed.host.claude === 'string' && parsed.host.claude.trim()) base.host.claude = parsed.host.claude.trim()
    const perms = parsed.host.permissions
    if (isObject(perms)) {
      for (const k of ['allow', 'deny']) if (Array.isArray(perms[k])) base.host.permissions[k] = perms[k].filter((x) => typeof x === 'string' && x)
    }
  }

  if (isObject(parsed.update) && typeof parsed.update.detect === 'boolean') base.update.detect = parsed.update.detect
  if (isObject(parsed.auto)) {
    if (parsed.auto.default === 'auto' || parsed.auto.default === 'supervised') base.auto.default = parsed.auto.default
    if (['pause', 'push', 'pr'].includes(parsed.auto.then)) base.auto.then = parsed.auto.then
    const n = parsed.auto.maxFixAttempts
    if (Number.isInteger(n) && n >= 0) base.auto.maxFixAttempts = n
    const t = parsed.auto.selfCheckTimeoutMs
    if (Number.isInteger(t) && t > 0) base.auto.selfCheckTimeoutMs = t
    if (parsed.auto.gate === 'off') base.auto.gate = 'off'
  }

  if (isObject(parsed.spec) && Array.isArray(parsed.spec.companionPaths)) {
    base.spec.companionPaths = normalizeFileList(parsed.spec.companionPaths)
  }

  if (isObject(parsed.live) && Array.isArray(parsed.live.migrations)) {
    base.live.migrations = normalizeFileList(parsed.live.migrations)
  }

  // `afterLand`'s grammar and normaliser, `{ setup: true }` included — read
  // after `setup`, which the shorthand expands from.
  if (isObject(parsed.live) && Array.isArray(parsed.live.afterSwitch)) {
    base.live.afterSwitch = normalizeAfterLand(parsed.live.afterSwitch, base.setupTriggers)
  }

  // How a branch live refuses (it touches migrations) is reached instead. One
  // of three, or unset — and an unknown value reads as UNSET, the direction
  // that asks rather than acts: unset lists every route, while a typo read as
  // `live-confirm` would offer a database-changing bypass nobody chose. The
  // bad value is kept on `refusedReachInvalid` so `live take` can say so.
  if (isObject(parsed.live) && parsed.live.refusedReach !== undefined && parsed.live.refusedReach !== null) {
    const v = parsed.live.refusedReach
    if (v === 'worktree' || v === 'pr' || v === 'live-confirm' || v === 'snapshot') base.live.refusedReach = v
    else base.live.refusedReachInvalid = String(v)
  }

  // The snapshot reach's two commands. A blank or non-string value is no
  // command. `snapshot` without BOTH reads as UNSET, never as `live-confirm`:
  // a take that snapshots with no way back would leave the database changed
  // with nothing to restore it. The reason is kept for `live take` to print.
  for (const key of ['snapshot', 'restore']) {
    if (isObject(parsed.live) && typeof parsed.live[key] === 'string' && parsed.live[key].trim()) {
      base.live[key] = parsed.live[key].trim()
    }
  }
  if (base.live.refusedReach === 'snapshot') {
    const missing = ['snapshot', 'restore'].filter((k) => !base.live[k])
    if (missing.length) {
      base.live.refusedReach = null
      base.live.refusedReachUnusable =
        `refusedReach "snapshot" needs live.${missing.join(' and live.')} set — read as unset`
    }
  }

  if (isObject(parsed.hotfix)) {
    assign(base.hotfix, parsed.hotfix, 'bump', 'string')
    assign(base.hotfix, parsed.hotfix, 'cherryPickMain', 'boolean')
    assign(base.hotfix, parsed.hotfix, 'releaseWith', 'string')
    assign(base.hotfix, parsed.hotfix, 'tag', 'boolean')
    // Trimmed, and dropped when it could never name a branch — the same
    // direction as `baseBranchPattern`: unusable means unset, which is the
    // tag-based flow every hotfix had before this key existed.
    if (typeof parsed.hotfix.releaseBranch === 'string') {
      const name = parsed.hotfix.releaseBranch.trim()
      if (name && !/[\s@~^:?*[\\]/.test(name) && !name.includes('..')) base.hotfix.releaseBranch = name
    }
    if (Array.isArray(parsed.hotfix.targets)) {
      base.hotfix.targets = normalizeFileList(parsed.hotfix.targets)
    }
  }

  return base
}

/**
 * Load and normalise `specs/.core/env.config.json` from `dir` (default cwd).
 * Returns `{ config, present, unknown, deprecated }`:
 *   - missing file → `{ config: defaults, present: false, unknown: [] }`
 *     (opt-out; never throws)
 *   - present      → `{ config: merged,   present: true,  unknown: [...] }`
 * Malformed JSON → throws a clear Error (callers exit non-zero).
 *
 * `unknown` lists the dotted paths the merge ignored, for a caller to report;
 * `deprecated` the retired keys still set, as `{ key, note }`, likewise.
 * It is advisory in the strongest sense: nothing here acts on it, and a config
 * full of strays loads exactly as it always did.
 */
// The isolation keys a ticketing provider needs a project to declare — set
// once per process by a provider superset's bin, beneath whatever the
// project's own env.config.json says. They used to reach only the
// `env.config.json.example` composed at build time, which left every project
// that adopted a provider over an EXISTING isolation config (or skipped the
// example) with a `spec.companionPaths` that never claims the provider's
// snapshot sidecar — `spec-env stage` then classifies the spec's own
// `<baseDir>/<identifier>.base.json` as foreign and `/commit` leaves it
// behind. The base distribution registers nothing and behaves as before.
let providerEnvDefaults = null
function setProviderEnvDefaults(overrides) {
  providerEnvDefaults = overrides || null
}

// Fill ONLY the keys the project's file does not mention: a key the file sets —
// including explicitly to '' or [] — is the project's decision and stands
// ("the two keys are one fix" in scripts/build-dist.test.js is the contract:
// blanking identifierField must keep disabling the companion expansion).
function applyProviderEnvDefaults(config, parsed) {
  if (!providerEnvDefaults) return config
  const d = providerEnvDefaults
  const pBranch = parsed && typeof parsed.branch === 'object' && parsed.branch !== null ? parsed.branch : null
  if (
    d.branch &&
    typeof d.branch.identifierField === 'string' &&
    !(pBranch && 'identifierField' in pBranch) &&
    !config.branch.identifierField
  ) {
    config.branch.identifierField = d.branch.identifierField
  }
  const pSpec = parsed && typeof parsed.spec === 'object' && parsed.spec !== null ? parsed.spec : null
  if (
    d.spec &&
    Array.isArray(d.spec.companionPaths) &&
    !(pSpec && 'companionPaths' in pSpec) &&
    !config.spec.companionPaths.length
  ) {
    config.spec.companionPaths = [...d.spec.companionPaths]
  }
  return config
}

// The provider's own config file, relative to the project root — set once per
// process by a provider superset's bin, like the defaults above. A registered
// file that EXISTS is the positive signal that a ticketing provider is attached
// to this project, and only then does `land.specDocs` default to "branch": the
// tracker is the backlog, so landing a spec document on the base branch just to
// make it findable buys nothing (feat-tracker-spec-branches).
//
// WHAT WOULD FOOL THIS: an installed superset whose project never ran its setup
// has no config file, and reads as no provider — which is the safe reading,
// since "trunk" is today's behaviour. An unregistered base distribution never
// asks at all.
let providerConfigFile = null
function setProviderConfigFile(rel) {
  providerConfigFile = rel || null
}

// Is a ticketing provider registered AND configured in this project? The same
// signal `land.specDocs` defaults on, so the two cannot disagree.
function providerConfigured(dir) {
  return Boolean(providerConfigFile) && existsSync(join(dir, providerConfigFile))
}

// An explicit `specDocs` in the file — any value, even one the merge rejected —
// is the project's decision; a rejected typo stays on the conservative "trunk"
// rather than being promoted to the provider default.
function applyProviderSpecDocs(config, parsed, dir) {
  if (!providerConfigFile) return config
  const pLand = parsed && typeof parsed.land === 'object' && parsed.land !== null ? parsed.land : null
  if (pLand && 'specDocs' in pLand) return config
  if (existsSync(join(dir, providerConfigFile))) config.land.specDocs = 'branch'
  return config
}

/**
 * Attach the gap pin (`env/basepin.js`) to a loaded config as `gapPin`, so every
 * caller that resolves the base from this config honours it with nothing passed
 * — the main guard, the served pages and the dashboard included. Without a
 * pattern there is no gap and nothing is read.
 *
 * Non-enumerable, because it is local state rather than configuration: it must
 * not appear in a config dump, a deep-equal, or anything written back to disk.
 * `dir` is the folder the config was read from — the primary checkout for
 * every caller that anchors there first. One that does not finds no pin, which
 * is the harmless direction: it refuses and offers again.
 */
function withGapPin(config, dir) {
  if (config.baseBranchPattern) {
    // A getter, read on every resolve: the review server loads its config once
    // and lives for days, and a pin taken after it started must still count.
    Object.defineProperty(config, 'gapPin', { get: () => readBasePin(dir, config), enumerable: false })
  }
  return config
}

// THE MACHINE-LOCAL OVERLAY (feat-local-reviewers). A person's own reviewers,
// in a file under `.spec-env/`, which every install ignores and which lives
// beside the registry on this machine only. The committed config is shared, so
// a reviewer pointing at one machine's script would fail for the whole team.
const LOCAL_CONFIG_FILE = join('.spec-env', 'env.config.local.json')

// The keys the overlay may carry. One, deliberately: a general overlay would
// let one machine quietly change team policy (guards, landing).
const LOCAL_KEYS = { review: ['reviewers'] }

/**
 * Read the overlay. Never throws. Returns `{ file, reviewers, bad, notes }`:
 * `reviewers` normalised and ready to append, `bad` the dropped entries as
 * `{ index, reason }`, `notes` one line each for anything else to say.
 *
 * ABSENT IS THE USUAL CASE and says nothing. Everything that goes wrong is the
 * harmless direction: an unreadable file or a stray key is said once and
 * contributes nothing, so the committed config is never worse for it.
 */
function readLocalOverlay(dir) {
  const file = join(dir, LOCAL_CONFIG_FILE)
  const none = { file, reviewers: [], bad: [], notes: [] }
  let raw
  try {
    raw = readFileSync(file, 'utf-8')
  } catch (error) {
    if (error.code === 'ENOENT') return none
    return { ...none, notes: [`could not be read (${error.code || error.message}); ignored`] }
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    return { ...none, notes: [`is not valid JSON (${error.message}); ignored`] }
  }
  if (!isObject(parsed)) return { ...none, notes: ['is not a JSON object; ignored'] }
  const notes = []
  for (const top of Object.keys(parsed)) {
    if (!LOCAL_KEYS[top]) {
      notes.push(`"${top}" is not allowed here (only review.reviewers); ignored`)
      continue
    }
    if (!isObject(parsed[top])) continue
    for (const sub of Object.keys(parsed[top])) {
      if (!LOCAL_KEYS[top].includes(sub)) notes.push(`"${top}.${sub}" is not allowed here (only review.reviewers); ignored`)
    }
  }
  const list = isObject(parsed.review) && Array.isArray(parsed.review.reviewers) ? parsed.review.reviewers : []
  return { file, reviewers: normalizeReviewers(list), bad: collectBadReviewers({ review: { reviewers: list } }), notes }
}

/** Append the overlay's reviewers after the committed ones. Mutates `config`. */
function withLocalOverlay(config, local) {
  if (local.reviewers.length) config.review.reviewers = [...config.review.reviewers, ...local.reviewers]
  return config
}

function loadEnvConfig(dir = process.cwd()) {
  const base = defaults()
  const file = join(dir, CONFIG_FILE)

  let raw
  try {
    raw = readFileSync(file, 'utf-8')
  } catch (error) {
    if (error.code === 'ENOENT') {
      const local = readLocalOverlay(dir)
      return {
        config: withLocalOverlay(applyProviderSpecDocs(applyProviderEnvDefaults(base, null), null, dir), local),
        present: false,
        unknown: [],
        deprecated: [],
        badReviewers: [],
        local,
      }
    }
    throw error
  }

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`Invalid ${CONFIG_FILE.split(sep).join('/')}: ${error.message}`)
  }

  const local = readLocalOverlay(dir)
  return {
    config: withLocalOverlay(withGapPin(applyProviderSpecDocs(applyProviderEnvDefaults(mergeConfig(base, parsed), parsed), parsed, dir), dir), local),
    present: true,
    unknown: collectUnknownKeys(parsed),
    deprecated: collectDeprecatedKeys(parsed),
    badReviewers: collectBadReviewers(parsed),
    local,
  }
}

module.exports = {
  loadEnvConfig,
  readLocalOverlay,
  LOCAL_CONFIG_FILE,
  setProviderEnvDefaults,
  setProviderConfigFile,
  providerConfigured,
  resolveServePort,
  derivedServePort,
  servePortRoot,
  servePortReason,
  PORT_BASE,
  PORT_SPAN,
  collectUnknownKeys,
  RENAMED_KEYS,
  collectBadReviewers,
  readReviewer,
  mergeConfig,
  DEFAULT_CONFIG,
  DEFAULT_REVIEWER_TIMEOUT,
  REVIEWER_FORMATS,
  CONFIG_FILE,
}
