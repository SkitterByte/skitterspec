'use strict'

const fs = require('fs')
const path = require('path')
const os = require('os')
const { pathToFileURL } = require('url')
const { execFileSync, spawnSync } = require('child_process')
const { init, resync, reset, uninstall, disable, enable, checkSync, isExistingSetup, localSeedFiles } = require('./init.js')
const {
  detectReleaseTooling,
  removeReleaseTooling,
  releaseToolingNotice,
} = require('./deprecate.js')
const { loadEnvConfig, resolveServePort, servePortReason, RENAMED_KEYS } = require('./env/config.js')

// Named once so the advisory below and any future caller agree on the wording.
const ENV_CONFIG_LABEL = 'env.config.json'

// The `spec-env` verbs, in the order the usage line prints them. ONE list,
// because two drifted: `live` and `stage` were each added to the dispatcher and
// to this usage line while `--help` was left listing ten of twelve — separately,
// months apart, which is what makes it a missing constraint rather than two
// slips. An undocumented verb reads as a removed one.
//
// `cli-help-verbs.test.js` holds the three ends together: every verb here
// appears in HELP, HELP names no verb that is not here, and this list matches
// the `case` labels the dispatcher actually handles.
//
// The `review` SUB-ACTIONS (serve/arm/gate/skip) are deliberately absent — they
// are arguments to `review`, not verbs, and the usage block spells them out on
// their own lines below.
const SPEC_ENV_VERBS = Object.freeze([
  'up',
  'bootstrap',
  'down',
  'prune',
  'dev',
  'connect',
  'integrate',
  'disposition',
  'handoff',
  'hotfix',
  'live',
  'ide',
  'code',
  'review',
  'stage',
  'checks',
  'selfcheck',
  'sandbox',
  'manual',
  'steps',
  'ask',
  'needs',
  'turn',
  'status',
  'resolve',
  'resume',
  'wait',
  'run',
  'base',
  'nospec',
  'main',
  'project',
  'title',
])
const { forkMatch, planBaseReport } = require('./env/base.js')
const { readBasePin, writeBasePin, clearBasePin } = require('./env/basepin.js')
const {
  readRegistry,
  writeRegistry,
  allocateSlot,
  freeSlot,
  portOffset,
  recordSpecless,
  forgetSpecless,
  isSpecless,
} = require('./env/registry.js')
const {
  resolveSpec,
  resolveSpecless,
  resolveBaseBranch,
  describeBaseBranch,
  BaseUnresolvedError,
  gapNote,
  baseRemote,
  liveWorktreePaths,
  collectSpecFolders,
  allSpecs,
  assertPrimaryOnMain,
  currentBranch,
  repoInfo,
  expandTokens,
  splitPrefix,
  isEpic,
  parseBaseVersion,
  BUCKETS,
  readTicket,
  readPhases,
} = require('./env/resolve.js')
const { branchToSpec } = require('./tada/specs.js')
const { sessionTitle, markCleared, finishOf, tabOf, namedSpecOf, readTitles } = require('./env/title.js')
const { agentName } = require('./env/agents.js')
const { readLocal } = require('./env/ide.js')

const { ensureCode, codeFor, normaliseCode } = require('./env/code.js')

/**
 * The other skitterspec projects on this machine and the code each shows:
 * `[{ name, dir, code, pinned, product? }]` (feat-product-colours). A repo
 * with products is one entry per product, `<project>/<key>`, each its
 * committed `code`.
 *
 * The projects are the repos Claude Code sessions ran in (`knownDirs`, the list
 * `/spec-tada` and `update --all` read), kept only where a skitterspec manifest
 * says an install was made. WHAT WOULD FOOL THIS: a project never opened in a
 * session on this machine is not listed, so its code can be handed out again;
 * a project with codes off is left out, since it shows none. Either way the
 * cost is a repeated code, never a wrong write.
 */
function otherProjectCodes(dir) {
  const real = (p) => {
    try {
      return fs.realpathSync.native(p)
    } catch {
      return path.resolve(p)
    }
  }
  const me = real(dir)
  // Each folder a session ran in, resolved to its PROJECT folder in the primary
  // checkout, not its git root: a project in a subfolder of its repo
  // (feat-subfolder-project) keeps its manifest and config there
  // (bug-subfolder-project-codes). A worktree resolves to its primary.
  // WHAT WOULD FOOL THIS: a session launched ABOVE a subfolder project (at the
  // repo root) has no project marker on its way up, so it resolves to the root
  // and is skipped; the project is still found from any session run inside it.
  const repos = new Map()
  for (const d of knownDirs(defaultRoot())) {
    if (!fs.existsSync(d)) continue
    // A folder outside any repo anchors on itself, and the manifest check below
    // skips it unless it really is an installed project.
    const at = primaryAnchor(d, gitReader(d))
    if (!repos.has(real(at.dir))) repos.set(real(at.dir), at.dir)
  }
  const out = []
  for (const [key, repo] of repos) {
    if (key === me) continue
    if (!fs.existsSync(path.join(repo, 'specs', '.core', '.skitterspec-manifest.json'))) continue
    try {
      const { config } = loadEnvConfig(repo)
      if (config.session && config.session.code === false) continue
      const name = projectName(config) || path.basename(repo)
      const products = productsOrNull(repo)
      if (products) {
        for (const p of products.products) {
          out.push({ name: `${name}/${p.key}`, dir: repo, code: normaliseCode(p.code), pinned: true, product: p.key })
        }
        continue
      }
      const local = readLocal(repo, config)
      const pinned = Boolean(normaliseCode(config.session.code) || (local.ok && normaliseCode(local.data.code)))
      out.push({ name, dir: repo, config, code: codeFor(repo, config, name), pinned })
    } catch {
      // An unreadable config is that project's to fix; it holds no code here.
    }
  }
  // A project not kept yet shows the code it would take, which leads with the
  // letters after a prefix it shares with another project (skitterload → SKL).
  let myName = null
  try {
    myName = projectName(loadEnvConfig(dir).config)
  } catch {
    myName = null
  }
  const names = [myName, ...out.map((o) => o.name.split('/')[0])].filter(Boolean)
  for (const o of out) {
    if (!o.pinned && !o.product) o.code = codeFor(o.dir, o.config, o.name, names)
    delete o.config
  }
  return out.filter((o) => o.code).sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * A project's products when it configures them, else null. A malformed
 * `products.json` is null too: cannot tell, so the title falls back to the
 * project's own code (feat-product-colours decision 8).
 */
function productsOrNull(dir) {
  try {
    const cfg = require('./products.js').loadProducts(dir)
    return cfg.configured ? cfg : null
  } catch {
    return null
  }
}

/**
 * The code a session's title leads with: the spec's product's, else the
 * default product's, else the project's own (feat-product-colours decision 5).
 */
function sessionCode(dir, config, spec) {
  if (config.session.code === false) return null
  const products = productsOrNull(dir)
  if (products) {
    const key = spec && spec.product ? spec.product : products.defaultProduct
    const hit = products.products.find((p) => p.key === key)
    const code = hit ? normaliseCode(hit.code) : null
    if (code) return code
  }
  return ensureCode(dir, config, projectName(config), () => otherProjectCodes(dir))
}
const {
  primaryAnchor,
  attachProject,
  projectName,
  projectCategory,
  describeProject,
  repoRootOf,
  prefixOf,
  toRepoPath,
  projectRelative,
  fromRepoPath,
  projectIn,
  projectLine,
  shellPath,
} = require('./env/project.js')
const { IMPLICIT_ROOT, matchSpecPath, rootsOf, rootsAtRef, rootDirs, specRoots, folderRels, listSpecFolders } = require('./products.js')
const building = require('./env/building.js')
const {
  readReceipt,
  writeReceipt,
  clearReceipt,
  readLastLive,
  writeLastLive,
  clearLastLive,
  summarizeReceipt,
  migrationsHit,
  depsChanged,
  readBypass,
  writeBypass,
  bypassOffered,
  recordBypass,
  planTake,
  liveStateFor,
  liveStateLine,
  planRelease,
  runAfterSwitch,
  runSnapshot,
  snapshotPathFor,
  migrationsSinceTake,
  restoreSnapshot,
  restoreStep,
  readPendingRestore,
  pendingRestoreWarning,
  planAbort,
} = require('./env/live.js')
const { ensureWorktreeDirTrusted } = require('./env/trust.js')
const {
  rawGitReader,
  collectReview,
  reviewTierStack,
  reviewTierLine,
  reviewStackText,
  waitCovers,
  isTailnetAddress,
  tailnetLabel,
  renderReviewPage,
  renderReviewBlock,
  reviewOutPath,
  reviewFileUrl,
  readReviewUrl,
  publishedPageNotice,
  reviewServerNotice,
  resolveReader,
  writeReviewPage,
  reviewNotesPath,
  readNotes,
  writeNotes,
  VERDICTS,
  validateNotesBlob,
  phaseNumber,
  pageEnvelope,
  passStale,
  judgeVerdict,
  appendDecision,
  annotateLastDecision,
  readPending,
  writePending,
  claimPending,
  passesSince,
  waitForPass,
  WAIT_HEARTBEAT_MS,
  WAIT_RESHOW_EVERY,
  recordWaitStart,
  reshowDue,
  waitingPasses,
  describePending,
  pendingAge,
  reviewPendingPath,
  validateResolutions,
  mergeNotes,
  applyResolutions,
  COMMITTING,
  BUTTON_SETS,
  DEFAULT_BUTTON_SET,
  reviewGatePath,
  readGate,
  writeGate,
  writeRenderRecord,
  readRenderRecord,
  armGate,
  disarmGate,
  gateState,
  markGateOffered,
  grantPermit,
  permitHonoured,
} = require('./env/review.js')
const { handedTiers, revokeGrant } = require('./env/grant.js')
const {
  ENDINGS,
  parseRunHeader,
  resolveRun,
  switchMode,
  firstUnfinishedPhase,
  phaseFilesIn,
  userDefaultPath,
  readUserDefault,
  writeUserDefault,
  runPath,
  readRun,
  writeRun,
  openRun,
  currentPhase,
  recordPhase,
  recordStop,
  recordCompaction,
  endRun,
  compactionSummary,
} = require('./env/run.js')
const { reportHtmlFor, readReport, writeReport, validateReport, recordReport, reviewReportPath } = require('./env/report.js')
const { snapshotPath, pageHeadFor } = require('./env/runpage.js')
const {
  CHECKS_VERSION,
  BUNDLED_ADAPTERS,
  runReviewers,
  diffHashOf,
  readChecks,
  writeChecks,
  cacheHit,
  asCached,
  cachedReviewerRun,
} = require('./env/reviewers.js')
const autogate = require('./env/autogate.js')
const { planUp, planCheckoutUp, worktreeSteps } = require('./env/provision.js')
const { runBootstrap, describeStep } = require('./env/bootstrap.js')
const { classifyDirtyTree, dirtyPaths, specDocsIn, treeReader } = require('./env/classify.js')
const { isGitCommit } = require('./env/commitcmd.js')
const { planDown, planDownCheckout } = require('./env/teardown.js')
const {
  checkMainWrite,
  recordAllow,
  clearAllow,
  mainGuardStatus,
} = require('./env/mainguard.js')
const { planIntegrate, planIntegrateCheckout, planIntegratePr, planIntegrateDocs } = require('./env/integrate.js')
const { specBranchDocs, preferBranches } = require('./env/specbranches.js')
const {
  findTarget,
  planResume,
  planReopen,
  resumeLines,
  reopenLines,
  blockingNext,
  sameRef,
  waitState,
  parseBlockedOn,
  formatBlockedOn,
  setBlockedOn,
  headerValue: specHeaderValue,
  addDays,
  calendarDate,
} = require('./env/resume.js')
const { parseRemote, prFor, prPlanCommand, prAbandonCommand, preferRemoteBase, mergedAtHead } = require('./env/host.js')
const { collectDisposition } = require('./env/disposition.js')
const { planHandoff } = require('./env/handoff.js')
const { collectInFlight, detailOf, formatInFlight, isInFlight } = require('./env/inflight.js')
const { assembleBoard, formatProjectsBoard, boardJson } = require('./env/board.js')
const {
  epicStatus,
  formatEpicStatus,
  indexSpecTree,
  epicHeaders,
  memberCheck,
  bypassLine,
  appendChangelog,
  waitsMetByRebase,
} = require('./env/epic.js')
const { nextAction, readNextInputs, actionText, hubVerdicts } = require('./env/nextaction.js')
const {
  epicTree,
  workingTree,
  worktreeOverview,
  epicsInFlight,
  memberReaders,
  epicAnswer,
  readLastCompletedMember,
  writeLastCompletedMember,
  epicStillOpen,
} = require('./env/epicread.js')
const { planHotfixLand, planBranchHotfixLand, planBranchHotfixFinish, planHotfixFinish, shippedCandidates } = require('./env/hotfix.js')
const { runHotfixLand, describeStep: describeHotfixStep } = require('./env/hotfixland.js')
const { planDev } = require('./env/dev.js')
const { windowFor, windowLabel, humanLabel, localDay } = require('./tada/window.js')
const { ROUTE: TADA_ROUTE, tadaQuery, recapKey: tadaRecapKey, recapPath: tadaRecapPath } = require('./tada/serve.js')
const { defaultRoot, knownDirs } = require('./tada/transcripts.js')
const { setProjectKeys, setSessionCode } = require('./env/projectedit.js')
const { buildDigest, gitRepoOf } = require('./tada/digest.js')
const {
  readAllows: readProjectAllows,
  checkPath: checkProjectPath,
  checkCommand: checkProjectCommand,
  recordLift: recordProjectLift,
  clearLift: clearProjectLift,
} = require('./env/projectguard.js')
const { readRepoFacts } = require('./tada/repo.js')
const { formatTada } = require('./tada/format.js')
const { LOOKBACK_DAYS, activityTimes, lastActiveDay, readBlockers, buildTodo, formatTodo } = require('./tada/todo.js')
const { renderTadaPage } = require('./tada/page.js')
const { startProcess, stopProcess, waitHealthy, readPid, isAlive } = require('./env/supervise.js')
const { portsAnswering, portsInUseOn, waitListening } = require('./env/ports.js')
const {
  mintToken,
  servableSpecs,
  engineVersionFor,
  staleServer,
  pageTiers,
} = require('./env/serve.js')

const pkg = require('../package.json')

/**
 * The build stamp `build-dist.js` writes beside this file in a distribution:
 * `{ commit, dirty }`. Null when there is none — running from source, or a
 * build made without git — and null when it cannot be read, so `--version`
 * falls back to the bare version and never prints a commit it is unsure of.
 */
function readBuildStamp(dir = __dirname) {
  try {
    const stamp = JSON.parse(fs.readFileSync(path.join(dir, 'build-info.json'), 'utf8'))
    return stamp && typeof stamp.commit === 'string' && /^[0-9a-f]{4,40}$/.test(stamp.commit) ? stamp : null
  } catch {
    return null
  }
}

/** `25.4.2 (abc123def456)`, `… (abc123def456+dirty)`, or the bare version. Pure. */
function versionLine(version, stamp) {
  if (!stamp) return version
  return `${version} (${stamp.commit}${stamp.dirty ? '+dirty' : ''})`
}

// Commands this (tracker-free) base does NOT ship, and the distribution that
// does. Without this the base says only "unknown command: spec-sync", which a
// user correctly reads as "no such feature" — nothing anywhere named the
// distribution that has it, so they were stranded. Naming distributions here
// is a diagnostic string, not provider machinery: `init.js` already knows the
// provider config files by name in order to protect them. With two provider
// supersets the hand-off names both where both ship the command, and the one
// that does where only one does.
const PROVIDER_COMMANDS = {
  'spec-sync': '@skitterbyte/skitterspec-linear, @skitterbyte/skitterspec-jira, @skitterbyte/skitterspec-github or @skitterbyte/skitterspec-azure-boards',
  'spec-sanitise': '@skitterbyte/skitterspec-linear',
}

function unknownCommand(cmd) {
  const dist = PROVIDER_COMMANDS[cmd]
  if (dist) {
    return (
      `unknown command: ${cmd} — this is the base distribution, which does not ` +
      `ship it.\n  ${cmd} comes from ${dist} (a superset of this package): ` +
      `install that instead.`
    )
  }
  return `unknown command: ${cmd} (try --help)`
}

const HELP = `skitterspec — spec-driven-development for Claude Code

Usage:
  skitterspec init [dir]      Install the spec lifecycle skills, rule, and specs/
                              folders. On an already-set-up repo it detects that
                              and offers resync / start-again / leave (interactive)
                              — non-interactively it just adds anything missing.
  skitterspec update [dir]    Resync managed files to the latest, keeping your
                              edits (--force to overwrite). Leaves specs/ + live
                              .core config alone. --check reports what it would
                              change and writes nothing. --all updates every
                              local install this machine's Claude Code has run
                              in, each with its own provider; team installs are
                              listed, not written.
  skitterspec uninstall [dir] Take a local install (init --local) back off this
                              machine: managed files, hooks, the CLAUDE.local.md
                              block, the git excludes. Prints the plan; --yes
                              acts. Edited files are kept; specs are untouched.
                              Refuses a team install, or while a spec is in flight.
  skitterspec disable [dir]   Switch a local install off for this machine's
                              Claude — skills, commands, rules, hooks, the
                              CLAUDE.local.md block — leaving the files on disk.
  skitterspec enable [dir]    Switch it back on; installs it (init --local) when
                              there is nothing here to switch on.
  skitterspec spec-env <cmd>  Per-spec isolation engine (opt-in; needs
                              specs/.core/env.config.json). Subcommands:
                                up <spec>         print the plan to provision a worktree
                                                  (prints commands; creates nothing)
                                                  --docs: a tree to write documents in — no
                                                  setup commands
                                                  --plan: write nothing, not even the trust
                                                  entry or the registry record
                                bootstrap [spec]  run the worktree's seeds, env file, setup
                                                  and stack itself, in the worktree — after
                                                  \`up\`'s worktree add (--docs: seeds only;
                                                  --plan: describe, run nothing; --json)
                                nospec <name>     record a branch with no spec document
                                                  (/no-spec work) and print its plan
                                main <check|allow|status>
                                                  the main guard — is a write about to land
                                                  on the base branch? (/allow-base lifts it)
                                project <check|allow|status>
                                                  the project guard — is a write or a lifecycle
                                                  command aimed at another skitterspec project?
                                                  (/allow-project <name> lifts it)
                                down <spec>       tear down (guards; --force)
                                prune             reap a stale review-server pidfile
                                dev up <spec>     start host dev servers on the spec's ports
                                dev down <spec>   stop the spec's host dev servers
                                                  (--plan on either: describe, touch nothing)
                                connect           retired — points to /spec-live and dev up
                                integrate <spec>  plan the land: rebase + fast-forward, or in PR
                                                  mode push + PR (--push, --draft, --strategy);
                                                  --docs: under specDocs "branch", publish only
                                disposition <spec>
                                                  list unticked tasks, open phases and surfaced
                                                  follow-ups to dispose before a PR goes ready;
                                                  --reviewers: also run the reviewers over the
                                                  branch and list open ERROR findings
                                handoff <spec>    plan handing a spec to someone else: publish
                                                  its branch, write the ticket note (--json)
                                hotfix land <spec>
                                                  release, push (--push), carry a hotfix to
                                                  the base branch (--plan, --also <tag>)
                                hotfix finish <spec>
                                                  tear a landed hotfix down once it deployed
                                live <spec>       check a spec out in the primary checkout so
                                                  the running dev server serves it (take |
                                                  release | abort | status; main hands it back)
                                ide [spec]        open the spec's worktree in your IDE
                                                  (--with <ide> this run; --set <ide> |
                                                   --unset this project on this machine)
                                code [ABC]        this project's code in session titles, and each
                                                  product's; ABC sets session.code in the
                                                  env.config.json you stand in (--unset removes it)
                                review <spec>     write an HTML page of the spec's diff
                                                  (--branch for the whole spec; --out, --json)
                                                  (--notes <json> merges a review pass back;
                                                   --resolve <json> records what was done;
                                                   --run-reviewers runs review.reviewers)
                                stage [spec]      split the uncommitted tree into this spec's
                                                  documents and everything else
                                checks [spec]     run complete.checks in the spec's worktree
                                                  (advisory — always exits 0)
                                selfcheck [spec]  run the phase's ## Self-checks and record them
                                                  (--phase <n>; --all re-runs ticked ones; a fail exits 1)
                                sandbox <up|status|down> <spec>
                                                  a host of its own for live drills: its own state,
                                                  hub and port; the operator's host is not touched
                                                  (run <spec> <target> <verb>; kill <spec> <session|host>
                                                  signals only a process the sandbox started;
                                                  up --claude <path> runs that CLI in its sessions)
                                manual [spec]     the open manual steps, commands verbatim
                                needs [spec]      what it waits on from you: questions, a review, steps
                                                  (--results <file|->: tick the steps the pasted output marks ok)
                                                  (--script sh|ps prints a run-all script)
                                steps [spec]      results and presses sent from the page's Steps tab
                                                  (--apply · wait --since · --claim-since · --judge <id> --verdict --why)
                                                  (--apply writes them into the phase files · --json)
                                ask [spec]        a question for the reader, answered on the page or here
                                                  (--file <q.json> asks · wait --since · answer <id> · --claim-since [--all])
                                turn post|show    the agent's turn: what it needs, in order, one at a time
                                                  (post <spec> --file <turn.json> [--reply "<text>" --changed])
                                status            list provisioned specs + port blocks
                                resolve <spec>    print resolved slug/type/branch/paths
                                title             what a session standing in --dir should be
                                                  called (--session <id> [--current <title>]
                                                  [--prompt <text>] --json); null = leave it;
                                                  --cleared records a /clear; --tab "<args>"
                                                  is what /spec-tab prints
                                resume [spec|#N]  an in-flight spec: its blockers, and the plan
                                                  to rebuild its worktree from its branch
                                                  (prints commands; creates nothing)
                                                  --reopen: a completed spec, re-opened on a
                                                  fresh branch from the base
                                wait happened|check <spec> [--phase N]
                                                  rewrite a Blocked on: line's dates:
                                                  happened [--on D] turns (after Nd) into
                                                  (until D+N); check --in Nd|--on D sets
                                                  when to ask again (prints the new line);
                                                  due: this project's waits to ask about
                                                  or resume, in one line (--json)
                                run <action> [spec]  an autonomous run: resolve (mode + ending,
                                                  --auto|--supervised, --then pause|push|pr),
                                                  phase <n> --commit <sha>, stop --reason,
                                                  compacted, end, status
                                base              fetch, list baseBranchPattern matches
                                                  newest-first, mark the base, and name
                                                  specs forked from an older match
                                                  (--use-fallback pins the fallback
                                                   while nothing matches; --unpin)
  skitterspec status          What is in flight here: every spec with a worktree,
                              its bucket and phase progress read from that
                              worktree (--json). Offline; always exits 0.
                              --board groups every spec in flight across your
                              projects: Needs you, Running, Parked, Done
                              today, Backlog. Scoped as todo (--here,
                              --all-projects).
  skitterspec epic status <epic>
                              An epic's members, from their Epic: and Waits on:
                              headers: ready now, blocked and on what, cannot
                              tell, waves, sync points, never-together pairs
                              and free lanes (--json). Waits are met only on
                              the base branch. Always exits 0.
  skitterspec epic check <spec> [--phase N]
                              What starting a member (or building phase N)
                              should hear: unmet waits, with a bypass offer the
                              first time, and members on the same files in
                              flight. Silent when nothing; never refuses.
  skitterspec epic bypass <spec> [--phase N]
                              Build past an unmet wait, recorded as a dated
                              line in the member's Changelog.
  skitterspec spec move <name> --product <key>
                              Move a spec into another product's specs folder:
                              git mv into the same bucket there, and rewrite its
                              Product: header. Commits nothing; prints the
                              pathspec for /commit. Run it in the tree that
                              holds the spec (--json).
  skitterspec commands [filter]
                              Every slash command, skill and CLI verb here,
                              with what it does and how to run it; a filter
                              word narrows it. Read-only (--json).
  skitterspec settings [<name> [<value>|--unset]]
                              Every setting, grouped, with its value, where it
                              came from, team or you, and a line of help. A
                              name shows one; a value sets it (team ones in the
                              env.config.json you stand in, for you to commit).
                              Never reads or sets a secret (--json).
  skitterspec products        Where this project's specs live: each product's
                              key, three-letter code and specs folder, from
                              specs/.core/products.json, and the default one
                              (--json). Without the file: one folder, specs/.
                              Exits 1 only for a malformed file.
  skitterspec project         This project's name and category, and where each
                              comes from. --name <n> / --category <c> set them
                              in specs/.core/env.config.json ("" clears),
                              editing only those keys; --categories lists the
                              categories your other projects use (--json).
  skitterspec eval sessions   How much this project's sessions stopped for you:
                              every review banner, question, steps wait,
                              refused permission and ⏸/⚠️/❌ hand-back, classed
                              needed, avoidable or
                              unclassed by a named rule. --since <when> (today
                              by default), --until <when>, --json. Reads this
                              project's transcripts only; prints no message
                              text. Also counts off-hub links, double-verdict
                              pages and stale-waiting passes, and the change
                              against specs/.core/eval-baseline.json.
                              Read-only; exits 0.
  skitterspec eval baseline   Writes that score to specs/.core/eval-baseline.json
                              (counts only), to commit as the before.
  skitterspec eval run <scenario>
                              Builds a fixture spec (two-green-phases,
                              manual-step, open-decision) in a throwaway repo,
                              scores its session and checks the stops it
                              expects; exits 1 on a miss. Runs real claude
                              headless, which spends tokens; --claude <path>
                              runs a stand-in (scripts/stub-claude.cjs).
  skitterspec tada            What you did in Claude Code: the window's sessions,
                              commits and spec moves across every project,
                              folded into each repo and grouped by spec.
                              --since <when> (to now) or --on <when> (that day):
                              today, yesterday, last friday, 3 days ago, 2w,
                              2026-11-06 or 6 Nov. Scoped to projects sharing
                              this one's project.category (--all-projects for
                              every project). Prompts on branches with no spec
                              are left out unless they led to one (--chat keeps
                              them). --here for this repo only,
                              --json, --page [--summary <recap.md>] for an HTML
                              page. Reads ~/.claude/projects; exits 0 unless the
                              window cannot be read.
  skitterspec todo            Where you left off: each project as it stood on
                              the last day with activity (up to 14 days back),
                              its open specs and next actions, review verdicts
                              waiting and gates armed, and today so far. Same
                              scope as tada (--here, --all-projects), --json,
                              --page [--summary <recap.md>].
  skitterspec hub <start|stop|status|url|rotate>
                              One page for every project on this machine, at a
                              link that survives a restart (--port, --host,
                              --state-dir, --json). url prints local, network
                              and remote; rotate mints a new link.
  skitterspec hub tailnet <on|off|status>
                              The hub at your tailnet's HTTPS address, through
                              tailscale serve (--https-port when 443's / is
                              taken). Changes Tailscale, so a person runs it.
  skitterspec hub password [--clear]
                              The password a LAN device logs in with. This
                              machine and your tailnet need none. Asked with
                              no echo, so a person runs it; setting or
                              clearing it logs every device out.
  skitterspec up [--all] [--json] [--no-qr]
                              The hub, this project's review server (every
                              project's with --all) and the relay, brought up
                              together, each with its engine and every address,
                              ending on a QR code for the phone.
  skitterspec restart [--all] [--json]
                              Restart them; links survive (tokens are stored).
  skitterspec down [--all] [--hub]
                              Stop this project's review server (every one with
                              --all); the hub only with --hub or --all.
  skitterspec relay up --local
                              Run a relay on this machine: build it from this
                              skitterspec, run it in Docker, open Tailscale
                              Funnel on 8443, point the hub at it and print the
                              phone address. Changes Tailscale, so you run it.
  skitterspec relay down      Stop the local relay (its pairings are kept),
                              close Funnel on 8443 and unset relay.url.
  skitterspec relay secret <set|clear|status>
                              The relay's hub secret, stored once on this
                              machine (asked for with echo off) so the hub
                              pushes without it exported; an exported variable
                              still wins. set and clear are yours to run.
  skitterspec hub relay <status|pair>
                              What this machine sends to its self-hosted relay
                              (relay.url) and what the hub last managed to;
                              only projects with hub.relay true are sent. pair
                              mints a one-time code to pair a phone there.
  skitterspec host <start|stop|status|run>
                              This project's hosted sessions: your own claude
                              CLI, headless, one session per spec. run <spec>
                              <start|next|resume|complete|pr>, or run
                              idea:<id> spec. Fixed verbs only (--state-dir,
                              --json).
  skitterspec canary run [--claude <path>] [--drill stall|host] [--keep] [--json]
                              A real end-to-end run: a scratch project, its own
                              host, and the toy spec built on auto by a real
                              claude session, each state timed. Spends tokens,
                              so a person runs it. --claude takes a stand-in.
                              --drill stall ends the session mid-turn and
                              expects one automatic resume; --drill host
                              restarts the host at the final wait and expects
                              the wake.
  skitterspec canary status [--json]
                              The last canary result on this machine, and when.
  skitterspec agent <cmd>     This session's spec, for the hub. bind <spec> says
                              this session works it (refused while another
                              running session holds it), unbind releases it,
                              status shows it, name gives the session its
                              agent name now (--session, --json). hold
                              <session|spec> [--note <t>] stops a session: its
                              next tool call is refused and nothing wakes it.
  skitterspec agent release <session|spec>
                              Lift a hold, so the session can run again. A
                              person's verb: refused inside a Claude session.
  skitterspec idea <cmd>      Ideas not specced yet, where the team can see them:
                              in the tracker when the provider holds ideas, else
                              specs/ideas.md landed on the base branch (never
                              pushed — it prints the push). Subcommands:
                                add <text>        capture one; first line is the title
                                list              what is waiting (--count, --json)
                                drop <id>         discard one (--reason <why>)
  skitterspec report-issue    Send a bug or feature request to skitterspec's own
                              issues: --kind bug|feature --title <t>
                              --body-file <f> [--skill <name>]. Prints the
                              redacted report, likely duplicates and a
                              prefilled form URL; --open opens it. Nothing is
                              filed until you press Submit. --json.
  skitterspec gating <cmd>    Release-gating check (opt-in; needs
                              specs/.core/gating.config.json). Subcommands:
                                check [spec]      report specs with no recorded gating
                                                  decision (--all, --json). Advisory:
                                                  always exits 0, never blocks.
  skitterspec --help          Show this help
  skitterspec --version       Print version

Options (init / update):
  --resync                 (init) Update managed files to latest, keep your edits
  --reset                  (init) Start again: reset managed scaffolding fresh
                           (needs --yes; never touches your specs or config)
  --force                  Overwrite skill/rule/script files that already exist
  --diff                   (update) Show the upstream changes each customized
                           file declined, as a unified diff
  --dir <path>             Target project dir (default: positional arg or cwd)
  --gating                 (init) Adopt release gating: each spec records whether
                           it ships behind a feature flag
  --local                  (init) Keep the install on this machine: managed
                           files excluded from git, hooks in
                           settings.local.json, the block in CLAUDE.local.md.
                           For one developer on a shared repo — never a team
  --no-claude-md           Skip creating/patching CLAUDE.md
  --yes, -y               Accept defaults; skip the interactive setup prompts
  --isolation / --no-isolation        Enable/skip per-spec isolation (a git
                                      worktree per spec; writes env.config.json)
  --name <name> / --category <c>      (init --isolation) Write project.name /
                                      project.category into env.config.json
  --remove-release-tooling            (update) Remove leftover release tooling
                                      non-interactively (moved to skittership)

Examples:
  npx @skitterbyte/skitterspec init
  npx @skitterbyte/skitterspec init ./my-app --yes
  npx @skitterbyte/skitterspec init --isolation
  npx @skitterbyte/skitterspec update --force
`

function parse(argv) {
  const opts = {
    force: false,
    claudeMd: true,
    dir: null,
    yes: false,
    isolation: undefined,
    removeReleaseTooling: false,
    resync: false,
    reset: false,
    diff: false,
    check: false,
  }
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--force') opts.force = true
    else if (a === '--no-claude-md') opts.claudeMd = false
    else if (a === '--yes' || a === '-y') opts.yes = true
    else if (a === '--local') opts.local = true
    else if (a === '--isolation') opts.isolation = true
    else if (a === '--no-isolation') opts.isolation = false
    else if (a === '--gating') opts.gating = true
    else if (a === '--no-gating') opts.gating = false
    else if (a === '--all') opts.all = true
    else if (a === '--json') opts.json = true
    else if (a === '--remove-release-tooling') opts.removeReleaseTooling = true
    else if (a === '--resync') opts.resync = true
    else if (a === '--reset') opts.reset = true
    else if (a === '--diff') opts.diff = true
    else if (a === '--check') opts.check = true
    else if (a === '--dir') opts.dir = argv[++i]
    else if (a === '--name' || a === '--category') {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      opts.project = { ...opts.project, [a.slice(2)]: v }
    } else if (a.startsWith('--')) throw new Error(`unknown option: ${a}`)
    else positional.push(a)
  }
  return { opts, positional }
}

// `update --all`: plan from Claude Code's project list, run each project's own
// distribution, one line per project. Exit 1 only when an update failed.
function updateAll() {
  const { planUpdateAll, runUpdateAll } = require('./updateall.js')
  const { readManifest, hasPathInstall } = require('./init.js')
  const git = (dir, args) => {
    try {
      return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return null
    }
  }
  const rows = planUpdateAll({
    dirs: knownDirs(defaultRoot()),
    exists: fs.existsSync,
    git,
    readManifest,
    onPath: (bin) => hasPathInstall(process.env, bin),
  })
  if (!rows.length) {
    process.stdout.write("update --all — no skitterspec installs found in Claude Code's project list\n")
    return 0
  }
  process.stdout.write(`update --all — ${rows.length} project${rows.length === 1 ? '' : 's'}\n`)
  // The run is in the project folder with no dir argument, so no path is ever
  // quoted for a shell — cmd.exe needs the shell to start a `.cmd` shim.
  const run = (bin, _args, cwd) =>
    spawnSync(bin, ['update'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' })
  const { lines, failed } = runUpdateAll(rows, run)
  for (const l of lines) process.stdout.write(`${l}\n`)
  return failed ? 1 : 0
}

// After an `update`, clean up release tooling left by an older skitterspec (it
// now lives in @skitterbyte/skittership). Deletes only on an explicit interactive
// "yes" or --remove-release-tooling; a non-TTY/--yes run only prints the pointer,
// so CI never mutates files. Nothing to do when no release tooling is present.
async function cleanupReleaseTooling(dir, opts) {
  const detection = detectReleaseTooling(dir)
  if (!detection.present) return

  const printRemoved = (removed) => {
    process.stdout.write('\nRemoved release tooling (moved to @skitterbyte/skittership):\n')
    for (const it of removed) process.stdout.write(`  ${it}\n`)
    process.stdout.write('Your CHANGELOG.md / RELEASES.md content was left untouched.\n')
  }

  if (opts.removeReleaseTooling) {
    printRemoved(removeReleaseTooling(dir, detection).removed)
    return
  }

  const interactive = Boolean(process.stdin.isTTY) && !opts.yes
  if (!interactive) {
    process.stdout.write(`\n${releaseToolingNotice()}\n`)
    return
  }

  const { confirmRemoveReleaseTooling } = require('./prompts.js')
  if (await confirmRemoveReleaseTooling(detection)) {
    printRemoved(removeReleaseTooling(dir, detection).removed)
  } else {
    process.stdout.write(`\n${releaseToolingNotice()}\n`)
  }
}

// --- spec-env: per-spec isolation engine (Phase 1: status + resolve) --------

/**
 * Print what is provisioned: every spec that owns a git worktree, with its slot
 * and port block when it has one.
 *
 * The worktree — not the slot registry — is what "provisioned" means. A slot
 * is allocated only by `spec-env dev up`, so a spec with no dev servers never
 * enters the registry. Reading the registry alone reported `no provisioned
 * specs` while worktrees were standing.
 *
 * The registry is still read, but only to ANNOTATE a spec that has a slot — it
 * is the authority on port blocks and nothing else.
 *
 * BLIND SPOT: a worktree removed behind git's back (`rm -rf` without
 * `git worktree prune`) stays listed until pruned. That over-reports, which is
 * the harmless direction for a read-only report.
 */
/**
 * The reviews sidecar directory for this repo. Named once, because the scan and
 * everything that renders it must agree on where to look.
 */
function reviewsDirFor(dir, config) {
  return path.join(dir, stateDirLabel(config), 'reviews')
}

/**
 * Render "what is waiting" for a human. Returns '' when nothing is — a repo
 * with no waiting pass must read exactly as it did before this existed, so the
 * heading is absent rather than printed over an empty list.
 */
function waitingSection(dir, config, now = new Date().toISOString()) {
  const found = waitingPasses(reviewsDirFor(dir, config))
  if (!found.passes.length && !found.unreadable.length) return ''
  const width = Math.max(0, ...found.passes.map((p) => p.spec.length))
  const rows = found.passes
    .map(
      (p) =>
        `  ${p.spec.padEnd(width)}  ${p.code} · ${p.action || p.verdict || 'no verdict'} · ` +
          `${pendingAge(p.at, now)}\n`,
    )
    .join('')
  // Named, never counted as zero: an unreadable store holds someone's pass, and
  // reporting "nothing waiting" over it is the one answer certainly wrong.
  const broken = found.unreadable
    .map((folder) => `  ${folder}: its pending store is not readable JSON — move it aside\n`)
    .join('')
  // The disown line only where there is something to disown. It is information
  // beside a list, not an instruction to act on every pass in it.
  const how = found.passes.length
    ? '  disown one with: skitterspec spec-env review <spec> --drop <code>\n'
    : ''
  return `\nReviews waiting:\n${rows}${broken}${how}`
}

// `review waiting` — the same answer on its own, for a caller who wants only
// this. It claims nothing and exits 0 whatever it finds: a waiting pass is
// information, never an accusation.
function specEnvReviewWaiting(dir, config, flags) {
  const found = waitingPasses(reviewsDirFor(dir, config))
  if (flags.json) {
    // ABSENT, NOT EMPTY. A consumer that predates this must see a
    // byte-identical object when there is nothing waiting.
    const out = {}
    if (found.passes.length) out.waiting = found.passes
    if (found.unreadable.length) out.unreadable = found.unreadable
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    return
  }
  const section = waitingSection(dir, config)
  process.stdout.write(section ? `${section.replace(/^\n/, '')}` : 'spec-env review: nothing waiting.\n')
}

// Every spec with a worktree of its own, sorted. Shared by `spec-env status` and
// the top-level `skitterspec status`, so the two can never disagree about what
// is provisioned.
function provisionedSpecs(dir, config) {
  const worktreePaths = liveWorktreePaths(gitReader(dir))
  return (
    allSpecs(dir, config, worktreePaths, speclessMap(dir, config))
      .map((s) => ({
        folder: s.folder,
        wt: path.resolve(s.worktreePath),
        project: path.resolve(s.projectPath),
        specless: s.specless,
      }))
      // The primary checkout is itself in `git worktree list`; a spec is
      // provisioned only when it has its OWN worktree, separate from it.
      .filter((s) => s.wt !== dir && worktreePaths.has(s.wt))
      .sort((a, b) => a.folder.localeCompare(b.folder))
  )
}

function specEnvStatus(dir, config) {
  const provisioned = provisionedSpecs(dir, config)
  // A base held on the fallback is worth one line wherever work is listed: it
  // is the state every fork and land is in until the next release branch.
  const gap = gapNote(config, gitReader(dir))
  if (gap) process.stdout.write(`spec-env: base ${config.gapPin.base} — ${gap}\n`)

  // REACHED EITHER WAY. This used to return here, so a repo with nothing in
  // flight could say nothing about a waiting pass — and a repo with nothing in
  // flight is exactly where one hides longest.
  if (!provisioned.length) {
    process.stdout.write(`spec-env: no provisioned specs.\n${waitingSection(dir, config)}`)
    return
  }

  const registry = readRegistry(dir, config)
  const rows = collectInFlight({ dir, provisioned })
  process.stdout.write('Provisioned specs:\n')
  for (const [i, { folder, project, specless }] of provisioned.entries()) {
    const slot = registry.slots[folder]
    let ports = ''
    if (slot !== undefined) {
      const off = portOffset(slot, config)
      ports = `  slot ${slot}  ports ${off}-${off + config.ports.perSpec - 1}`
    }
    // SAID, not left to be noticed. A `/no-spec` branch appears in this list
    // because it has a worktree like everything else, and a reader who goes
    // looking for `specs/**/<name>/` must not conclude the repo is broken when
    // there is nothing there — it is not missing, there never was one.
    const tag = specless ? '  (no spec)' : ''
    // The worktree's own reading — bucket, progress, any legacy header — after
    // everything this line already carried, so the line is a superset of it.
    const detail = specless ? '' : `  ${detailOf(rows[i])}`
    // The project folder inside the worktree: where a session works on it.
    process.stdout.write(`  ${folder}${tag}${ports}${detail}\n    ${path.relative(dir, project) || project}\n`)
  }
  process.stdout.write(waitingSection(dir, config))
}

/**
 * `skitterspec status` — what is being worked on here, read from each spec's
 * own worktree. Offline and instant: no tracker is asked, ever. Exits 0 in
 * every state, an idle repo included — an empty answer is not a finding.
 */
function inFlightStatus(argv) {
  const json = argv.includes('--json')
  const at = argv.indexOf('--dir')
  const from = path.resolve(at !== -1 && argv[at + 1] ? argv[at + 1] : process.cwd())
  if (argv.includes('--board')) return boardStatus(argv, from)
  const { anchor, present, rows } = inFlightRows(from)
  if (json) {
    const specs = rows.map((r) => ({ ...r, inFlight: isInFlight(r) }))
    process.stdout.write(JSON.stringify({ isolation: present, specs }, null, 2) + '\n')
    return
  }
  if (!present) {
    process.stdout.write('no specs in flight — isolation is not enabled here, so no spec has a worktree.\n')
    return
  }
  process.stdout.write(projectLine(anchor) + formatInFlight(rows, { dir: anchor.dir }))
}

/**
 * `skitterspec status --board` — every spec in flight across the projects in
 * scope, in four groups (feat-spec-board). Scoped as `/spec-todo` is: this
 * project's category by default, `--here` for this repo alone,
 * `--all-projects` for everything. Projects are the tada digest's, so the two
 * cannot disagree about which exist. Read-only, and exits 0 always.
 *
 * WHAT WOULD FOOL THE DISCOVERY: a project counts once a Claude session has
 * worked in it within the lookback (`LOOKBACK_DAYS`). One left alone longer is
 * not on the board — the same horizon `/spec-todo` has. The project this runs
 * from is always on it.
 */
async function boardStatus(argv, from) {
  const json = argv.includes('--json')
  const flags = { on: null, since: null, all: argv.includes('--all-projects'), chat: false, here: argv.includes('--here') }
  const home = primaryAnchor(from, gitReader(from)).dir
  const now = new Date()
  const today = windowFor({}, now)

  // Keyed by real path: a recorded project (phase 4) and the same project
  // found through a transcript can spell its folder two ways (/var, /private/var).
  const repos = new Map()
  const seen = new Set()
  const realOf = (p) => {
    try {
      return fs.realpathSync.native(p)
    } catch {
      return path.resolve(p)
    }
  }
  const add = (repo, name) => {
    if (!repo || seen.has(realOf(repo))) return
    seen.add(realOf(repo))
    repos.set(repo, name || path.basename(repo))
  }
  add(home, null)
  if (!flags.here) {
    const lookback = { since: new Date(today.since.getFullYear(), today.since.getMonth(), today.since.getDate() - LOOKBACK_DAYS), until: today.until }
    const scan = await tadaDigest(lookback, flags, { chat: true, open: false, cwd: from, light: true })
    for (const p of scan.projects) if (p.repo && p.skitterspec) add(p.repo, p.name)
    // In scope or not cannot be told for these; reading their rows fails the
    // same way, and that failure is their cannot-tell line.
    for (const u of scan.unscoped || []) add(u.repo, u.name)
    // And every project the CLI recorded (feat-hub-followups phase 4): one
    // Claude Code never ran in, or not within the lookback. All projects
    // only: a recorded project's category is not known without reading it.
    if (flags.all) for (const dir of require('./projects.js').list()) add(dir, null)
  }

  // Done today: a spec moved to complete/ or cancelled/ in today's commits.
  const doneIn = new Map()
  try {
    const day = await tadaDigest(today, flags, { open: false, cwd: from })
    for (const p of day.projects) {
      const done = p.groups.flatMap((g) => g.events.filter((e) => e.kind === 'completed' || e.kind === 'cancelled').map((e) => e.spec))
      if (done.length) doneIn.set(p.repo, done)
    }
  } catch {
    // No transcripts to read is no Done today, never a failed board.
  }

  const projects = [...repos].map(([repo, name]) => {
    const here = repo === home
    try {
      const { present, rows, config } = inFlightRows(repo)
      const label = projectName(config) || name
      // Isolation off is a project with no worktrees: a true empty answer.
      return { name: label, repo, here, rows: present ? rows : [], done: doneIn.get(repo) || [] }
    } catch (e) {
      return { name, repo, here, rows: null, reason: e.message.split('\n')[0], done: [] }
    }
  })
  const board = assembleBoard({ projects })
  if (json) {
    process.stdout.write(JSON.stringify({ scope: flags.here ? 'here' : flags.all ? 'all' : 'category', ...boardJson(board) }, null, 2) + '\n')
    return
  }
  process.stdout.write(formatProjectsBoard(board))
}

/**
 * The rows behind `skitterspec status`, read from `from`'s repo — shared with
 * `skitterspec tada`, whose open items are exactly these, so the two can never
 * disagree about what is in flight.
 */
/**
 * A spec still being written (feat-hub-followups phase 5): its worktree is
 * provisioned but its folder is not, as when Spec it starts a hosted /spec.
 * Its grill asks on its page, so an open question puts it in Needs you, as
 * any other spec's would. Null when it has none, or the store cannot be read
 * (cannot tell, so the row stays as it was).
 */
function askingWhileWritten(dir, r) {
  if (r.found || !r.worktree) return null
  try {
    const ask = require('./env/ask.js')
    const qs = ask.readQuestions(reviewOutPath(dir, r.spec), r.spec)
    if (qs.corrupt) return null
    const open = ask.openQuestions(qs.store)
    if (!open.length) return null
    const questions = open.map((q) => ({
      id: q.id,
      text: q.text,
      options: Array.isArray(q.options) ? q.options.map((o) => ({ value: o.value, label: o.label, ...(o.hint ? { hint: o.hint } : {}) })) : [],
      free: q.free === true,
      ...(q.detail ? { detail: q.detail } : {}),
    }))
    const why = open.length === 1 ? `asked: ${open[0].text}` : `${open.length} questions are open`
    return { ...r, specless: false, questions, next: { verb: 'answer', state: `being written · ${open.length === 1 ? '1 question' : `${open.length} questions`} open`, command: null, link: null, why } }
  } catch {
    return null
  }
}

function inFlightRows(from) {
  const anchor = primaryAnchor(from, gitReader(from))
  const dir = anchor.dir
  const { config, present } = loadEnvConfig(dir)
  attachProject(config, anchor)
  const rows = (present ? collectInFlight({ dir, provisioned: provisionedSpecs(dir, config) }) : []).map((r) => {
    // Only a spec whose own copy was read, and which is still in flight, gets
    // a next action — a finished or unreadable one has nothing true to offer.
    if (!(isInFlight(r) && r.found)) return askingWhileWritten(dir, r) || r
    const inputs = readNextInputs({
      folder: r.spec,
      bucket: r.bucket,
      worktree: r.worktree,
      outPath: reviewOutPath(dir, r.spec),
      required: config.review.required,
      git: gitReader(r.worktree),
      stateDir: path.join(dir, stateDirLabel(config)),
      today: localDay(new Date()),
    })
    // The open questions ride on the row too, so the board and the hub list
    // the same ones (feat-spec-page-questions).
    // Why its run stopped early, or null (feat-run-stall-watchdog). Whether
    // anything is owed is `nextAction`'s own precedence, so it is not asked
    // here; any read that fails is no stall.
    let stalled = null
    try {
      const needs = require('./env/needs.js')
      const found = needs.stalledOf({ ...needs.readStall(dir, config, { folder: r.spec }), owed: false })
      stalled = found ? found.reason : null
    } catch {
      stalled = null
    }
    const next = nextAction({ spec: r.spec, ...inputs, stalled })
    // What a hub row may press for it (feat-hub-verdicts), and the phase the
    // press is given against, so a stale one is caught by the project.
    const verdicts = hubVerdicts(next, inputs)
    const review = verdicts.length ? { verdicts, phase: inputs.page.phase } : null
    return { ...r, questions: inputs.questions, turn: inputs.turn, next, review }
  })
  return { anchor, present, rows, config }
}

/**
 * `skitterspec project` — what this project is called and which category it is
 * in, and the one way to set them. It writes the checkout it runs in (in a
 * worktree, that is the branch), and leaves committing to the caller.
 *
 * NO env.config.json, NO WRITE. That file's presence is what turns isolation
 * on, so creating it to hold a category would change how every skill behaves
 * as a side effect of naming a project.
 */
function projectCommand(argv) {
  const json = argv.includes('--json')
  if (argv.includes('--categories')) return projectCategories(json)

  const cwd = process.cwd()
  const anchor = primaryAnchor(cwd, gitReader(cwd))
  const top = gitReader(cwd)(['rev-parse', '--show-toplevel'])
  // THE TREE YOU ARE STANDING IN, never the primary checkout: a worktree's
  // config is the branch's, and that is where the change is meant to land.
  const dir = top ? projectIn(path.resolve(top), anchor.prefix) : cwd
  const file = path.join(dir, 'specs', '.core', 'env.config.json')
  const refuse = (why) => {
    process.stderr.write(`skitterspec project: ${why}\n`)
    process.exitCode = 1
  }

  const changes = {}
  for (const k of ['name', 'category']) {
    const at = argv.indexOf(`--${k}`)
    if (at === -1) continue
    const v = argv[at + 1]
    if (v === undefined || (v.startsWith('--') && v !== '')) return refuse(`--${k} needs a value ("" clears it)`)
    changes[k] = v.trim()
  }

  if (!fs.existsSync(file)) {
    if (Object.keys(changes).length) {
      return refuse(
        `no specs/.core/env.config.json here — it is what turns isolation on, so it is not created just to hold a ` +
          `${Object.keys(changes).join(' and ')}. Adopt isolation first: skitterspec init --isolation`,
      )
    }
  } else if (Object.keys(changes).length) {
    let edited
    try {
      edited = setProjectKeys(fs.readFileSync(file, 'utf8'), changes)
    } catch (e) {
      return refuse(`${path.relative(cwd, file) || file}: ${e.message}`)
    }
    fs.writeFileSync(file, edited)
  }

  let config = {}
  try {
    config = loadEnvConfig(dir).config
  } catch (e) {
    return refuse(e.message)
  }
  attachProject(config, anchor)
  const d = describeProject(config)
  const wrote = Object.keys(changes)
  if (json) {
    process.stdout.write(JSON.stringify({ dir, file: fs.existsSync(file) ? file : null, ...d, wrote }, null, 2) + '\n')
    return
  }
  const line = (label, x) => `  ${label.padEnd(9)} ${x.value === null ? '—' : x.value}  (${x.source})`
  const out = [`project: ${dir}`, line('name:', d.name), line('category:', d.category)]
  if (wrote.length) out.push('', `set ${wrote.join(' and ')} in specs/.core/env.config.json — commit it to keep it`)
  else if (!fs.existsSync(file)) out.push('', 'no specs/.core/env.config.json — these are the defaults')
  process.stdout.write(out.join('\n') + '\n')
}

// The categories the projects you work in already carry — so a new one picks
// `work` rather than inventing `Work stuff` and splitting a report in two.
// Projects are the repos your Claude Code sessions ran in; each is asked for
// its own config.
function projectCategories(json) {
  const repos = new Set()
  for (const d of knownDirs(defaultRoot())) {
    const r = gitRepoOf(d)
    if (r.repo) repos.add(r.repo)
  }
  const byCategory = new Map()
  const none = []
  for (const repo of [...repos].sort()) {
    let category = null
    let name = path.basename(repo)
    try {
      const { config } = loadEnvConfig(repo)
      category = projectCategory(config)
      name = (config.project && config.project.name && config.project.name.trim()) || name
    } catch {
      // An unreadable config is that repo's to fix; it simply has no answer.
    }
    if (!category) {
      none.push(name)
      continue
    }
    const key = category.toLowerCase()
    if (!byCategory.has(key)) byCategory.set(key, { spellings: new Map(), projects: [] })
    const row = byCategory.get(key)
    row.spellings.set(category, (row.spellings.get(category) || 0) + 1)
    row.projects.push(name)
  }
  // One category, however it was capitalised — shown as most projects spell
  // it, the tie broken alphabetically so the answer does not depend on which
  // repo happened to be read first.
  const rows = [...byCategory.values()]
    .map(({ spellings, projects }) => ({
      category: [...spellings].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0],
      projects,
    }))
    .sort((a, b) => b.projects.length - a.projects.length || a.category.localeCompare(b.category))
  if (json) {
    process.stdout.write(JSON.stringify({ categories: rows, uncategorised: none }, null, 2) + '\n')
    return
  }
  const width = Math.max(8, ...rows.map((r) => r.category.length))
  const out = rows.length ? ['categories in use:', ...rows.map((r) => `  ${r.category.padEnd(width)}  ${r.projects.length}  ${r.projects.join(', ')}`)] : ['no project has a category yet']
  if (none.length) out.push(`uncategorised: ${none.join(', ')}`)
  process.stdout.write(out.join('\n') + '\n')
}

/**
 * `skitterspec tada` — the ta-da list's digest: what was done in the window,
 * across every project, folded into repos and grouped by branch. Advisory and
 * read-only: always exits 0, a quiet day included — an empty answer is not a
 * finding. Only a `--since` it cannot read refuses, because a window guessed
 * from a typo would report the wrong day with total confidence.
 */
async function tadaCommand(argv) {
  const json = argv.includes('--json')
  let window
  try {
    window = windowFor({ since: tadaFlag(argv, '--since'), on: tadaFlag(argv, '--on') })
  } catch (e) {
    process.stderr.write(`skitterspec tada: ${e.message}\n`)
    process.exitCode = 1
    return
  }
  const flags = {
    on: tadaFlag(argv, '--on') ? localDay(window.since) : null,
    since: tadaFlag(argv, '--since') ? localDay(window.since) : null,
    all: argv.includes('--all-projects'),
    chat: argv.includes('--chat'),
    here: argv.includes('--here'),
  }
  let recap = null
  if (argv.includes('--page')) {
    // The recap is the model's, handed over as a file.
    const from = tadaFlag(argv, '--summary')
    if (from) {
      try {
        recap = fs.readFileSync(path.resolve(from), 'utf8')
      } catch (e) {
        process.stderr.write(`skitterspec tada: --summary ${from}: ${e.code || e.message}\n`)
        process.exitCode = 1
        return
      }
    }
    // Served where the review server can serve it: the page is drawn per
    // request there, so only the recap is kept. It prints the links and
    // nothing else, because the digest it carries was already read once.
    if (await serveTadaPage({ window, flags, recap })) return
  }
  const digest = await tadaDigest(window, flags)
  // The reader's own dates, for the text header and the page; the digest's
  // own `since`/`until` stay UTC instants for a script.
  digest.window.label = humanLabel(window)
  if (argv.includes('--page')) {
    // No server to serve it: the page is a file on this machine, as it was.
    const out = path.join(os.tmpdir(), `skitterspec-tada-${windowLabel(window).replace(' → ', '_')}.html`)
    fs.writeFileSync(out, renderTadaPage(digest, { recap, title: `Ta-da · ${digest.window.label}`, category: digest.category || null }))
    process.stdout.write(`page: ${pathToFileURL(out).href}\n`)
    return
  }
  if (json) {
    process.stdout.write(JSON.stringify(digest, null, 2) + '\n')
    return
  }
  process.stdout.write(formatTada(digest))
}

/**
 * One window's digest, scoped the way `tada` and `todo` both scope it: the
 * running project's category unless `--all-projects`, the repo alone under
 * `--here`, and the run's own cwd as home. `open: false` skips the in-flight
 * rows, for a scan that only asks when something happened.
 */
async function tadaDigest(window, flags, { chat = flags.chat, open = true, cwd = process.cwd(), light = false } = {}) {
  return buildDigest({
    root: defaultRoot(),
    window,
    here: flags.here ? cwd : null,
    home: cwd,
    category: flags.all ? null : runningCategory(cwd),
    chat,
    facts: (repo) => {
      let config = {}
      let configError = null
      try {
        config = loadEnvConfig(repo).config
      } catch (e) {
        // An unreadable config is the repo's to fix, not this report's — the
        // defaults still read its commits; only a custom branch.pattern is lost.
        // Its category is lost too, and that is said: the digest names the
        // project as cannot-tell under a category rather than dropping it.
        configError = String(e.message || e).split('\n')[0]
      }
      // `light`: who the project is and nothing else — no commits, no
      // lifecycle moves. Reading a fortnight of history to learn a name is
      // what made a board over the lookback take minutes.
      const facts = light ? lightRepoFacts(repo, config) : readRepoFacts({ repo, git: gitReader(repo), config, window })
      return configError ? { ...facts, configError } : facts
    },
    openFor: open ? openSpecsIn : null,
  })
}

function lightRepoFacts(repo, config) {
  return {
    name: projectName(config) || path.basename(repo),
    category: projectCategory(config),
    skitterspec: fs.existsSync(path.join(repo, 'specs', '.core')),
    toSpec: () => null,
    ticket: () => null,
    commits: [],
    events: [],
    notes: [],
  }
}

function openSpecsIn(repo) {
  try {
    return inFlightRows(repo)
      .rows.filter(isInFlight)
      .map((r) => ({ spec: r.spec, detail: detailOf(r), next: r.next ? actionText(r.next) : null }))
  } catch {
    return []
  }
}

/**
 * What stands in one repo's way, read off its review store: passes waiting
 * and gates armed, for the specs in flight there. Read-only, and every
 * cannot-tell — no config, no store, an unreadable sidecar — is nothing at all
 * rather than a blocker (`.claude/rules/negative-checks.md`).
 */
function repoBlockers(repo, specs) {
  let config
  try {
    config = loadEnvConfig(repo).config
  } catch {
    return []
  }
  // Each spec's own copy — its worktree where it has one, since base reads
  // `backlog` for the life of a spec and holds none of its Blocked on: edits.
  // A spec that cannot be resolved or read is not parked, it is unknown.
  const parked = {}
  for (const spec of specs) {
    try {
      const copy = readSpecCopy(resolveSpecWithWorktree(repo, config, spec).path)
      const b = copy && blockingNext(copy)
      if (b) parked[spec] = b
    } catch {
      // cannot tell — say nothing
    }
  }
  return readBlockers(reviewsDirFor(repo, config), specs, config.review && config.review.required, parked)
}

/**
 * The home project's waiting ideas, or null when that cannot be told. A
 * provider store asks the network, so the answer is bounded: a slow, failed or
 * refused count is null, and null prints nothing — an idea count is never a
 * reason for the morning report to fail or stall.
 */
async function ideaCount(repo) {
  let text = ''
  const sink = { write: (s) => (text += s) }
  try {
    const counted = require('./ideacmd.js').ideaCommand(['list', '--count', '--json'], { cwd: repo, out: sink })
    const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 5000).unref())
    if ((await Promise.race([counted, timeout])) !== 0) return null
    const n = JSON.parse(text).count
    return Number.isInteger(n) ? n : null
  } catch {
    return null
  }
}

/**
 * `skitterspec todo` — the morning half of the ta-da list: where each project
 * was left on the last day with any activity, what is ahead, and what is in
 * the way. Exits 0 whatever it finds, a fortnight of nothing included.
 */
async function todoCommand(argv) {
  const now = new Date()
  const flags = { on: null, since: null, all: argv.includes('--all-projects'), chat: false, here: argv.includes('--here') }
  const today = windowFor({}, now)
  // One scan of the lookback finds the day; only that day is read in full.
  const lookback = { since: new Date(today.since.getFullYear(), today.since.getMonth(), today.since.getDate() - LOOKBACK_DAYS), until: today.since }
  const scan = await tadaDigest(lookback, flags, { chat: true, open: false })
  const day = lastActiveDay(activityTimes(scan), today.since)
  const leftWindow = day ? windowFor({ on: localDay(day) }, now) : null
  const leftOff = leftWindow ? await tadaDigest(leftWindow, flags) : null
  const todaySoFar = await tadaDigest(today, flags)

  const homeRepo = gitRepoOf(process.cwd()).repo
  let home = null
  if (homeRepo && fs.existsSync(path.join(homeRepo, 'specs', '.core'))) {
    let name = path.basename(homeRepo)
    try {
      name = projectName(loadEnvConfig(homeRepo).config) || name
    } catch {
      // the folder name stands in, as it does everywhere else
    }
    home = { repo: homeRepo, name, groups: openSpecsIn(homeRepo).map((row) => ({ spec: row.spec, inFlight: row })), ideas: await ideaCount(homeRepo) }
  }

  const todo = buildTodo({ leftOff, leftOffDay: day, today: todaySoFar, home, blockersFor: repoBlockers })
  todo.todayLabel = humanLabel(today)
  if (todo.leftOff) todo.leftOff.label = humanLabel(leftWindow)

  if (argv.includes('--page')) {
    let recap = null
    const from = tadaFlag(argv, '--summary')
    if (from) {
      try {
        recap = fs.readFileSync(path.resolve(from), 'utf8')
      } catch (e) {
        process.stderr.write(`skitterspec todo: --summary ${from}: ${e.code || e.message}\n`)
        process.exitCode = 1
        return
      }
    }
    if (await serveTadaPage({ window: today, flags: { ...flags, todo: true }, recap })) return
    const out = path.join(os.tmpdir(), `skitterspec-todo-${localDay(today.since)}.html`)
    fs.writeFileSync(out, renderTadaPage(todo, { recap, title: `To-do · ${todo.todayLabel}`, category: todo.category || null }))
    process.stdout.write(`page: ${pathToFileURL(out).href}\n`)
    return
  }
  if (argv.includes('--json')) {
    process.stdout.write(JSON.stringify(todo, null, 2) + '\n')
    return
  }
  process.stdout.write(formatTodo(todo, now))
}

/**
 * `--page` through the review server: save the recap where the server reads
 * it, make sure the server is up, and print every tier for the window's
 * address — the stack a review render prints, for the `_tada` route.
 *
 * Returns false — fall back to the file — where there is nothing to serve
 * from: no isolation here, `review.serve: "never"`, or a server that could not
 * start. Each of those is the project's or the machine's state, not a failure
 * of the page, so the file is still written and nothing exits non-zero.
 */
async function serveTadaPage({ window, flags, recap }) {
  const cwd = process.cwd()
  const anchor = primaryAnchor(cwd, gitReader(cwd))
  let loaded
  try {
    loaded = loadEnvConfig(anchor.dir)
  } catch {
    return false
  }
  const { config, present } = loaded
  if (!present || config.review.serve === 'never') return false
  attachProject(config, anchor)
  const dir = anchor.dir
  const ask = { on: flags.on, since: flags.since, window, all: flags.all, chat: flags.chat, todo: Boolean(flags.todo) }
  if (recap !== null) {
    const file = tadaRecapPath(path.join(dir, stateDirLabel(config)), tadaRecapKey(ask))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, recap)
  }
  const up = await ensureReviewServer(dir, config, { host: config.review.allowNetwork ? '0.0.0.0' : '127.0.0.1' })
  if (up.error) return false
  const served = reviewServedUrls(up, offerableLanAddresses(), TADA_ROUTE)
  // The window rides in the query, as absolute days, so the link means the
  // same page tomorrow as it does now.
  const q = tadaQuery({ ...flags, on: flags.on || (flags.since ? null : localDay(window.since)) })
  const withQ = (u) => (u ? `${u}${q}` : u)
  const page = { ...served, loopbackUrl: withQ(served.loopbackUrl), url: withQ(served.url), alternates: (served.alternates || []).map(withQ) }
  const reader = resolveReader(config, process.env, process.platform)
  const direct = reviewTierStack({ served: page, fileUrl: null, config, reader })
  const viaHub = await hubStackFor(dir, config, TADA_ROUTE, { served: page, directTiers: direct, reader, path: `${TADA_ROUTE}${q}` })
  process.stdout.write(`page: ${humanLabel(window)}\n${reviewStackText(viaHub.tiers || direct)}${viaHub.why ? `  hub:     ${viaHub.why}\n` : ''}`)
  return true
}

// The category of the project a report is run from — its scope. Null (report
// everything) outside a repo, in a repo with no category, or with a config that
// cannot be read: an unreadable config narrowing the report to nothing would
// be the confident wrong answer.
function runningCategory(cwd) {
  const r = gitRepoOf(cwd)
  if (!r.repo) return null
  try {
    return projectCategory(loadEnvConfig(r.repo).config)
  } catch {
    return null
  }
}

// A flag's value, which may be several words — `--since last friday`,
// `--on 6 Nov` — running to the next flag. Quoting it works too.
function tadaFlag(argv, name) {
  const at = argv.indexOf(name)
  if (at === -1) return undefined
  const words = []
  for (let i = at + 1; i < argv.length && !argv[i].startsWith('--'); i++) words.push(argv[i])
  return words.length ? words.join(' ') : undefined
}


/**
 * `skitterspec epic status <epic>` — the members' own headers turned into an
 * order. Waits are read off the BASE BRANCH by git, never off whatever the
 * primary checkout has checked out, because that is the one place every
 * session agrees on (`env/epic.js`). Advisory: always exits 0.
 */
async function epicStatusCommand(argv) {
  const json = argv.includes('--json')
  const named = epicPositional(argv)
  const based = epicInputs(argv, json, named || null)
  if (!based) return
  const here = argv.includes('--here') ? hereTree(based) : null
  if (argv.includes('--here') && !here) {
    process.stdout.write(json ? JSON.stringify({ epic: named || null, cannotTell: 'not in a git checkout' }, null, 2) + '\n' : 'epic: cannot tell — --here needs a git checkout to read\n')
    return
  }
  // --here: members and headers from this tree, uncommitted edits included;
  // a wait is still met only on the base branch.
  const inputs = here
    ? { ...based, ...here.tree, waitIndex: based.index, waitRead: based.readFile }
    : based
  // The record is the last rung: a named epic and the tree you stand in both
  // outrank it, and it is offered only while that epic still has work open.
  let epic = named || epicFromHere(inputs)
  let via = null
  if (!epic && !here && inputs.config) {
    const record = readLastCompletedMember(inputs.dir, inputs.config)
    if (record && epicStillOpen(record.epic, inputs)) {
      epic = record.epic
      via = 'last-completed-member'
    }
  }
  if (!epic) {
    const flying = epicsInFlight(inputs.worktrees)
    const line = flying.length
      ? `name an epic — in flight here: ${flying.join(', ')}`
      : 'name an epic — none has a member in flight here'
    process.stdout.write(
      json ? JSON.stringify({ epic: null, inFlight: flying }, null, 2) + '\n' : `Usage: skitterspec epic status [<epic>] [--here] [--json] [--dir <path>]\n${line}\n`,
    )
    return
  }
  const up = inputs.config ? readRunningReviewServer(inputs.dir, inputs.config) : null
  // THE HUB'S ADDRESSES, read once and never started (feat-hub-is-the-door):
  // a status starts nothing, so a stopped hub leaves the review server's links.
  const hubRaw = up && inputs.config ? await hubTiersIfRunning(inputs.config) : null
  const hubKey = hubRaw ? require('./hub/link.js').hubProjectKey({ config: inputs.config, dir: inputs.dir }) : null
  const readers = memberReaders({
    ...inputs,
    git: gitReader,
    // A link only where a server is already serving: this reads the server and
    // never starts one, so a status asked from a phone never restarts the
    // server whose link that phone has open.
    //
    // The NETWORK address where the server is bound wide, so a row read on a
    // phone opens there too; loopback where it is not, or where this machine
    // has no address to offer. A tailnet reader has the epic page, whose member
    // links are relative.
    linkFor: (spec) => (hubRaw ? hubMemberLink(hubRaw, hubKey, spec) : null) || memberPageLink(up, offerableLanAddresses(), spec),
  })
  const answer = { ...epicAnswer(epic, inputs, readers), ...(here ? { here: here.label } : {}), ...(via ? { via } : {}) }
  const page = await epicPageTiers(inputs, up, epic)
  if (json) {
    process.stdout.write(JSON.stringify({ base: inputs.base, ...answer, page }, null, 2) + '\n')
    return
  }
  // No such epic is a plain answer; a page link for it would be a link to nothing.
  const found = answer.found || answer.members.length
  const whence = via ? `(${epic}: the epic of the last completed member on this checkout)\n` : ''
  process.stdout.write(formatEpicStatus(answer) + whence + (found ? '\n' + epicPageLines(page) : ''))
}

// A member's review page as `epic status` prints it: the network URL where the
// server is bound wide, else loopback; null with nothing serving.
function memberPageLink(up, addrs, spec) {
  if (!up) return null
  const served = reviewServedUrls(up, addrs, spec)
  return served.url || served.loopbackUrl
}

/**
 * Where the epic page can be read: the same tiers a review render prints, for
 * the epic's own route — or, with no server running, the one command that
 * starts it. Never null where isolation is configured, because the page is the
 * thing a phone reader comes back to (Decision 8).
 */
async function epicPageTiers(inputs, up, epic) {
  if (!inputs.config) return null
  if (!up) return { off: true, start: 'skitterspec spec-env review serve --host 0.0.0.0' }
  const served = reviewServedUrls(up, offerableLanAddresses(), epic)
  const reader = resolveReader(inputs.config, process.env, process.platform)
  const direct = reviewTierStack({ served, fileUrl: null, config: inputs.config, reader })
  // Through the hub's proxy: an epic is not a row, so it has no `?row=`.
  const viaHub = await hubStackFor(inputs.dir, inputs.config, epic, { served, directTiers: direct, reader, path: epic, start: false })
  return { tiers: viaHub.tiers || direct, ...(viaHub.tiers ? { direct } : {}), ...(viaHub.why ? { hub: viaHub.why } : {}) }
}

function epicPageLines(page) {
  if (!page) return ''
  if (page.off) return `epic page: no review server running — start it with: ${page.start}\n`
  return `epic page:\n${reviewStackText(page.tiers)}`
}

// The working tree `--here` reads: the project folder of the checkout this
// command runs in. null when there is no checkout to read.
function hereTree(inputs) {
  const top = gitReader(process.cwd())(['rev-parse', '--show-toplevel'])
  if (!top) return null
  const root = path.join(path.resolve(top), (inputs.config && prefixOf(inputs.config)) || '')
  return { tree: workingTree(root), label: path.relative(path.dirname(inputs.dir), root) || root }
}

/**
 * The epic a bare `epic status` means: the one whose worktree this command runs
 * in, or the epic named by the member whose worktree it runs in. A positive
 * signal or nothing — standing anywhere else names no epic, and the caller says
 * so rather than picking one.
 */
function epicFromHere(inputs) {
  const top = gitReader(process.cwd())(['rev-parse', '--show-toplevel'])
  if (!top) return null
  const here = path.resolve(top)
  const own = inputs.worktrees.find((w) => here === path.resolve(w.root) || here.startsWith(path.resolve(w.root) + path.sep))
  if (!own) return null
  if (isEpic(own.folder)) return own.folder
  return epicHeaders(own.overview).epic
}

/**
 * `skitterspec epic check <spec> [--phase N]` — what starting or building one
 * member should hear about its epic, asked by `/spec-start` (the start) and
 * `/spec-next` (`--phase N`). Prints nothing when there is nothing to say: a
 * spec in no epic, or one with nothing in its way.
 *
 * An unmet wait is `blocked`, with a `bypass` offer the first time it is asked
 * (`.claude/rules/offered-unblocks.md`); `--offered` spends that offer. It
 * never refuses anything itself and always exits 0 — the skill relays it and
 * the operator answers (spec feat-epics, Decision 8).
 */
function epicCheckCommand(argv) {
  const json = argv.includes('--json')
  const spec = epicPositional(argv)
  const phase = phaseFlag(argv)
  if (!spec || phase === undefined) {
    process.stdout.write('Usage: skitterspec epic check <spec> [--phase N] [--offered] [--json] [--dir <path>]\n')
    return
  }
  const ctx = memberContext(argv, json, spec)
  if (!ctx) return
  const { result, recordFile, record } = ctx.check(phase)
  if (argv.includes('--offered')) {
    const key = phase === null ? 'start' : `phase ${phase}`
    if (result.offer) writeEpicRecord(recordFile, { ...record, offered: [...new Set([...(record.offered || []), key])] })
    process.stdout.write(json ? JSON.stringify({ spec, offered: key }, null, 2) + '\n' : '')
    return
  }
  if (json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    return
  }
  for (const w of result.warnings) process.stdout.write(`epic check: ${spec} (${result.epic}) — ${w.message}\n`)
  if (result.blocked) process.stdout.write(`epic check: ${result.reason}\n`)
}

/**
 * `skitterspec epic bypass <spec> [--phase N]` — build past an unmet wait, on
 * the record. Writes a dated line into the member's own Changelog, in its
 * worktree, and remembers the scope so the same wait is not asked again. A
 * wait already met has nothing to bypass and writes nothing.
 */
function epicBypassCommand(argv) {
  const spec = epicPositional(argv)
  const phase = phaseFlag(argv)
  if (!spec || phase === undefined) {
    process.stdout.write('Usage: skitterspec epic bypass <spec> [--phase N] [--dir <path>]\n')
    return
  }
  const ctx = memberContext(argv, false, spec)
  if (!ctx) return
  const { result, recordFile, record } = ctx.check(phase)
  if (!result.blocked) {
    process.stdout.write(`epic bypass: ${spec} has no unmet wait${phase === null ? '' : ` for phase ${phase}`} — nothing recorded.\n`)
    return
  }
  // Written where the spec is being built — its own worktree — and nowhere
  // else: on the base branch the line would be a change nobody reviews.
  const file = ctx.worktreeFile
  if (!file) {
    process.stdout.write(`epic bypass: ${spec} has no worktree to record it in — /spec-start it first. Nothing recorded.\n`)
    process.exitCode = 1
    return
  }
  const line = bypassLine(result, new Date().toISOString().slice(0, 10))
  fs.writeFileSync(file, appendChangelog(fs.readFileSync(file, 'utf8'), line))
  writeEpicRecord(recordFile, { ...record, bypassed: [...new Set([...(record.bypassed || []), ...result.scopes])] })
  process.stdout.write(`epic bypass: recorded in ${path.relative(process.cwd(), file) || file}\n  ${line}\n`)
}

// `--phase N` → N; absent → null (the start); present but not a number →
// undefined, which the callers refuse as usage.
function phaseFlag(argv) {
  const at = argv.indexOf('--phase')
  if (at === -1) return null
  const n = Number(argv[at + 1])
  return Number.isInteger(n) && n > 0 ? n : undefined
}

// One member, read for `check` and `bypass`: its epic (off its own copy — the
// worktree's where it has one, else the base branch's), the record of offers
// and bypasses, and where its worktree overview lives. null, having said why,
// when the base branch cannot be read.
function memberContext(argv, json, spec) {
  const inputs = epicInputs(argv, json, spec)
  if (!inputs) return null
  const own = inputs.worktrees.find((w) => w.folder === spec)
  const entry = inputs.index.get(spec)
  const text = own ? own.overview : entry ? inputs.readFile(`${entry.dir || 'specs'}/${entry.bucket}/${spec}/00-overview.md`) : null
  const epic = text ? epicHeaders(text).epic : null
  const recordFile = path.join(inputs.dir, '.spec-env', 'epics', `${spec}.json`)
  const record = readEpicRecord(recordFile)
  return {
    worktreeFile: own ? path.join(own.root, ...(own.specsDir || 'specs').split('/'), own.bucket, spec, '00-overview.md') : null,
    check: (phase) => ({
      recordFile,
      record,
      result: epic
        ? memberCheck(epicStatus({ epic, ...inputs }), spec, { phase, record })
        : { spec, epic: null, phase, warnings: [], blocked: false },
    }),
  }
}

// The per-spec record of offers raised and waits bypassed. Machine-local and
// gitignored, like the review sidecars; the Changelog line is the durable half.
// An unreadable record is an empty one: the cost is an offer asked again.
function readEpicRecord(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

function writeEpicRecord(file, record) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n')
}

function epicPositional(argv) {
  return argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--dir')
}

// The base branch's spec tree and the provisioned worktrees' own copies — what
// both `epic` verbs read. Waits are read off the BASE BRANCH by git, never off
// whatever the primary checkout has checked out (`env/epic.js`). null, having
// said why, when the base branch cannot be read.
function epicInputs(argv, json, subject) {
  const at = argv.indexOf('--dir')
  const from = path.resolve(at !== -1 && argv[at + 1] ? argv[at + 1] : process.cwd())
  const anchor = primaryAnchor(from, gitReader(from))
  const dir = anchor.dir
  const { config, present } = loadEnvConfig(dir)
  attachProject(config, anchor)
  const git = gitReader(dir)
  const say = (line) => {
    process.stdout.write(json ? JSON.stringify({ subject, cannotTell: line }, null, 2) + '\n' : `epic: cannot tell — ${line}\n`)
    return null
  }

  let base
  try {
    base = resolveBaseBranch(config, git)
  } catch (err) {
    return say(err.message)
  }
  const tree = epicTree(git, base)
  if (!tree) return say(`the base branch ${base} could not be read`)
  const worktrees = present
    ? provisionedSpecs(dir, config)
        .filter((p) => !p.specless)
        .map((p) => worktreeOverview(p.project, p.folder))
        .filter(Boolean)
    : []
  return { dir, config: present ? config : null, base, ...tree, worktrees, branches: specBranchDocs(git, config, base) }
}

// Plan a provision: print the plan the skill executes (the spec commit, git
// worktree add, then `spec-env bootstrap`). This creates no worktree — the
// caller runs the printed commands. Keep the output's verb honest about that.


// Is this spec new to git? Asked directly, so the commit subject does not depend
// on the shape of `git status` output.
function specIsUntracked(dir, git, spec) {
  const rel = path.relative(dir, spec.path).split(path.sep).join('/')
  const tracked = git(['ls-files', '--', rel])
  return tracked === null ? null : tracked.length === 0
}

/**
 * The ref a new branch forks from: the resolved base as a local branch when
 * this clone has one, else its remote-tracking image.
 *
 * Null when git can see neither — no repo, an unborn base, a clone that never
 * fetched it. WHAT WOULD FOOL THIS: nothing accusing rides on it; null leaves
 * the fork to HEAD, today's behaviour, rather than printing a start point git
 * would refuse (negative-checks rule 4).
 */
function baseForkRef(config, git, base) {
  if (!base) return null
  if (git(['show-ref', '--verify', '--quiet', `refs/heads/${base}`]) !== null) return base
  const remote = baseRemote(config)
  if (git(['show-ref', '--verify', '--quiet', `refs/remotes/${remote}/${base}`]) !== null) {
    return `${remote}/${base}`
  }
  return null
}

/**
 * Is this spec present in the commit the worktree will fork from?
 *
 * A worktree forks from the base (`baseForkRef`), so a spec absent there
 * yields a branch missing the very spec it is for — and a clean working tree
 * cannot detect that, because the spec may be perfectly well committed elsewhere.
 * This asks the positive question rather than inferring it from cleanliness.
 *
 * A HOTFIX IS EXEMPT, and not as an edge case: it forks from a released tag
 * (`spec.baseRef`) that by definition predates the spec describing the fix, so
 * the spec is *supposed* to be absent there. Checking it would refuse every
 * hotfix — an accusation aimed squarely at correct behaviour.
 *
 * Returns `{ onFork, foundOn }`; `onFork: null` means "cannot tell" (a hotfix, or
 * a git that would not answer), which the planner routes to carrying on.
 */
function specOnForkPoint(dir, git, spec, config) {
  if (spec.baseRef) return { onFork: null, foundOn: null }
  // BRANCH-MODE SPEC DOCUMENTS ARE EXEMPT the same way a hotfix is: under
  // `land.specDocs: "branch"` the spec rides its feature branch and lands with
  // the work's PR, so it is *supposed* to be absent from the fork point —
  // checking would refuse every spec the mode produces. Cannot-tell, so the
  // planner carries on.
  if (config && config.land && config.land.specDocs === 'branch') {
    return { onFork: null, foundOn: null }
  }
  // Ask about EVERY bucket, by folder name — never about `spec.path`.
  //
  // A spec's folder is its identity; which bucket holds it is a property of the
  // ref you are asking about, and the two legitimately disagree: `/spec-start`
  // moves a spec to `in-progress` on its own branch while the base still shows
  // `backlog`. Worse, resolution PREFERS the worktree, so `spec.path` routinely
  // points outside this repo entirely (`../<repo>-wt/<slug>/specs/...`) — a path
  // no `cat-file` or `log` can ever match, which turned every in-flight spec
  // into "not committed" and silently emptied the `it is on <branch>` hint too.
  //
  // `<ref>:<path>` names a path from the REPO ROOT, while the `log` pathspec
  // below is relative to `dir`, the project folder — so the first needs the
  // project's prefix and the second must not have it (feat-subfolder-project).
  const rels = folderRels(rootsOf(config), spec.folder)
  const prefix = prefixOf(config)
  for (const rel of rels) {
    if (git(['cat-file', '-e', `${spec.forkFrom || 'HEAD'}:${toRepoPath(rel, prefix)}/00-overview.md`]) !== null) {
      return { onFork: true, foundOn: null }
    }
  }
  // Best-effort: name the branch that does have it, so the refusal is actionable.
  let foundOn = null
  const sha = git(['log', '--all', '--format=%H', '-1', '--', ...rels])
  if (sha) {
    const branches = git(['branch', '--contains', sha, '--format=%(refname:short)'])
    if (branches) foundOn = branches.split('\n').map((b) => b.trim()).filter(Boolean)[0] || null
  }
  return { onFork: false, foundOn }
}


// Say what is about to be committed, and why it qualified. The commit is planned
// on the operator's behalf, so it is never allowed to be a surprise: the paths are
// listed before the commands that stage them.
function specCommitLines(plan, folder) {
  if (!plan.specCommit) return []
  // "all of it" is a claim about the whole tree, and it stops being true the
  // moment somebody else's work is sitting there too.
  const head = (plan.untouched || []).length
    ? `uncommitted, and this much of it is ${folder}'s — it will be committed first:`
    : `uncommitted, and all of it is ${folder}'s — it will be committed first:`
  const out = ['', `  ${head}`]
  for (const p of plan.specCommit.paths) out.push(`    ${p}`)
  return out
}

// What the run is deliberately leaving alone. Printed rather than swallowed,
// because provisioning beside somebody else's uncommitted work is a fact the
// operator should be told — and never printed as a warning, because it is not
// one: a worktree carries nothing, and the spec commit above names its own paths.
function untouchedLines(plan) {
  const untouched = plan.untouched || []
  if (!untouched.length) return []
  const out = ['', `  not this spec's — left untouched (${untouched.length}):`]
  for (const p of untouched) out.push(`    ${p}`)
  return out
}

// `spec-env up` in checkout mode. Gathers the git facts, hands them to the pure
// planner, and prints the plan or the refusal.

/**
 * `skitterspec gating check [spec] [--all] [--json]`
 *
 * ADVISORY BY CONSTRUCTION. It reports and exits 0 — always, including when it
 * finds something. The point of release gating is that the decision is recorded
 * and reviewable, not that a machine enforces it: a project that has not decided
 * yet is not broken, and a check that stopped someone's work over a missing
 * header would be a worse failure than the omission it names.
 */
// Specs that live only on their own branch, for the checks that read the
// backlog. Every cannot-tell — no git, an unresolvable base — is an empty list,
// which leaves the disk scan exactly as it was.
function branchSpecDocs(dir) {
  try {
    const { config } = loadEnvConfig(dir)
    const git = gitReader(dir)
    return specBranchDocs(git, config, resolveBaseBranch(config, git))
  } catch {
    return []
  }
}

function gatingCheck(dir, argv) {
  const { opts, positional } = parse(argv)
  const { checkGating, activeSpecs, ACTIVE_BUCKETS } = require('./gating.js')
  const branches = branchSpecDocs(dir).filter((b) => ACTIVE_BUCKETS.includes(b.bucket))

  let specs = null
  if (positional.length && !opts.all) {
    const name = path.basename(positional[0])
    const found = preferBranches(activeSpecs(dir), branches).filter((s) => s.folder === name)
    if (!found.length) {
      // Not an accusation: a name that matches no ACTIVE spec is usually a
      // finished one, which gating never covers anyway.
      process.stdout.write(`gating: no active spec named ${name} — nothing to check.\n`)
      return
    }
    specs = found
  }

  const result = checkGating(dir, specs, { branches })

  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    return
  }
  if (!result.configured) {
    process.stdout.write('gating: not configured — nothing to check.\n')
    return
  }
  if (!result.findings.length) {
    process.stdout.write(
      `gating: ${result.checked} spec(s) checked — every one records a decision.\n`,
    )
    return
  }
  const lines = []
  for (const f of result.findings) {
    lines.push(
      f.kind === 'missing'
        ? `  ${f.folder} (${f.bucket}${f.from ? `, ${f.from}` : ''}): no Gating: header`
        : `  ${f.folder} (${f.bucket}${f.from ? `, ${f.from}` : ''}): Gating: "${f.raw}" says nothing — a bare "none" is not a reason`,
    )
  }
  lines.push('')
  lines.push('  decide, then record it on 00-overview.md beside Stack:')
  lines.push('    > **Gating:** <flag name — or "none: <one-line reason>">')
  if (result.guidance) lines.push(`  see ${result.guidance}`)
  process.stdout.write(
    `gating: ${result.findings.length} of ${result.checked} spec(s) record no decision\n` +
      lines.join('\n') +
      '\n',
  )
}

function specEnvUpCheckout(dir, config, spec) {
  const git = gitReader(dir)
  const primary = assertPrimaryOnMain(config, git)
  const base = resolveBaseBranch(config, git)
  const status = git(['status', '--porcelain', '-uall'])
  const onFork = specOnForkPoint(dir, git, spec, config)

  const plan = planCheckoutUp(
    spec,
    {
      current: primary.branch,
      base,
      onBase: primary.onBase,
      // A null status means git could not be read at all. Treated as NOT clean:
      // the harmless outcome of being wrong is a refusal the operator can act
      // on, and the harmful one is carrying their work onto a new branch.
      clean: status !== null && status.length === 0,
      dirtyPaths: dirtyPaths(git),
      specOnFork: onFork.onFork,
      specFoundOn: onFork.foundOn,
      forkRef: primary.branch || 'HEAD',
      specUntracked: specIsUntracked(dir, git, spec),
      branchExists: git(['rev-parse', '--verify', `refs/heads/${spec.branch}`]) !== null,
      checkoutPath: dir,
    },
    config,
  )

  if (plan.blocked) {
    process.stdout.write(`spec-env up: blocked — ${plan.reason}.\n`)
    return
  }

  const out = [
    `spec-env up: ${spec.folder} ` +
      (plan.attached ? '(already on this branch — nothing to do)' : '(plan — nothing created yet)'),
    '',
    `  mode:      checkout (branch built in the primary checkout)`,
    `  checkout:  ${plan.checkoutPath}`,
    `  branch:    ${plan.branch}`,
    '  stack:     checkout-only (no worktree)',
  ]
  out.push(...specCommitLines(plan, spec.folder))
  if (plan.commands.length) {
    out.push('')
    out.push('  to provision, run:')
    for (const cmd of plan.commands) out.push(`    ${cmd}`)
  }
  process.stdout.write(out.join('\n') + '\n')
}

/**
 * `spec-env main <check|allow|status>` — the main guard.
 *
 * `check` is what the hook calls, so it follows `review gate --check`'s
 * contract exactly: **exit 1 and print the reason** when the write should be
 * refused, exit 0 and say nothing otherwise. Every cannot-tell is an exit 0.
 *
 * `allow` and `status` are for a person. `allow` is reached only through
 * `/allow-base`, which is user-only — a guard the model can lift is decoration.
 */
/**
 * `spec-env project <check|allow|status>` — the project guard's engine
 * (`env/projectguard.js`). `dir` is home: the project the session belongs to,
 * anchored on its primary checkout like every subcommand.
 *
 * `check` is the hook's question — `--path <file>` for a write, `--command
 * <line> --cwd <dir>` for a shell command — and prints a refusal on stdout with
 * exit 1, or nothing with exit 0. `allow <name|path> [off]` is `/allow-project`.
 */
function specEnvProject(dir, config, positional, flags = {}) {
  const action = positional[0] || 'status'
  const sessionId = flags.session || process.env.CLAUDE_CODE_SESSION_ID || null
  const enabled = !(config.guards && config.guards.projectBoundary === false)

  if (action === 'check') {
    if (!enabled) return
    const allows = readProjectAllows(dir, config)
    const cwd = flags.cwd ? path.resolve(flags.cwd) : dir
    let verdict = { refuse: false }
    if (typeof flags.command === 'string') {
      verdict = checkProjectCommand({ home: dir, cwd, command: flags.command, gitAt: gitReader, allows, sessionId })
    } else if (flags.path) {
      verdict = checkProjectPath({ home: dir, target: path.resolve(cwd, flags.path), gitAt: gitReader, allows, sessionId })
    }
    if (!verdict.refuse) return
    process.stdout.write(`spec-env project: ${verdict.reason}\n`)
    process.exitCode = 1
    return
  }

  if (action === 'allow') {
    const what = positional[1]
    if (!what) {
      process.stdout.write('Usage: skitterspec spec-env project allow <name|path> [off]\n')
      process.exitCode = 1
      return
    }
    if (flags.off || positional[2] === 'off') {
      const n = clearProjectLift(dir, config, what)
      process.stdout.write(
        n ? `spec-env project: ${what} is guarded again.\n` : `spec-env project: nothing to clear — ${what} was already guarded.\n`,
      )
      return
    }
    const lift = recordProjectLift(dir, config, { what, sessionId, gitAt: gitReader, at: new Date().toISOString() })
    if (lift.error) {
      process.stdout.write(`spec-env project: ${lift.error}\n`)
      process.exitCode = 1
      return
    }
    const scope =
      lift.scope === 'session'
        ? 'this session only — it lapses when the session ends'
        : `this repo until cleared — no session id available, so \`/allow-project ${lift.name} off\` is what ends it`
    process.stdout.write(`spec-env project: this session may work on ${lift.name} (${scope}).\n`)
    return
  }

  if (action === 'status') {
    const lifts = readProjectAllows(dir, config)
    const st = { state: enabled ? 'guarded' : 'off', lifts }
    if (flags.json) {
      process.stdout.write(JSON.stringify(st, null, 2) + '\n')
      return
    }
    if (!enabled) {
      process.stdout.write('spec-env project: off for this project (guards.projectBoundary is false).\n')
      return
    }
    const mine = lifts.filter((l) => l.scope === 'repo' || (sessionId && l.session === sessionId))
    process.stdout.write(
      mine.length
        ? `spec-env project: guarded, with ${mine.map((l) => l.name).join(', ')} lifted for ${mine.some((l) => l.scope === 'repo') ? 'this repo' : 'this session'}.\n`
        : 'spec-env project: guarded — this session works on this project only.\n',
    )
    return
  }

  process.stdout.write('Usage: skitterspec spec-env project <check|allow|status>\n')
  process.exitCode = 1
}

function specEnvMain(dir, config, positional, flags = {}, present = true, invokedFrom = dir) {
  const action = positional[0] || 'status'
  const sessionId = flags.session || process.env.CLAUDE_CODE_SESSION_ID || null
  const git = gitReader(dir)

  if (action === 'check') {
    // `invokedFrom`, NOT `dir`. Every subcommand is re-anchored on the primary
    // checkout before it runs, so asking `dir` whether it is the primary
    // checkout always answers yes — and the guard would fire on a write inside
    // somebody's worktree, which is the one place it must never fire.
    //
    // `--path` is the file being written, and where it is given it decides: a
    // write outside the primary checkout is none of this guard's business,
    // whichever directory the session happens to be standing in.
    const from = invokedFrom || dir
    const verdict = checkMainWrite(from, config, gitReader(from), {
      sessionId,
      present,
      target: flags.path ? path.resolve(from, flags.path) : null,
      gitAt: gitReader,
    })
    if (!verdict.refuse) return
    process.stdout.write(`spec-env main: ${verdict.reason}\n`)
    process.exitCode = 1
    return
  }

  if (action === 'allow') {
    // The primary checkout owns the allow file, so an `/allow-base` typed from a
    // worktree still lands where the guard reads it.
    const root = dir

    if (flags.off || positional[1] === 'off') {
      const had = clearAllow(root, config)
      process.stdout.write(
        had
          ? 'spec-env main: allow cleared — the base branch is guarded again.\n'
          : 'spec-env main: nothing to clear — the base branch was already guarded.\n',
      )
      return
    }

    const reason = positional.slice(1).join(' ').trim() || null
    const value = recordAllow(root, config, {
      sessionId,
      reason,
      at: new Date().toISOString(),
    })
    const scope =
      value.scope === 'session'
        ? 'this session only — it lapses when the session ends'
        : 'this repo until cleared — no session id available, so `/allow-base off` is what ends it'
    process.stdout.write(
      `spec-env main: writes to the base branch are allowed (${scope}).\n` +
        (reason ? `  reason: ${reason}\n` : '  reason: none given\n'),
    )
    return
  }

  if (action === 'status') {
    const st = mainGuardStatus(dir, config, { sessionId, present })
    if (flags.json) {
      process.stdout.write(JSON.stringify(st, null, 2) + '\n')
      return
    }
    if (st.state === 'unconfigured') {
      process.stdout.write('spec-env main: isolation is not configured — the guard is inactive.\n')
      return
    }
    if (st.state === 'off') {
      process.stdout.write(
        'spec-env main: off for this project (guards.baseIsLandingZone is false).\n',
      )
      return
    }
    if (st.state === 'allowed') {
      process.stdout.write(
        `spec-env main: allowed (${st.scope})\n  reason: ${st.reason || 'none given'}\n` +
          '  /allow-base off ends it\n',
      )
      return
    }
    process.stdout.write(
      'spec-env main: guarded — the base branch is a landing zone.\n' +
        (st.otherSession
          ? '  an allow exists for a different session, so it does not apply here\n'
          : ''),
    )
    return
  }

  // An action this verb does not have is a failure, not a report: a script
  // that mistyped one must not read exit 0 (bug-sub-action-exit-codes).
  process.stderr.write(
    `spec-env main: unknown action "${action}" — one of check, allow, status.\n`,
  )
  process.exitCode = 1
}

/**
 * `spec-env nospec <name>` — record a SPECLESS branch and print its plan.
 *
 * `/no-spec` is the lane for work that genuinely has no spec: bumping four
 * projects to a new version, a lockfile refresh, a rename. It exists because a
 * guard that refuses writes on the base branch is a wall unless there is
 * somewhere cheap to go, and because work done on the base branch renders no
 * page and therefore gets no review at all.
 *
 * IT RECORDS FIRST, THEN PLANS, and the order is the correctness condition. The
 * record is what makes the name resolvable (`resolve.js`'s specless fallback),
 * so every later verb — `review`, `integrate`, `down`, `status`, a bare
 * `resolve` — can find a branch with no document behind it. Plan first and a
 * caller that runs the printed commands owns a worktree the engine cannot name.
 *
 * NO `--docs` HERE, deliberately, and it is the opposite call from `/spec`.
 * Documents mode skips the `setup` commands because writing markdown needs no
 * dependencies; `/no-spec` work is *code*, so it needs them. The two lanes want
 * opposite halves of the same provision.
 *
 * It is a planner like `up`: it creates no worktree. The registry write is its
 * only side effect, which is why it is safe to re-run.
 */
function specEnvNospec(dir, config, name, flags = {}) {
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    process.stdout.write(
      'spec-env nospec: needs a kebab-case name — it becomes the branch and the ' +
        'worktree folder.\n  e.g. skitterspec spec-env nospec bump-deps\n',
    )
    return
  }

  // A name that is already a spec is refused rather than shadowed. Two things
  // answering to one name is how `down` comes to tear the wrong tree down.
  let clash = null
  try {
    clash = resolveSpec(name, dir, config, {
      searchDirs: [...liveWorktreePaths(gitReader(dir))],
    })
  } catch {
    // Not found is the expected case, and the only one that proceeds.
  }
  if (clash && !clash.specless) {
    process.stdout.write(
      `spec-env nospec: ${name} is already a spec (${clash.bucket}) — ` +
        `use /spec-start ${name} instead.\n`,
    )
    return
  }

  const before = readRegistry(dir, config)
  const already = isSpecless(before, name)
  const spec = resolveSpecless(name, dir, config, before.specless[name])
  writeRegistry(dir, config, recordSpecless(before, name, { branch: spec.branch }))

  const worktreeRootAbs = path.dirname(spec.worktreePath)
  const trust = ensureWorktreeDirTrusted(dir, worktreeRootAbs)
  const attached = fs.existsSync(spec.worktreePath)

  const out = [
    `spec-env nospec: ${name} ` +
      (attached ? '(plan — worktree exists; will attach)' : '(plan — nothing created yet)'),
    '',
    `  worktree:  ${spec.projectPath}`,
    `  branch:    ${spec.branch}`,
    '  stack:     worktree',
    `  recorded:  ${already ? 'already in' : 'added to'} ${config.registry} as a specless branch`,
  ]
  if (trust.reason === 'malformed') {
    out.push(
      '  trusted:   ! .claude/settings.local.json is not valid JSON — left it;' +
        `\n             add ${worktreeRootAbs} to permissions.additionalDirectories yourself`,
    )
  } else {
    out.push(
      `  trusted:   ${worktreeRootAbs}  ` +
        `(${trust.changed ? 'added to' : 'already in'} .claude/settings.local.json)`,
    )
  }
  // Forked from the base, named, for the same reason `up` names it: HEAD may be
  // a live spec's branch (bug-up-forks-from-head).
  const nospecGit = gitReader(dir)
  const nospecFork = attached ? null : baseForkRef(config, nospecGit, resolveBaseBranch(config, nospecGit))
  out.push('')
  out.push('  to provision, run:')
  out.push(
    attached
      ? `    git worktree add ${shellPath(spec.worktreePath)} ${spec.branch}`
      : `    git worktree add ${shellPath(spec.worktreePath)} -b ${spec.branch}${nospecFork ? ` ${nospecFork}` : ''}`,
  )
  const seeds = (config.seedFiles && config.seedFiles.files) || []
  if (seeds.length || (config.setup || []).length) out.push(...bootstrapLines(name))
  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          name,
          branch: spec.branch,
          worktreePath: spec.worktreePath,
          specless: true,
          attached,
          recorded: !already,
        },
        null,
        2,
      ) + '\n',
    )
    return
  }
  process.stdout.write(out.join('\n') + '\n')
}

// Why `up --product <key>` cannot go ahead, or null. `spec` is the resolved
// spec when the name already exists, null in the authoring lane.
function productRefusal(dir, config, specArg, product, spec) {
  let roots
  try {
    roots = specRoots(dir)
  } catch (error) {
    return error.message
  }
  const root = roots.find((r) => r.key === product || (r.code && r.code === String(product).toUpperCase()))
  if (!root || !root.key) {
    const keys = roots.map((r) => r.key).filter(Boolean)
    return keys.length
      ? `unknown product "${product}" — products are: ${keys.join(', ')}`
      : `--product ${product}: no products are configured (specs/.core/products.json)`
  }
  if (spec && spec.product && spec.product !== root.key) {
    return `${specArg} already exists in product ${spec.product} (${spec.specsDir}/${spec.bucket}/${specArg}) — spec names are unique across products; pick another name`
  }
  return null
}

function specEnvUp(dir, config, specArg, flags = {}) {
  // An epic holds no code — its work is its members' — so its tree is always a
  // documents-only one, with or without the flag (spec feat-epics).
  const docs = flags.docs === true || isEpic(String(specArg || ''))

  // THE AUTHORING LANE — `up <name> --docs` for a spec that is not written yet.
  // `/spec` provisions BEFORE it writes a line (feat-main-is-a-landing-zone
  // phase 2), so the name resolves to nothing at exactly the moment this runs.
  // `/spec-bug` takes the same lane and then re-runs `up` WITHOUT the flag for
  // the `setup` commands it skipped — it has no `/spec-start` to defer them to,
  // and its next step runs the suite in that tree.
  // It opens only on a positive signal, all three parts: the not-found refusal
  // itself (by code, never by message), `--docs`, and a spec-shaped name — so a
  // typo'd `up` without the flag, or with a name no spec could have, refuses
  // exactly as before. Worktree mode only: in checkout mode `/spec` writes
  // where the session stands and there is nothing to provision first.
  let spec
  let authoring = false
  try {
    spec = resolveSpecWithWorktree(dir, config, specArg)
  } catch (err) {
    const specShaped = typeof specArg === 'string' && /^(feat|bug|hotfix|chore|issue|incident|epic)-./.test(specArg)
    if (err.code !== 'SPEC_NOT_FOUND' || !docs || !specShaped || config.mode === 'checkout') {
      throw err
    }
    // Record first, then plan — the same order `nospec` keeps, for the same
    // reason: the record is what makes the name resolvable (a bare `resolve`
    // in the fresh worktree must name this spec before its folder exists), so
    // a caller that runs the printed commands must never own a worktree the
    // engine cannot name. `spec: true` is what makes the record resolve with
    // the spec's own type and slug rather than as `/no-spec` work.
    // `--from <ref>` is the fork point for a spec whose own header cannot yet
    // supply one. `/spec-hotfix` is the caller: its worktree belongs on the
    // released line, and `> **Base version:**` is written INSIDE that tree.
    // Everywhere else `spec.baseRef` comes off the spec and stays the
    // authority — which is why passing this to a spec that resolves refuses
    // below rather than quietly losing to the header.
    // `--from` takes either Base version form; a `<branch>@<sha>` forks from
    // the sha, which is the part git can resolve.
    const fromVersion = flags.from !== undefined ? parseBaseVersion(flags.from) : null
    if (flags.from !== undefined) {
      const bad = badForkRef(dir, fromVersion ? fromVersion.ref : flags.from)
      if (bad) {
        process.stdout.write(bad)
        return
      }
    }
    // A BRANCH-BASED hotfix (`hotfix.releaseBranch`) forks from the remote's
    // head of the release branch, fetched now — prod is whatever that branch
    // holds, not whatever this clone last saw. Resolved to a sha before the
    // registry is written, so a refusal leaves nothing behind. An explicit
    // `--from` still wins: the operator named the fork point.
    let releaseFork = null
    if (!fromVersion && splitPrefix(specArg).type === 'hotfix' && config.hotfix.releaseBranch) {
      releaseFork = releaseBranchFork(dir, config)
      if (releaseFork.refused) {
        process.stdout.write(`spec-env up: ${releaseFork.refused}\n`)
        return
      }
    }
    const beforeAuth = readRegistry(dir, config)
    const resolved = resolveSpecless(specArg, dir, config, { spec: true })
    if (!flags.plan) {
      writeRegistry(
        dir,
        config,
        recordSpecless(beforeAuth, specArg, { branch: resolved.branch, spec: true }),
      )
    }
    spec = resolved
    const fork = fromVersion || releaseFork
    if (fork) {
      spec.baseRef = fork.ref
      spec.baseVersion = fork
    }
    authoring = true
  }

  // `--product <key>`: the product a new spec is being written into. Names are
  // unique across products, so a name another product already holds is
  // refused here — before /spec writes a second folder of the same name — and
  // an unknown key is refused rather than filed under the default.
  if (flags.product !== undefined) {
    const refusal = productRefusal(dir, config, specArg, flags.product, authoring ? null : spec)
    if (refusal) {
      process.stdout.write(`spec-env up: ${refusal}\n`)
      process.exitCode = 1
      return
    }
  }

  // A flag that cannot be honoured is refused, never ignored. The operator
  // typed a fork point; silently forking from base instead would build a hotfix
  // against `main`'s code while everything downstream believes it is on the
  // release line — the exact silent failure this flag exists to prevent.
  if (flags.from !== undefined && !authoring) {
    process.stdout.write(
      `spec-env up: --from applies to a spec that is not written yet. ` +
        `${specArg} already exists, and its own \`> **Base version:**\` header is ` +
        'the fork point — edit that instead.\n',
    )
    return
  }

  // Rolling base: fetch first, so a release candidate cut since the last fetch
  // is the one this spec forks from. A hotfix names its own fork point and is
  // not about the base at all, so it never fetches here. No pattern, no fetch.
  if (!spec.baseRef) process.stdout.write(fetchNote('up', config, fetchForPattern(dir, config)))

  // Checkout mode: the branch is built in the primary checkout, so none of the
  // worktree machinery below applies — no slot, no trust entry and no bootstrap.
  // Handled first precisely so none of that runs by accident.
  if (config.mode === 'checkout') {
    specEnvUpCheckout(dir, config, spec)
    return
  }

  // Live-safe: if this spec is already live on the primary checkout (its branch was
  // branch-switched in by `live take`), a `git worktree add` would fail — the branch
  // is checked out there. Point the operator at the primary checkout rather than
  // emit a plan that can't run (see spec feat-live-spec-flow).
  const primaryUp = assertPrimaryOnMain(config, gitReader(dir))
  if (!primaryUp.onBase && primaryUp.branch === spec.branch) {
    process.stdout.write(
      `spec-env up: ${spec.folder} is live in the primary checkout — work there directly ` +
        '(its branch is checked out), or run `/spec-live off` first to re-isolate its worktree.\n',
    )
    return
  }

  // READ THE TREE BEFORE WRITING ANYTHING INTO IT.
  //
  // The report below divides the uncommitted tree into this spec's paths and
  // everyone else's, and "everyone else's" means *the operator's* — work that
  // was here before this command ran. Anything this command writes must
  // therefore be invisible to that read, or `up` reports its own output as
  // somebody's unfinished business.
  //
  // It did exactly that: the trust write below creates
  // .claude/settings.local.json, and a clean checkout then reported
  // "not this spec's — left untouched (1)" naming that very file. It went
  // unnoticed for as long as it did because git reads ~/.config/git/ignore as
  // its global excludes with no core.excludesFile setting needed, and the
  // author's happened to list that path — so git never mentioned the file on
  // the one machine the suite ever ran on. The first CI runner disagreed.
  const upGit = gitReader(dir)
  const upStatus = upGit(['status', '--porcelain'])
  const upDirtyPaths = dirtyPaths(upGit)
  // A new branch forks from THE BASE, named — never from whatever the primary
  // checkout has out. Left to `git worktree add -b`'s default it forks from
  // HEAD, and HEAD is routinely somebody else's work: `/spec-live` puts a spec's
  // branch there on purpose, and a rolling base leaves the previous release
  // candidate checked out after the roll. A spec created then inherited the
  // live spec's commits, and `integrate` landed them on the base under its own
  // name (bug-up-forks-from-head). A hotfix names its tag instead (`baseRef`).
  //
  // `forkFrom` is the start point; `forkMoved` says it differs from what the
  // primary checkout has out, which is when the report and the spec-commit
  // gate below care.
  let forkMoved = false
  if (!spec.baseRef) {
    const ubase = resolveBaseBranch(config, upGit)
    spec.forkFrom = baseForkRef(config, upGit, ubase)
    forkMoved = Boolean(spec.forkFrom) && primaryUp.branch !== ubase
  }
  // A spec with no document on disk does not ask whether the spec is on the
  // fork point — it is known to be nowhere, and that is the healthy state of
  // the authoring lane, not the "would fork without the spec it is for"
  // refusal. `onFork: undefined` is the gate's cannot-tell branch, which allows
  // (negative-checks rule 4). The untracked read is skipped the same way: there
  // is no folder to ask about.
  //
  // NOT `authoring`, which is only the run that OPENED the lane. The test-first
  // skills re-run `up` without `--docs` for the setup commands before the spec
  // is written, and that run resolves — off the registry record the lane left —
  // so `authoring` is false while `spec.path` is still null. Asking git about a
  // null path threw, which is a crash rather than a refusal: the condition is
  // whether there is a document, and it always was.
  // RESUME, NOT FORK — a spec whose branch is already published. A spec handed
  // to someone else mid-flight (`/spec-claim --to` pushes it) lives on the
  // remote and nowhere on this machine, and forking a fresh branch from base
  // would hand its new owner an empty tree with the old owner's work out of
  // reach. So where this clone has no such branch and no worktree for it, ask
  // the remote, and build from what is there.
  //
  // A POSITIVE SIGNAL ONLY: `ls-remote` naming the branch with a sha. An empty
  // answer is "not published", and the fork goes ahead exactly as before. WHAT
  // WOULD FOOL THIS: a remote this clone cannot reach answers nothing either —
  // so a failed ask is said in one line (`resume:`) and still forks, and a repo
  // with no such remote at all is not asked and says nothing.
  const resumeRemote = baseRemote(config)
  if (
    !fs.existsSync(spec.worktreePath) &&
    upGit(['show-ref', '--verify', '--quiet', `refs/heads/${spec.branch}`]) === null &&
    upGit(['remote', 'get-url', resumeRemote]) !== null
  ) {
    const head = upGit(['ls-remote', '--heads', resumeRemote, `refs/heads/${spec.branch}`])
    const sha = head ? head.split(/\s+/)[0] : ''
    if (sha) spec.resumeFrom = { remote: resumeRemote, sha }
    else if (head === null) spec.resumeUnknown = resumeRemote
  }

  const noDocument = authoring || !spec.path
  // A resumed branch carries the spec itself (it was started there), so whether
  // the spec is on the BASE is not this run's question: cannot-tell, which the
  // gate allows.
  const upOnFork = noDocument || spec.resumeFrom
    ? { onFork: undefined, foundOn: null }
    : specOnForkPoint(dir, upGit, spec, config)
  const upSpecUntracked = noDocument ? false : specIsUntracked(dir, upGit, spec)

  // Trust the shared worktree root so edits into the freshly-provisioned worktree
  // don't prompt. One absolute entry (the root) covers every spec; self-heals on
  // every provision for teammates who only cloned and ran /spec-start.
  //
  // `--plan` is the dry run: every write below is asked and not made, and the
  // report says "would". It was parsed and ignored once, so a plan headed
  // "nothing created yet" still wrote this entry into the operator's settings.
  const worktreeRootAbs = path.dirname(spec.worktreePath)
  const trust = ensureWorktreeDirTrusted(dir, worktreeRootAbs, { dryRun: !!flags.plan })

  // A re-run is a worktree already on disk: attach the branch, don't `-b`. The
  // registry is no part of `up` any more — a slot is a dev port block, and only
  // `spec-env dev up` allocates one.
  const attached = fs.existsSync(spec.worktreePath)

  // The tree gate: the same facts the checkout planner gets, all of them read
  // above — before this command wrote anything of its own into the tree.
  const plan = planUp(spec, { attached }, config, {
    clean: upStatus !== null && upStatus.length === 0,
    dirtyPaths: upDirtyPaths,
    specOnFork: upOnFork.onFork,
    specFoundOn: upOnFork.foundOn,
    forkRef: spec.baseRef || spec.forkFrom || currentBranch(upGit) || 'HEAD',
    specUntracked: upSpecUntracked,
  }, { docs })

  if (plan.blocked) {
    process.stdout.write(`spec-env up: blocked — ${plan.reason}.\n`)
    return
  }
  // The planned spec commit lands on the branch the primary checkout has out,
  // and the fork is from the base — so the new branch would miss the very
  // commit made for it. Refuse rather than plan one that cannot work.
  if (forkMoved && plan.specCommit) {
    process.stdout.write(
      `spec-env up: blocked — ${spec.folder} is uncommitted on ${primaryUp.branch || 'a detached HEAD'}, ` +
        `but the base is ${spec.forkFrom}. Switch the primary checkout to the base and commit the spec ` +
        'there, then re-run.\n',
    )
    return
  }

  const out = []
  // `up` is a planner: it prints commands for the caller to run and creates no
  // worktree itself (the trust entry, reported separately below, is its only
  // write). Say so in the verb — a past-tense
  // "(provisioned)" reads as a completed state change, and a caller that believes
  // it skips the commands and works on `main`, which is what isolation exists to
  // prevent.
  out.push(
    `spec-env up: ${spec.folder} ` +
      (attached ? '(plan — worktree exists; will attach)' : '(plan — nothing created yet)'),
  )
  out.push('')
  // Where the session moves to: the project folder inside the worktree, which
  // is the worktree itself unless the project sits in a subfolder of its repo.
  out.push(`  worktree:  ${plan.projectPath}`)
  out.push(`  branch:    ${plan.branch}`)
  out.push('  stack:     worktree')
  // Said once, here, because `up` is where the header used to act: a spec
  // written for a Docker stack is provisioned without one, and its reader
  // should not find out from a missing database.
  if (spec.legacyDockerStack) {
    out.push('  note:      Stack: worktree + docker is ignored — per-spec Docker stacks were removed')
  }
  // The loader falls back silently on an unrecognised `mode`, so this line is
  // the operator's only evidence of which mode actually resolved — print it
  // whenever it was set explicitly, right or wrong.
  out.push('  mode:      worktree (each spec gets its own checkout)')
  // Said positively and only when asked for, so the absent setup step below
  // reads as a choice rather than as a project with nothing configured.
  if (plan.docs) {
    out.push('  docs:      documents only — no setup commands')
  }
  // PR mode forks from LOCAL base — an origin/<base> fork would fork without a
  // just-landed, not-yet-pushed spec document — so when the remote image is
  // ahead, say so rather than silently forking behind it. Advisory only, and
  // silent on every cannot-tell: no remote-tracking ref here is an absence,
  // not a stale base (`.claude/rules/negative-checks.md`).
  if (config.land && config.land.strategy === 'pr') {
    const ugit = gitReader(dir)
    const ubase = resolveBaseBranch(config, ugit)
    const uremote = config.land.remote || 'origin'
    const behind = ubase ? ugit(['rev-list', '--count', `${ubase}..${uremote}/${ubase}`]) : null
    if (behind !== null && Number(behind) > 0) {
      out.push(
        `  note:      ${uremote}/${ubase} is ${behind} commit(s) ahead of ${ubase} — the branch forks` +
          `\n             from local ${ubase}; pull first if you want the newer base` +
          '\n             (landing rebases onto the remote base either way)',
      )
    }
  }
  // Positive, so an operator reading the plan knows the missing spec folder is
  // the lane working rather than something the engine failed to find.
  if (authoring) {
    out.push('  authoring: no spec document yet — the skill writes it in the worktree')
    // Where, when a product was named: its folder, so the skill writes there
    // and the Product: header and the folder cannot disagree.
    if (flags.product !== undefined) {
      const root = specRoots(dir).find((r) => r.key === flags.product || r.code === String(flags.product).toUpperCase())
      if (root) out.push(`  write to:  ${root.dir}/backlog/${specArg}/  (product ${root.key})`)
    }
    out.push(`  recorded:  ${flags.plan ? 'would add to' : 'added to'} ${config.registry} until the spec is written`)
  }
  // Only where one was NAMED. The fork point is otherwise base HEAD, which is
  // the unremarkable case, and a line asserting it on every provision would
  // make the one run that forked from a tag look like every other.
  if (authoring && flags.from !== undefined) {
    out.push(`  fork:      ${flags.from}  (the branch forks from here, not from base)`)
  }
  // The header the skill writes into the new spec, said once, by the engine
  // that chose the commit — so the record and the fork cannot disagree.
  if (authoring && spec.baseVersion && spec.baseVersion.kind === 'branch' && flags.from === undefined) {
    const v = spec.baseVersion
    out.push(
      `  fork:      ${v.branch}@${v.sha}  (the head of ${baseRemote(config)}/${v.branch})` +
        `\n  record:    > **Base version:** ${v.branch}@${v.sha}`,
    )
  }
  if (spec.resumeFrom && !attached) {
    const { remote, sha } = spec.resumeFrom
    out.push(`  resume:    ${remote}/${spec.branch} @ ${sha.slice(0, 12)}  (already published — carrying on from it, not forking)`)
  } else if (spec.resumeUnknown && !attached) {
    out.push(`  resume:    could not ask ${spec.resumeUnknown} for ${spec.branch} — forking fresh; if it was handed over, fetch and re-run`)
  }
  if (forkMoved && !attached && !spec.resumeFrom) {
    out.push(`  fork:      ${spec.forkFrom}  (the base — the primary checkout is on ${primaryUp.branch || 'a detached HEAD'})`)
  }
  if (trust.reason === 'malformed') {
    out.push(
      '  trusted:   ! .claude/settings.local.json is not valid JSON — left it;' +
        `\n             add ${worktreeRootAbs} to permissions.additionalDirectories yourself`,
    )
  } else {
    const verb = !trust.changed ? 'already in' : flags.plan ? 'would add to' : 'added to'
    out.push(`  trusted:   ${worktreeRootAbs}  (${verb} .claude/settings.local.json)`)
  }
  out.push(...specCommitLines(plan, spec.folder))
  out.push(...untouchedLines(plan))
  out.push('')
  out.push('  to provision, run:')
  for (const cmd of plan.commands) out.push(`    ${cmd}`)
  // Everything after the fork runs in the worktree, and the engine runs it: one
  // line naming the verb, never the steps as shell (see `specEnvBootstrap`).
  if (plan.steps.length) out.push(...bootstrapLines(spec.folder, { docs }))
  process.stdout.write(out.join('\n') + '\n')
}

/**
 * `spec-env bootstrap [<spec>]` — bring a provisioned worktree to ready.
 *
 * Runs the steps `up` once printed as shell for the caller to copy —
 * seeds, the env file, `setup`, the stack — itself, with the worktree as cwd.
 * The caller's command line is `skitterspec spec-env bootstrap <name>` and
 * nothing more, so no `.env` path ever appears in it: there is nothing for a
 * secrets hook to refuse, and nothing for an agent to rewrite on the way.
 *
 * IT DOES NOT FORK. `git worktree add` and the spec's own commit stay `up`'s,
 * printed and run as before; this verb starts where they finish, so re-running
 * one step later — `setup` after a lockfile change — costs no re-plan.
 *
 * Refuses BEFORE ACTING, non-zero, when there is nothing to bootstrap yet: no
 * worktree on disk. It names `spec-env up`.
 *
 * Specless (`/no-spec`) work runs `setup` only — `nospec` has never seeded and
 * still does not. Checkout mode has no worktree and says so, exit 0: the
 * primary checkout already has its dependencies.
 */
function specEnvBootstrap(dir, config, specArg, flags = {}) {
  const docs = flags.docs === true || isEpic(String(specArg || ''))
  const json = flags.json === true
  const say = (line) => process.stdout.write(line + '\n')
  const refuse = (msg) => {
    if (json) say(JSON.stringify({ ok: false, refused: msg }, null, 2))
    else say(`spec-env bootstrap: ${msg}`)
    process.exitCode = 1
  }

  if (config.mode === 'checkout') {
    say(
      'spec-env bootstrap: checkout mode has no worktree to bootstrap — the primary ' +
        'checkout already has its dependencies.',
    )
    return
  }

  const spec = resolveSpecWithWorktree(dir, config, specArg)
  const name = spec.folder

  if (!fs.existsSync(spec.worktreePath)) {
    refuse(
      `no worktree at ${spec.worktreePath} — run \`skitterspec spec-env up ${name}\` ` +
        'and the worktree add it prints first.',
    )
    return
  }
  // The primary checkout answering as the worktree would seed every file onto
  // itself and report `exists — skipped`, indistinguishable from a healthy
  // re-run, while `setup` ran against the base branch.
  if (sameDir(spec.worktreePath, dir)) {
    refuse(`${spec.worktreePath} is the primary checkout, not ${name}'s worktree.`)
    return
  }

  // A `/no-spec` record plans exactly as a spec does: seeds, then `setup`.
  const steps = worktreeSteps(spec, config, { docs, localSeeds: localSeedFiles(dir) })

  if (flags.plan) {
    if (json) {
      say(
        JSON.stringify(
          { spec: name, worktree: spec.projectPath, docs, planned: true, steps },
          null,
          2,
        ),
      )
      return
    }
    say(`spec-env bootstrap: ${name} (plan — nothing run)`)
    say('')
    say(`  worktree:  ${spec.projectPath}`)
    if (!steps.length) say('  steps:     none — nothing configured to run')
    else steps.forEach((st, i) => say(`  ${i + 1}. ${describeStep(st)}`))
    return
  }

  if (!json) {
    say(`spec-env bootstrap: ${name}`)
    say(`  worktree:  ${spec.projectPath}`)
  }
  // The project folder inside the worktree: setup, seeds and the env file are
  // all project-relative, as `env.config.json` is (feat-subfolder-project,
  // decision 5). `mainRoot` is the same folder in the primary checkout.
  const result = runBootstrap(steps, {
    cwd: spec.projectPath,
    mainRoot: dir,
    // Report lines go to stdout as plain text; under --json they are carried in
    // the payload instead, and spawned output is moved to stderr with them.
    write: json ? () => {} : (line) => say(`  ${line}`),
    childStdout: json ? process.stderr : 'inherit',
  })

  if (json) {
    say(
      JSON.stringify(
        {
          spec: name,
          worktree: spec.projectPath,
          docs,
          planned: false,
          ok: result.ok,
          failedAt: result.failedAt,
          steps: result.results.map((r) => ({ ...r.step, outcome: r.outcome, line: r.line })),
          remaining: steps.slice(result.results.length),
        },
        null,
        2,
      ),
    )
  } else if (result.ok) {
    say(
      steps.length
        ? `spec-env bootstrap: ${name} ready (${steps.length} step${steps.length === 1 ? '' : 's'})`
        : `spec-env bootstrap: ${name} — nothing to do (no seedFiles, setup or stack configured)`,
    )
  } else {
    const failed = result.results[result.results.length - 1]
    process.stderr.write(`  ${failed.line}\n`)
    say(
      `spec-env bootstrap: stopped at step ${result.failedAt} of ${steps.length} ` +
        `(${describeStep(failed.step)}) — nothing after it ran.`,
    )
  }
  if (!result.ok) process.exitCode = 1
}

/**
 * The hand-off from a planner to `spec-env bootstrap`: the one command a caller
 * runs once the worktree exists.
 *
 * ONE LINE, AND NO SHELL. The worktree steps used to be printed here as
 * POSIX-sh one-liners, and an agent copying them rewrote them — merged two seeds
 * into a loop, reworded the echo text — at which point a consumer's secrets hook
 * refused the `.env` paths in the rewrite. This line names no file at all, so it
 * has nothing to rewrite and nothing to refuse. `bootstrap --plan` is where the
 * steps can still be read.
 */
function bootstrapLines(name, { docs = false } = {}) {
  return [
    '',
    '  then, run:',
    `    skitterspec spec-env bootstrap ${name}${docs ? ' --docs' : ''}`,
  ]
}

// Two spellings of one directory — `/tmp` and `/private/tmp` on macOS — are
// the same directory. Cannot-tell (either missing) is "not the same".
function sameDir(a, b) {
  try {
    return fs.realpathSync.native(a) === fs.realpathSync.native(b)
  } catch {
    return false
  }
}

/**
 * The recorded specless branches (`/no-spec` work), or an empty map.
 *
 * Wrapped because every caller wants the same cannot-tell behaviour: a
 * malformed or unreadable registry must not stop a resolution that the folder
 * search can answer on its own (`.claude/rules/negative-checks.md` rule 4).
 */
function speclessMap(dir, config) {
  try {
    return readRegistry(dir, config).specless || {}
  } catch {
    return {}
  }
}

// A read-only git reader over `cwd`: returns trimmed stdout, or null on failure.
/**
 * Is `ref` a fork point git will accept? Returns a refusal string, or null.
 *
 * THIS IS AN ACCUSATION, so it fires only on a positive signal
 * (`.claude/rules/negative-checks.md` rule 1). `rev-parse --verify` returning
 * nothing means one of two very different things — the ref does not exist, or
 * git could not answer at all — and only the first is evidence. So the control
 * question is asked first: if git cannot even name its own directory, the ref
 * is passed straight through and `git worktree add` refuses it far more loudly
 * than a planner guessing from an absence ever could (rule 4).
 *
 * WHAT WOULD FOOL THIS: a ref that exists but is not a commit — an annotated
 * tag object is peeled by `^{commit}`, so that case is covered, but a blob or
 * tree ref would be rejected here and rejected by `git worktree add` too. Being
 * wrong that way costs a refusal on something that could never have worked.
 */
/**
 * Where a branch-based hotfix forks: the remote's head of `hotfix.releaseBranch`,
 * fetched first. Returns `{ kind: 'branch', branch, sha, ref }` (the Base version
 * shape, sha abbreviated to 12) or `{ refused }`.
 *
 * A failed fetch is not itself a refusal — the remote-tracking ref already here
 * still names a real commit on the release line — but a ref that is absent after
 * the fetch is: forking from anywhere else would build the fix on code prod is
 * not running, which is the one mistake a hotfix exists to avoid.
 */
function releaseBranchFork(dir, config) {
  const branch = config.hotfix.releaseBranch
  const remote = baseRemote(config)
  let fetchErr = null
  try {
    execFileSync('git', ['-C', dir, 'fetch', remote, branch], { stdio: ['ignore', 'ignore', 'pipe'] })
  } catch (error) {
    const stderr = error.stderr ? error.stderr.toString() : ''
    fetchErr = stderr.split('\n').map((l) => l.trim()).find(Boolean) || 'fetch failed'
  }
  const git = gitReader(dir)
  const sha = git(['rev-parse', '--verify', '--quiet', '--short=12', `refs/remotes/${remote}/${branch}^{commit}`])
  if (!sha) {
    return {
      refused:
        `hotfix.releaseBranch is "${branch}", but ${remote}/${branch} is not known here` +
        `${fetchErr ? ` (fetch: ${fetchErr})` : ''} — nothing to fork the hotfix from.`,
    }
  }
  return { kind: 'branch', branch, sha, ref: sha }
}

function badForkRef(cwd, ref) {
  const git = gitReader(cwd)
  if (!ref) {
    return 'spec-env up: --from needs a ref — the tag or commit to fork from.\n'
  }
  // The control question. No repo, no git, an unreadable directory — all land
  // here, and none of them is evidence about the ref.
  if (git(['rev-parse', '--git-dir']) === null) return null
  if (git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) !== null) return null
  return (
    `spec-env up: --from ${ref} — git does not know that ref here, so the ` +
    'worktree would fork from somewhere else without saying so.\n' +
    '  check the tag exists (git tag --list), or fetch it first.\n'
  )
}

function gitReader(cwd) {
  return (argv) => {
    try {
      return execFileSync('git', ['-C', cwd, ...argv], {
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim()
    } catch {
      return null
    }
  }
}

// Query a worktree's git state (side-effecting — kept in the CLI, not the pure
// planner). A missing worktree → nothing to lose (safe to tear down). `base` is
// the resolved integration branch; `merged` is true when HEAD is already an
// ancestor of it (fully landed), which lets teardown skip the unpushed guard.
function worktreeGitState(worktreePath, base) {
  if (!fs.existsSync(worktreePath)) {
    return { dirty: false, unpushed: false, merged: true, reachableFromTag: false, carried: false, remoteBranch: null }
  }
  const git = gitReader(worktreePath)

  const status = git(['status', '--porcelain'])
  const dirty = status !== null && status.length > 0

  let unpushed = false
  const ahead = git(['rev-list', '--count', '@{u}..HEAD'])
  if (ahead !== null) {
    // commits on HEAD's upstream branch not yet pushed
    unpushed = Number(ahead) > 0
  } else {
    // no upstream configured → any commit on HEAD not on a remote counts
    const local = git(['log', '--oneline', 'HEAD', '--not', '--remotes'])
    unpushed = local !== null && local.length > 0
  }

  // merged = HEAD is an ancestor of base (every commit already landed). The
  // worktree shares the object store, so `base` is visible here. `--is-ancestor`
  // exits 0 when true; gitReader maps a non-zero exit to null.
  const merged = base != null && git(['merge-base', '--is-ancestor', 'HEAD', base]) !== null

  // reachableFromTag = HEAD is captured by a tag (the deploy tag from `hotfix
  // land`). A hotfix branch is never merged into base, so this is what tells
  // teardown its commits are safely recoverable.
  const pointing = git(['tag', '--points-at', 'HEAD'])
  const reachableFromTag = pointing !== null && pointing.length > 0

  // carried = nothing on this branch would be lost by deleting it, though it is
  // not an ancestor of base: every commit is patch-equivalent on base (`git
  // cherry` marks it `-`), or another local branch holds it. That is a re-land
  // by cherry-pick, the hand recovery when a branch carried another spec's
  // commits (bug-up-forks-from-head). Only asked when not merged.
  //
  // WHAT WOULD FOOL THIS: a `cherry` git would not answer, or an empty one,
  // reads as not carried, so the guard stays where it was. Another branch
  // holding a commit can itself be deleted later; it is still a branch, so
  // nothing is lost by THIS teardown, which is the only question asked here.
  const carried = !merged && base != null && carriedElsewhere(git, base)

  // remoteBranch = the remote-tracking ref for this worktree's branch when one
  // actually exists here (e.g. "origin/feat/thing"), else null. Teardown plans a
  // remote delete off it, so it has to be a ref we can SEE — never an inference
  // from the branch name, and never a bare assumption that `origin` has it.
  //
  // WHAT WOULD FOOL THIS, both left open deliberately:
  //   * A STALE ref — the branch was deleted from another clone and this one
  //     hasn't pruned. We plan a delete that no-ops: `git push --delete` errors
  //     on a branch that isn't there, which is loud, not destructive.
  //   * A branch pushed FROM ANOTHER MACHINE has no remote-tracking ref here, so
  //     teardown misses it and the remote branch survives. That is the safe
  //     direction — under-cleaning. Closing it means `git ls-remote`, which makes
  //     every teardown network-dependent for what is cosmetic cleanup. Not done.
  //
  // Upstream first, so a non-`origin` remote is honoured; `--abbrev-ref` gives the
  // short ref, and the verify catches an upstream configured for a ref that is
  // gone. With no upstream (the branch was pushed without `-u`), ask each remote
  // in turn rather than guessing a name.
  let remoteBranch = null
  const upstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])
  if (upstream && git(['rev-parse', '--verify', '--quiet', `refs/remotes/${upstream}`]) !== null) {
    remoteBranch = upstream
  } else {
    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'])
    if (branch && branch !== 'HEAD') {
      for (const remote of (git(['remote']) || '').split('\n').map((r) => r.trim()).filter(Boolean)) {
        if (git(['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]) !== null) {
          remoteBranch = `${remote}/${branch}`
          break
        }
      }
    }
  }

  return { dirty, unpushed, merged, reachableFromTag, carried, remoteBranch }
}

// Is every commit on HEAD that base lacks either patch-equivalent on base or
// held by another local branch? False on anything git would not answer.
function carriedElsewhere(git, base) {
  const cherry = git(['cherry', base, 'HEAD'])
  if (!cherry) return false
  const own = git(['symbolic-ref', '--short', 'HEAD'])
  for (const line of cherry.split('\n').filter(Boolean)) {
    const [mark, sha] = line.trim().split(/\s+/)
    if (mark === '-') continue
    const holders = git(['for-each-ref', '--contains', sha, '--format=%(refname:short)', 'refs/heads'])
    if (holders === null) return false
    const others = holders.split('\n').map((b) => b.trim()).filter((b) => b && b !== own)
    if (!others.length) return false
  }
  return true
}

// Teardown: evaluate guards, print the plan, free the slot. Idempotent no-op
// when the spec was never provisioned / already torn down. Deliberately does NOT
// touch the trusted worktree root in .claude/settings.local.json — that entry is
// the shared parent of every spec's worktree and harmless when empty; removing it
// would just re-prompt on the next /spec-start (see spec: isolation-trusts-worktree-dir).
/**
 * Gather the facts `reviewServerNotice` needs, and ask it what to say.
 *
 * `othersServed` counts the specs the server would still have work for once
 * this one is gone. Evaluated BEFORE the teardown commands run — the worktree
 * is still on disk at this point — so the spec being torn down is excluded by
 * name rather than by waiting for it to disappear.
 */
function reviewServerNoticeFor(dir, config, folder) {
  const sdir = stateDirLabel(config)
  const proc = serveProcFor(config, path.resolve(dir, `${sdir}/review-serve.json`), { root: dir })
  const pid = readPid(path.resolve(dir, proc.pidFile))
  let othersServed = 0
  try {
    othersServed = servableSpecs(dir, config, gitReader(dir)).filter(
      (sp) => sp.folder !== folder,
    ).length
  } catch {
    // Cannot tell how many are left — so say nothing rather than tell someone
    // to stop a server other specs may still need (negative-checks rule 4).
    return []
  }
  return reviewServerNotice({ running: Boolean(pid && isAlive(pid)), othersServed })
}

// A landed epic member leaves its epic for a bare `epic status`, because this
// teardown removes the worktree that status would otherwise resolve it from
// (bug-epic-next-after-complete). An unlanded teardown is not a completion and
// records nothing; a spec in no epic leaves an older record standing.
function rememberLandedMember(dir, config, spec) {
  const own =
    worktreeOverview(spec.projectPath, spec.folder) ||
    worktreeOverview(projectIn(dir, prefixOf(config)), spec.folder)
  const epic = own ? epicHeaders(own.overview).epic : null
  if (epic) writeLastCompletedMember(dir, config, { epic, spec: spec.folder })
}

function specEnvDown(dir, config, specArg, flags) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)

  // A worktree-only spec never held a slot but its worktree still needs removing,
  // so "nothing to do" means neither a slot nor a worktree exists.
  // Checkout mode first: there is no worktree and no registry slot by design, so
  // the "not provisioned" guard below would report a live spec as absent.
  if (config.mode === 'checkout') {
    const dgit = gitReader(dir)
    const dbase = resolveBaseBranch(config, dgit)
    if (dgit(['rev-parse', '--verify', `refs/heads/${spec.branch}`]) === null) {
      process.stdout.write(`spec-env down: ${spec.folder} has no branch — nothing to do.\n`)
      return
    }
    const dst = dgit(['status', '--porcelain'])
    const contains = dgit(['branch', '--contains', spec.branch, '--list', dbase])
    let clanded = Boolean(contains && contains.trim())
    // PR mode: a squash or rebase merge never shows in ancestry, so the host's
    // answer joins it. Asked only when ancestry says no — trunk projects never
    // pay the subprocess, and cannot-tell adds nothing (landed stays false).
    if (!clanded && config.land && config.land.strategy === 'pr') {
      if (hostPrFor(dir, config.land.remote || 'origin', spec.branch).state === 'merged') {
        clanded = true
      }
    }
    const dplan = planDownCheckout(spec, config, flags, {
      dirty: dst === null || dst.length > 0,
      landed: clanded,
      onBranch: dgit(['rev-parse', '--abbrev-ref', 'HEAD']) === spec.branch,
      base: dbase,
      checkoutPath: dir,
    })
    if (dplan.blocked) {
      process.stdout.write(
        `spec-env down: blocked — ${dplan.reason}.\n` +
          'Re-run with --force to tear down anyway (deletes the branch).\n',
      )
      return
    }
    if (clanded) rememberLandedMember(dir, config, spec)
    const dout = [`spec-env down: ${spec.folder}`, '',
                  '  mode:      checkout (no worktree, no slot)',
                  `  branch:    ${dplan.branch}`, '', '  run these:']
    for (const cmd of dplan.commands) dout.push(`    ${cmd}`)
    // Checkout mode has no worktree, but a published page outlives it just the
    // same — the two modes must not disagree about what is left behind.
    dout.push(...publishedPageNotice(readReviewUrl(reviewOutPath(dir, spec.folder))))
    dout.push(...reviewServerNoticeFor(dir, config, spec.folder))
    process.stdout.write(dout.join('\n') + '\n')
    return
  }

  const registry = readRegistry(dir, config)
  const hasSlot = Object.prototype.hasOwnProperty.call(registry.slots, spec.folder)
  if (!hasSlot && !fs.existsSync(spec.worktreePath)) {
    process.stdout.write(`spec-env down: ${spec.folder} is not provisioned — nothing to do.\n`)
    return
  }

  const base = resolveBaseBranch(config, gitReader(dir))
  let worktreeState = worktreeGitState(spec.worktreePath, base)
  // PR mode: a squash or rebase merge leaves ancestry false forever, so the
  // host's answer joins `merged`. Asked only when it matters — trunk projects
  // never pay the subprocess, and an ancestry-merged branch has its answer.
  // `prState` rides along so the planner's refusal can say what it saw.
  let prAbandon = null
  if (
    config.land && config.land.strategy === 'pr' &&
    !worktreeState.merged && fs.existsSync(spec.worktreePath)
  ) {
    const remote = config.land.remote || 'origin'
    const pr = hostPrFor(spec.worktreePath, remote, spec.branch)
    worktreeState = { ...worktreeState, prState: pr.state, prUrl: pr.url }
    if (pr.state === 'merged') worktreeState.merged = true
    if (pr.state === 'open' || pr.state === 'draft') {
      const info = parseRemote(gitReader(spec.worktreePath)(['config', '--get', `remote.${remote}.url`]))
      prAbandon = prAbandonCommand(info, { branch: spec.branch, id: pr.id })
    }
  }
  // Under the docs lane, a branch whose whole range is this spec's own
  // documents (its folder, its companions) is a never-started spec: the
  // planner may offer its remote delete. Asked only in that lane, and an
  // unreadable or empty range is not docs-only — it stays false.
  if (config.land && config.land.specDocs === 'branch' && !worktreeState.merged) {
    const range = landRange(gitReader(dir), base, spec.branch)
    if (Array.isArray(range) && range.length) {
      worktreeState = { ...worktreeState, docsOnly: classifyDirtyTree(spec, range, config).foreign.length === 0 }
    }
  }
  const plan = planDown(spec, config, flags, {
    worktreeState,
    prAbandonCommand: prAbandon,
  })

  if (plan.blocked) {
    process.stdout.write(
      `spec-env down: blocked — ${plan.reason}.\n` +
        'Re-run with --force to tear down anyway (removes the worktree; an unlanded branch is kept).\n',
    )
    return
  }

  // A sandbox host started from this worktree would outlive it, running code
  // that is about to be deleted (feat-run-self-checks). Best-effort and quiet
  // when there is none.
  const swept = require('./env/sandbox.js').sweep(path.join(repoRootOf(dir, config), stateDirLabel(config)), spec.folder)
  if (swept.was) process.stdout.write(`  sandbox:   ${swept.stopped ? 'its host stopped, ' : ''}state removed\n`)

  // Free the slot (the engine's only write on down) — only if one was held; a
  // worktree-only teardown never touches the registry.
  //
  // A SPECLESS BRANCH IS FORGOTTEN HERE TOO, and it has to be: the record is the
  // only thing that made the name resolvable, so leaving it behind would keep a
  // torn-down `/no-spec` branch answering to `review`, `integrate` and a bare
  // `resolve` with a worktree path that is no longer on disk. `forgetSpecless`
  // is idempotent, so this costs a write and nothing else.
  const wasSpecless = isSpecless(registry, spec.folder)
  if (hasSlot || wasSpecless) {
    let next = registry
    if (hasSlot) next = freeSlot(next, spec.folder)
    if (wasSpecless) next = forgetSpecless(next, spec.folder)
    writeRegistry(dir, config, next)
  }

  // A torn-down spec is no longer anything a bare resolve should name.
  const last = readLastLive(dir, config)
  if (last && last.spec === spec.folder) clearLastLive(dir, config)
  if (worktreeState.merged || worktreeState.reachableFromTag) rememberLandedMember(dir, config, spec)

  const out = []
  out.push(
    `spec-env down: ${spec.folder}` +
      (hasSlot ? ' (slot freed)' : wasSpecless ? ' (specless record forgotten)' : ''),
  )
  out.push('')
  out.push(`  worktree:  ${spec.worktreePath}`)
  out.push('')
  out.push('  run these:')
  for (const cmd of plan.commands) out.push(`    ${cmd}`)
  // Kept out of `run these:` on purpose — everything above is local and
  // reversible-ish, while this reaches a shared remote. The skills ask before
  // running it; a project that never wants to be asked sets
  // `teardown.deleteRemoteBranch: "always"`, which folds it in above instead.
  // Not a command: a forced teardown of unlanded, unpushed work keeps the
  // branch as the last copy of its commits (bug-forced-down-branch). The -D
  // is named so the person can end it, and is never in `run these:`.
  if (plan.keptBranch) {
    out.push('')
    out.push(`  branch kept: ${plan.keptBranch.branch} — the only copy of its unlanded commits`)
    out.push(`    to delete it too: ${plan.keptBranch.deleteWith}`)
  }
  if (plan.remoteCommands && plan.remoteCommands.length) {
    out.push('')
    out.push('  remote branch — confirm with the user first:')
    for (const cmd of plan.remoteCommands) out.push(`    ${cmd}`)
  }
  // The one survivor. Read through `readReviewUrl` rather than by building the
  // path, and reported after the commands because it is not one of them.
  out.push(...publishedPageNotice(readReviewUrl(reviewOutPath(dir, spec.folder))))
  out.push(...reviewServerNoticeFor(dir, config, spec.folder))
  process.stdout.write(out.join('\n') + '\n')
}

// Absolute paths of every checkout git knows about (primary + all worktrees).

/**
 * The spec to act on when the caller named none.
 *
 * Two signals, strongest first:
 *
 *   1. **The worktree you are standing in.** A spec-env verb run from inside a
 *      spec's worktree means that spec — there is nothing to infer. This is the
 *      case that carries the feature in practice: several worktrees at once is
 *      the normal shape of this workflow, so "the only one" rarely resolves.
 *   2. **The only spec that has a worktree**, when cwd says nothing (you are in
 *      the primary checkout, or somewhere else entirely).
 *
 * `git worktree list` is the authority for both, and deliberately so. Two
 * nearer-looking signals are wrong here:
 *
 *   - The **slot registry** covers only specs with dev servers — only
 *     `spec-env dev up` allocates a slot, so most specs never appear in it.
 *     Absence there says nothing about provisioning.
 *   - The **`specs/in-progress/` bucket** says a spec is being worked on, not
 *     that it has a worktree — and git does not track an empty directory, so the
 *     bucket disappears the moment it empties.
 *
 * Three outcomes, never two: resolved → that spec; several candidates and no cwd
 * hint → throw, listing them; none → throw, pointing at /spec-start. *Cannot tell*
 * never becomes a guess.
 *
 * BLIND SPOT: a spec taken live with `/spec-live` has had its branch moved into
 * the primary checkout and its worktree left on a detached HEAD — it still has a
 * worktree, so it is still a candidate, which is correct. What would fool this is
 * a worktree removed behind git's back (`rm -rf` without `git worktree prune`);
 * git keeps listing it as prunable. That over-reports rather than under-reports,
 * so the failure is an ambiguity error, never a wrong spec.
 */
/**
 * The same resolution as `soleProvisionedSpec`, returned as DATA rather than
 * thrown: `{ folder }` when exactly one answer, `{ candidates }` when several,
 * `{}` when none has a worktree.
 *
 * It exists because `liveGrammar` has to tell "several worktrees" from "no
 * worktrees" and act differently on each, and the only other way to do that is
 * to pattern-match the wording of an Error — which makes a message nobody
 * thought was load-bearing into API. One implementation, two presentations:
 * `soleProvisionedSpec` below is a thin wrapper that turns the two empty-handed
 * cases into the exact errors every other subcommand already relies on.
 */
function provisionedSpecChoice(dir, config, cwd = process.cwd(), { lastLive = true } = {}) {
  const worktreePaths = liveWorktreePaths(gitReader(dir))
  const provisioned = allSpecs(dir, config, worktreePaths, speclessMap(dir, config))
    .map((s) => ({ folder: s.folder, wt: path.resolve(s.worktreePath), project: s.projectPath }))
    // The primary checkout is itself in `git worktree list`; a spec is
    // provisioned only when it has its OWN worktree, separate from it.
    .filter((s) => s.wt !== dir && worktreePaths.has(s.wt))
    .sort((a, b) => a.folder.localeCompare(b.folder))
  // The project folder, which is what `resolve` prints as `worktree:` and what
  // `/spec-next --worktree` is checked against — the worktree root only differs
  // when the project sits below the git root.
  const worktrees = provisioned.map((s) => ({ spec: s.folder, worktree: s.project }))

  // 1. Standing inside a spec's worktree names it outright. Deepest match wins,
  //    so a nested worktree is not shadowed by an ancestor one.
  const real = (p) => {
    try {
      return fs.realpathSync.native(path.resolve(p))
    } catch {
      return path.resolve(p)
    }
  }
  const here = real(cwd)
  const inside = provisioned
    .filter((s) => here === s.wt || here.startsWith(s.wt + path.sep))
    .sort((a, b) => b.wt.length - a.wt.length)[0]
  if (inside) return { folder: inside.folder, via: 'here', worktrees }

  // 2. From the primary checkout, the spec `live release` last handed back
  //    (bug-live-release-forgets-spec) — only while it is still provisioned, so
  //    a record outliving its worktree falls through as cannot-tell. Nowhere
  //    else: the record is this checkout's, and says nothing about other cwds.
  const primary = real(dir)
  if (lastLive && (here === primary || here.startsWith(primary + path.sep))) {
    const record = readLastLive(dir, config)
    const hit = record && provisioned.find((s) => s.folder === record.spec)
    if (hit) return { folder: hit.folder, via: 'last-live', worktrees }
  }

  // 3. Otherwise only an unambiguous set answers.
  if (provisioned.length === 1) return { folder: provisioned[0].folder, via: 'sole', worktrees }
  return { candidates: provisioned.map((s) => s.folder), worktrees }
}

function soleProvisionedSpec(dir, config, cwd = process.cwd()) {
  return provisionedSpecChoiceOrThrow(dir, config, cwd).folder
}

// `provisionedSpecChoice`, with the two empty-handed cases turned into the
// errors every subcommand relies on. Each carries `reason` ('ambiguous' |
// 'none') and the worktrees, so `resolve --json` can report it as data.
function provisionedSpecChoiceOrThrow(dir, config, cwd = process.cwd()) {
  const choice = provisionedSpecChoice(dir, config, cwd)
  if (choice.folder) return choice
  const err = !choice.candidates.length
    ? new Error(
        'no spec given, and no spec has a worktree — name one explicitly, or run ' +
          '/spec-start to provision it.',
      )
    : new Error(
        `no spec given, and ${choice.candidates.length} specs have worktrees — name the one ` +
          `you mean, or run this from inside one:\n` +
          choice.worktrees.map((w, i) => `  ${i + 1}. ${w.spec}  (${w.worktree})`).join('\n'),
      )
  err.reason = choice.candidates.length ? 'ambiguous' : 'none'
  err.candidates = choice.worktrees
  throw err
}

// Resolve a spec argument the ONE way every spec-env subcommand resolves it:
// against the primary checkout first, then the spec's own worktree, then every
// other checkout git knows about. An in-progress spec is git-mv'd into
// specs/in-progress/ **on its own branch**, so it exists only in its worktree —
// a primary-checkout-only lookup fails for exactly the specs these commands
// serve. The first fallback is the worktree path the config derives for this
// spec (cheap, no git); the rest come from `git worktree list`, so a worktree
// provisioned under an older `worktree.root` still resolves. Identity and
// coordinate tokens always expand against `dir` (the primary checkout), so the
// answer is identical whether the command was run from main or a worktree.
function resolveSpecWithWorktree(dir, config, specArg) {
  // Fill in a missing argument first: everything below (starting with
  // path.basename) assumes a string, and every subcommand that reaches here is
  // one where a missing spec was previously a usage error.
  specArg = specArg || soleProvisionedSpec(dir, config)
  const { slug } = splitPrefix(path.basename(specArg))
  const root = repoRootOf(dir, config)
  const { repo, repoSlug } = repoInfo(root)
  const wtTokens = { repo, repoSlug, slug }
  const worktreeGuess = path.resolve(
    root,
    expandTokens(config.worktree.root, wtTokens),
    expandTokens(config.worktree.folderPattern, wtTokens),
  )
  const searchDirs = [...new Set([worktreeGuess, ...liveWorktreePaths(gitReader(dir))])].filter(
    (p) => p !== dir,
  )
  // This spec's OWN worktree is preferred over the primary checkout, not merely a
  // fallback to it. `/spec-start` moves a spec to `in-progress` on the spec's own
  // branch, so the primary checkout goes on reporting `backlog` for the whole
  // life of the spec — and the same stale file supplies `Base version:`, so
  // editing that header in the worktree was invisible to `spec-env up`.
  //
  // WHAT WOULD FOOL THIS: only this spec's own worktree is promoted, never the
  // other entries in `searchDirs`. Those are other specs' checkouts, and letting
  // one of them answer for this spec would swap one wrong branch's view for
  // another's. A worktree left behind by a declined teardown can still answer
  // with a stale bucket — that is a leftover to prune, not a lookup to distrust.
  //
  // A SPEC LIVE IN THE PRIMARY CHECKOUT IS READ THERE (feat-spec-page-questions
  // phase 5). `/spec-live` hands its branch to the primary checkout and leaves
  // the worktree detached at the commit it was on, so the worktree's files go
  // stale with the first edit made live. Only a positive signal turns this on:
  // the live receipt names this spec AND the primary checkout is on the branch
  // it names. A receipt left behind after the checkout moved on reads as not
  // live, and the worktree is preferred as before.
  const receipt = readReceipt(dir, config)
  const liveHere = Boolean(
    receipt && receipt.spec === path.basename(specArg) && receipt.branch && currentBranch(gitReader(dir)) === receipt.branch,
  )
  const preferDirs = worktreeGuess === dir || liveHere ? [] : [worktreeGuess]
  // A SPECLESS BRANCH RESOLVES TOO, on the registry's word and nothing else.
  // `/no-spec` work has a worktree and a branch and no document under
  // `specs/**`, so every verb below — down, integrate, review, resolve, status —
  // would refuse it as "spec not found". Passing the recorded map here is what
  // makes one name resolvable without making every typo resolvable: `resolveSpec`
  // consults it only after the folder search has come up empty, and only for a
  // name the engine itself wrote down.
  return resolveSpec(specArg, dir, config, {
    searchDirs: liveHere ? searchDirs.filter((p) => p !== worktreeGuess) : searchDirs,
    preferDirs,
    specless: speclessMap(dir, config),
  })
}

// Every spec folder name found under specs/* across the given checkout roots.

// Resolve every spec folder (found in the primary checkout OR any worktree) to
// { folder, slug, worktreePath }. `searchDirs` lets resolveSpec locate a spec
// that was authored on its branch and never committed to the primary checkout.

/**
 * Delete a review-server pidfile whose process is gone.
 *
 * A LIVE pid is left strictly alone: `isAlive` is the positive signal, and the
 * file merely existing proves nothing — a crashed server leaves one behind,
 * which is the whole case this reaps. Being wrong in the other direction would
 * mean deleting the record of a server that is still listening, so the unknown
 * case (unreadable file, failed unlink) does nothing at all.
 */
function reapStaleServePid(dir, config) {
  const proc = serveProcFor(config, path.resolve(dir, `${stateDirLabel(config)}/review-serve.json`), { root: dir })
  const file = path.resolve(dir, proc.pidFile)
  const pid = readPid(file)
  if (!pid || isAlive(pid)) return null
  try {
    fs.rmSync(file, { force: true })
  } catch {
    return null
  }
  return pid
}

// Per-spec Docker stacks are gone (feat-drop-docker-stacks), and with them the
// test-DB volumes this verb used to reap. What is left is the review server's
// stale pidfile, and silence when there is none: nothing else can leak.
function specEnvPrune(dir, config) {
  const reapedPid = reapStaleServePid(dir, config)
  process.stdout.write(
    reapedPid
      ? `spec-env prune: reaped a stale review-server pidfile (pid ${reapedPid} is gone).\n`
      : 'spec-env prune: nothing to prune.\n',
  )
}

// Integrate: land a spec's worktree branch onto the base branch (rebase + ff).
// Queries git for the facts, prints the plan / block / no-op. The /spec-complete
// skill executes the printed commands (and aborts a conflicting rebase).
function specEnvIntegrate(dir, config, specArg, flags = {}) {

  // `dir` is already anchored on the primary checkout by the dispatch, so it is
  // both where the spec resolves and the target of the fast-forward — /spec-complete
  // can run this from inside the worktree and still land on main. A spec authored
  // entirely on its branch may not exist in the primary checkout's specs/** —
  // resolveSpecWithWorktree offers its worktree as a fallback search location.
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  // `--docs` is /spec's authoring land. Under the "branch" lane the document
  // rides its own branch, so there is nothing to land — only a branch to
  // publish. Under "trunk" it falls through to the ordinary land unchanged.
  // Keyed on the FLAG, never on `specDocs` alone: /spec-complete lands CODE
  // through this same verb, and that land must not turn into a push.
  if (flags.docs === true && config.land && config.land.specDocs === 'branch') {
    specEnvIntegrateDocs(dir, config, spec, flags)
    return
  }
  // Fetch before resolving under a rolling base, so a spec that outlived a
  // release roll lands on the rc that exists now rather than the one the last
  // fetch saw. No pattern → no fetch, and the plan below is unchanged.
  process.stdout.write(fetchNote('integrate', config, fetchForPattern(dir, config)))
  const base = resolveBaseBranch(config, gitReader(dir))
  const retarget = retargetFor(gitReader(dir), config, spec.branch)

  // PR mode replaces the local land in BOTH modes: the branch is pushed and a
  // pull request carries it, so nothing below (live handling included) applies —
  // the primary checkout is never switched and base never moves here.
  //
  // `--strategy` overrides the config per invocation — a team that lands one
  // feature by direct merge and the next by PR picks at the land, not in a
  // committed file. An unrecognised value REFUSES BY NAME rather than falling
  // through: config enums fall back because a typo there must not strengthen a
  // setting, but a flag is being typed right now and the typist can retype it —
  // silently landing the other way is the worse answer.
  if (flags.strategy !== undefined && flags.strategy !== 'ff' && flags.strategy !== 'pr') {
    process.stdout.write(
      `spec-env integrate: unknown --strategy "${flags.strategy}" — use ff or pr.\n`,
    )
    return
  }
  const strategy = flags.strategy || (config.land && config.land.strategy) || 'ff'
  if (strategy === 'pr') {
    specEnvIntegratePr(dir, config, spec, base, flags, retarget)
    return
  }

  // Checkout mode short-circuits everything below. The live handling in
  // particular reads "primary is on the spec's branch" as a live session — true
  // in worktree mode, and simply where the branch LIVES in checkout mode, so it
  // would refuse to land a spec sitting exactly where it belongs.
  if (config.mode === 'checkout') {
    const cgit = gitReader(dir)
    const cst = cgit(['status', '--porcelain'])
    const cahead = cgit(['rev-list', '--count', `${base}..${spec.branch}`])
    const cplan = planIntegrateCheckout(spec, config, {
      dirty: cst === null || cst.length > 0,
      base,
      aheadOfBase: cahead !== null && Number(cahead) > 0,
      checkoutPath: dir,
      onBranch: cgit(['rev-parse', '--abbrev-ref', 'HEAD']) === spec.branch,
      changedFiles: landRange(cgit, base, spec.branch),
    })
    if (cplan.blocked) {
      process.stdout.write(`spec-env integrate: blocked — ${cplan.reason}.\n`)
      return
    }
    if (cplan.noop) {
      process.stdout.write(
        `spec-env integrate: ${spec.folder} already landed on ${base} — nothing to integrate.\n` +
          afterLandSection(cplan.afterLand),
      )
      return
    }
    const cout = [`spec-env integrate: ${spec.folder}`, '', '  mode:      checkout',
                  `  base:      ${base}`, `  branch:    ${cplan.branch}`,
                  ...retargetLines(retarget), ...gapLines(config, gitReader(dir)),
                  ...reverifyLines(dir, spec, base, dir), '',
                  '  run these (abort the rebase on conflict):']
    for (const cmd of cplan.commands) cout.push(`    ${cmd}`)
    process.stdout.write(cout.join('\n') + '\n' + afterLandSection(cplan.afterLand))
    return
  }

  // Live-aware: if this spec is live on the primary checkout (branch-switched by
  // `live take`), end the live session first — release back to base, re-isolate the
  // branch, clear the receipt — so the normal rebase→ff plan below applies
  // unchanged. Refuse if a *different* spec holds the primary checkout.
  const primary = assertPrimaryOnMain(config, gitReader(dir))
  // A primary checkout on an OLDER rolling-base match is not a live session and
  // not another spec: it is the previous release candidate, still checked out
  // after the roll. The plan switches it rather than refusing.
  const primarySwitch = primary.onBase ? null : staleBaseCheckout(dir, config, primary.branch, base)
  if (!primary.onBase && !primarySwitch) {
    if (primary.branch !== spec.branch) {
      process.stdout.write(
        `spec-env integrate: blocked — another spec (${primary.branch}) holds the ` +
          'primary checkout; release it with `/spec-live off` first.\n',
      )
      return
    }
    const pstatus = gitReader(dir)(['status', '--porcelain'])
    if (pstatus === null || pstatus.length > 0) {
      process.stdout.write(
        `spec-env integrate: blocked — commit your live fixes to ${spec.branch} first.\n`,
      )
      return
    }
    // Work-loss guard — runs BEFORE the destructive `checkout base` that ends the
    // live session. Ending the session must leave landable work behind; if it
    // wouldn't, abort loudly instead of silently finalizing the spec with nothing
    // landed (see spec feat-live-spec-flow).
    if (!fs.existsSync(spec.worktreePath)) {
      process.stdout.write(
        `spec-env integrate: blocked — ${spec.folder} is live but has no worktree to land ` +
          `from. Re-isolate it with \`skitterspec spec-env up ${spec.folder}\`, then re-run.\n`,
      )
      return
    }
    const liveWtGit = gitReader(spec.worktreePath)
    if (liveWtGit(['symbolic-ref', '--short', 'HEAD']) === null) {
      // Detached worktree HEAD: any commits ahead of the branch ref (e.g. made by a
      // a build that committed in the worktree) would be abandoned by the re-isolate `switch` below.
      const stranded = liveWtGit(['rev-list', '--count', `${spec.branch}..HEAD`])
      const head = liveWtGit(['rev-parse', '--short', 'HEAD'])
      if (stranded !== null && Number(stranded) > 0) {
        process.stdout.write(
          `spec-env integrate: blocked — ${stranded} commit(s) are stranded on the detached ` +
            `HEAD of ${spec.worktreePath} (at ${head}), ahead of ${spec.branch}; re-isolating ` +
            `would abandon them. Recover with \`git -C ${shellPath(spec.worktreePath)} branch <tmp> ${head}\`, ` +
            `reconcile onto ${spec.branch}, then re-run.\n`,
        )
        return
      }
    }
    // Read before the receipt is cleared: a snapshotting take owes a restore.
    let liveReceipt = null
    try {
      liveReceipt = readReceipt(dir, config)
    } catch {
      liveReceipt = null
    }
    const restore = restoreStep(config, liveReceipt && liveReceipt.spec === spec.folder ? liveReceipt : null)
    const co = runGit(dir, ['checkout', base])
    if (!co.ok) {
      process.stdout.write(`spec-env integrate: could not check out ${base} — ${co.err}\n`)
      return
    }
    if (fs.existsSync(spec.worktreePath)) runGit(spec.worktreePath, ['switch', spec.branch])
    clearReceipt(dir, config)
    // Before it lands: the database goes back to base's before base gains the
    // migrations, so migrate-on-pull applies them as it would for anyone.
    const restored = restore ? restoreSnapshot(dir, config, restore, dir) : { lines: [] }
    process.stdout.write(
      `spec-env integrate: ended live session — ${spec.folder} released to its worktree.\n` +
        restored.lines.map((l) => `${l}\n`).join(''),
    )
  }

  if (!fs.existsSync(spec.worktreePath)) {
    process.stdout.write(
      `spec-env integrate: ${spec.folder} has no worktree — nothing to integrate.\n`,
    )
    return
  }

  const wtGit = gitReader(spec.worktreePath)
  const status = wtGit(['status', '--porcelain'])
  const dirty = status !== null && status.length > 0
  // A base this clone has no local branch for yet (a release candidate cut
  // since) is measured against its remote image — `<base>..HEAD` would not
  // resolve, read as "nothing ahead", and report the spec already landed.
  const baseRef = primarySwitch && primarySwitch.create ? `${baseRemote(config)}/${base}` : base
  const ahead = wtGit(['rev-list', '--count', `${baseRef}..HEAD`])
  const aheadOfBase = ahead !== null && Number(ahead) > 0

  const foreign = aheadOfBase ? foreignCommits(dir, config, spec, baseRef, retarget) : { inherited: null, warnings: [] }
  const plan = planIntegrate(spec, config, {
    worktreeState: { dirty },
    base,
    aheadOfBase,
    mainRepoPath: dir,
    changedFiles: landRange(gitReader(dir), baseRef, spec.branch),
    primarySwitch,
    inherited: foreign.inherited,
  })

  if (plan.blocked) {
    process.stdout.write(`spec-env integrate: blocked — ${plan.reason}.\n`)
    return
  }
  if (plan.noop) {
    process.stdout.write(
      `spec-env integrate: ${spec.folder} already landed on ${base} — nothing to integrate.\n` +
        afterLandSection(plan.afterLand),
    )
    return
  }

  const out = []
  out.push(`spec-env integrate: ${spec.folder}`)
  out.push('')
  out.push(`  base:      ${plan.base}`)
  out.push(`  branch:    ${plan.branch}`)
  out.push(`  worktree:  ${spec.worktreePath}`)
  out.push(...retargetLines(retarget), ...gapLines(config, gitReader(dir)))
  if (primarySwitch) out.push(`  primary:   on ${primarySwitch.from} — switched to ${base} before the land`)
  out.push(...reverifyLines(dir, spec, baseRef, spec.projectPath || spec.worktreePath))
  out.push(...foreign.warnings)
  out.push('')
  out.push('  run these (abort the rebase on conflict):')
  for (const cmd of plan.commands) out.push(`    ${cmd}`)
  process.stdout.write(out.join('\n') + '\n' + afterLandSection(plan.afterLand))
}

/**
 * Commits a land would bring in that are not this spec's own
 * (bug-up-forks-from-head). Two kinds of answer:
 *
 * - `inherited` REFUSES. The branch's oldest reflog entry is where it was
 *   created; when that commit is not on the base, everything between the base
 *   and it was there before the branch existed, so it is someone else's work.
 *   `owner` names the spec whose branch holds it, where one does.
 * - `warnings` only warn: a `Refs:` trailer naming another ticket, or a commit
 *   touching another spec's folder and not this one's. Both happen on purpose
 *   (a spec written part-way through another lands on the branch it was
 *   written on, `.claude/rules/commit-trailers.md`), so neither is proof.
 *
 * WHAT WOULD FOOL THIS, each routed to silence (negative-checks rule 4):
 *   * NO REFLOG — a branch fetched, or older than `gc.reflogExpire`. No
 *     creation point is read, and nothing is inherited.
 *   * A RESUMED BRANCH is created from its own remote image (`Created from
 *     origin/<branch>`), whose commits ARE its own. The message naming the
 *     branch itself is read as cannot-tell.
 *   * A ROLLED BASE — a spec forked from the previous release candidate lands
 *     on the newer one, and the old rc's commits are not foreign. Whatever
 *     `retarget.from` holds is subtracted.
 *   * A REAL REBASE rewrites the inherited commits' shas, so they no longer
 *     match the creation range and go unseen. That misses, never accuses.
 */
function foreignCommits(dir, config, spec, baseRef, retarget) {
  const none = { inherited: null, warnings: [] }
  if (spec.baseRef) return none // a hotfix forks from a tag and lands by tag
  const git = gitReader(dir)
  const log = git([
    'log', '--format=%H%x1f%h%x1f%s%x1f%(trailers:key=Refs,valueonly,separator=%x2c)',
    `${baseRef}..${spec.branch}`,
  ])
  if (!log) return none
  const commits = log.split('\n').filter(Boolean).map((line) => {
    const [sha, short, subject, refs] = line.split('\x1f')
    return { sha, short, subject, refs: (refs || '').split(',').map((r) => r.trim()).filter(Boolean) }
  })

  let inherited = null
  const reflog = git(['reflog', 'show', '--format=%H%x1f%gs', `refs/heads/${spec.branch}`])
  const created = reflog ? reflog.split('\n').filter(Boolean).pop() : null
  if (created) {
    const [from, how] = created.split('\x1f')
    const ownImage = how && how.includes(`/${spec.branch}`)
    const onBase = git(['merge-base', '--is-ancestor', from, baseRef]) !== null
    if (from && !ownImage && !onBase) {
      const exclude = retarget && retarget.from ? [`^${retarget.from}`] : []
      const before = git(['rev-list', `${baseRef}..${from}`, ...exclude])
      const set = new Set((before || '').split('\n').filter(Boolean))
      const hit = commits.filter((c) => set.has(c.sha))
      if (hit.length) {
        const base = baseRef.replace(new RegExp(`^${baseRemote(config)}/`), '')
        const holders = (git(['for-each-ref', '--contains', from, '--format=%(refname:short)', 'refs/heads']) || '')
          .split('\n').map((b) => b.trim()).filter((b) => b && b !== spec.branch && b !== base)
        const toSpec = branchToSpec(config.branch && config.branch.pattern)
        const ownerBranch = holders[0] || null
        inherited = {
          from,
          commits: hit.reverse(),
          ownerBranch,
          owner: ownerBranch ? toSpec(ownerBranch) || ownerBranch : null,
        }
      }
    }
  }

  // The warnings read only what the refusal did not already name.
  const named = new Set(inherited ? inherited.commits.map((c) => c.sha) : [])
  const rest = commits.filter((c) => !named.has(c.sha))
  const warnings = []
  const ticket = spec.path ? readTicket(safeRead(path.join(spec.path, '00-overview.md'))) : null
  if (ticket) {
    for (const c of rest) {
      const others = c.refs.filter((r) => r !== ticket.id)
      if (others.length) {
        warnings.push(`  warning:   ${c.short} ${c.subject} — Refs: ${others.join(', ')}, not this spec's ${ticket.id}`)
      }
    }
  }
  const files = git(['log', '--name-only', '--format=%x1e%H', `${baseRef}..${spec.branch}`])
  const touched = new Map()
  for (const chunk of (files || '').split('\x1e').filter(Boolean)) {
    const [sha, ...paths] = chunk.split('\n').map((l) => l.trim()).filter(Boolean)
    touched.set(sha, paths)
  }
  for (const c of rest) {
    const folders = new Set()
    for (const p of touched.get(c.sha) || []) {
      const rel = fromRepoPath(p, prefixOf(config))
      const m = rel === null ? null : matchSpecPath(rel, rootsOf(config))
      if (m && m.rest) folders.add(m.name)
    }
    if (folders.size && !folders.has(spec.folder)) {
      warnings.push(`  warning:   ${c.short} ${c.subject} — touches ${[...folders].join(', ')}, not ${spec.folder}`)
    }
  }
  return { inherited, warnings }
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

// What this land's rebase will bring in that the spec's BUILT phases waited
// on (spec feat-epics, Decision 9) — each listed phase was built without its
// dependency underneath, so the landing skill runs the tests after the rebase
// and before the fast-forward. Read off the fork point and the base by git,
// against the spec's own copy in `tree`. Silent when nothing arrives, which is
// every spec with no `Waits on:` at all.
function reverifyLines(dir, spec, baseRef, tree) {
  const own = worktreeOverview(tree, spec.folder)
  if (!own) return []
  const git = gitReader(dir)
  const read = (ref) => {
    const roots = ref ? rootsAtRef(git, ref) : null
    const listing = roots ? git(['ls-tree', '-r', '--name-only', ref, '--', ...rootDirs(roots)]) : null
    // An unreadable side reads as nothing at all, so every wait on it is a
    // cannot-tell — never a "met by this rebase" that nobody could check.
    return listing === null
      ? { index: new Map(), readFile: () => null }
      : { index: indexSpecTree(listing, roots), readFile: (p) => git(['show', `${ref}:${p}`]) }
  }
  const fork = git(['merge-base', baseRef, spec.branch])
  const { met, cannotTell } = waitsMetByRebase({
    overview: own.overview,
    phases: own.phases,
    before: read(fork),
    after: read(baseRef),
  })
  const what = (phase) => (phase === null ? 'start' : `phase ${phase}`)
  const lines = []
  if (met.length) {
    lines.push('  re-verify: this rebase brings in what built phases waited on — run the tests')
    lines.push('             after the rebase and before the fast-forward:')
    for (const { phase, wait } of met) lines.push(`    ${what(phase)} waited on ${wait.raw} — ${wait.why}`)
  }
  for (const { phase, wait } of cannotTell) {
    lines.push(`  re-verify: cannot tell for ${what(phase)} — ${wait.raw}: ${wait.why}`)
  }
  return lines
}

// The line a plan carries when the rc rolled while the spec was in flight. The
// rebase onto the newer rc is the land working, not a mistake — but it should
// never happen without the reader seeing it.
function retargetLines(retarget) {
  return retarget ? [`  retarget:  forked from ${retarget.from} · landing onto ${retarget.to}`] : []
}

// Said under `base:` when a gap pin chose it, so a land onto the fallback is
// never mistaken for a land onto a release branch. Nothing otherwise.
function gapLines(config, git) {
  const note = gapNote(config, git)
  return note ? [`  gap:       ${note}`] : []
}

// Is the primary checkout sitting on an older rolling-base match? Positive
// signal only: the branch it has out must itself match `baseBranchPattern`
// (locally or on the remote). Anything else — a live spec, a detached HEAD, no
// pattern — returns null and keeps the refusals that were already there.
function staleBaseCheckout(dir, config, branch, base) {
  const pattern = (config.baseBranchPattern || '').trim()
  if (!pattern || !branch || branch === base) return null
  const git = gitReader(dir)
  const remote = baseRemote(config)
  const local = git(['for-each-ref', '--format=%(refname:short)', `refs/heads/${pattern}`])
  const onMatch =
    (local || '').split('\n').map((l) => l.trim()).includes(branch) ||
    patternMatches(git, config).some((m) => m.name === branch)
  if (!onMatch) return null
  const status = git(['status', '--porcelain'])
  return {
    from: branch,
    // Unreadable reads as dirty: being wrong that way costs a refusal, the other
    // way switches a checkout holding work nobody could see.
    dirty: status === null || status.length > 0,
    create: git(['show-ref', '--verify', '--quiet', `refs/heads/${base}`]) === null,
    remote,
  }
}

// Subprocess runner for the host adapter (`env/host.js`): never throws, and a
// timeout bounds an `az`/`gh` call with no network — a hung lookup must not
// hang a teardown. Every failure shape becomes { ok: false }, which the adapter
// maps to cannot-tell.
function hostExec(file, args, opts = {}) {
  try {
    const stdout = execFileSync(file, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000,
      cwd: opts.cwd,
    }).toString()
    return { ok: true, stdout, stderr: '' }
  } catch (error) {
    return {
      ok: false,
      stdout: '',
      stderr: (error.stderr && error.stderr.toString()) || error.message || '',
    }
  }
}

// The host's answer about `branch`'s PR, from the tree's own remote URL.
// { state: merged|open|draft|none|cannot-tell, id, url } — cannot-tell on every
// failure, including a remote this clone does not have.
function hostPrFor(treePath, remote, branch) {
  const url = gitReader(treePath)(['config', '--get', `remote.${remote}.url`])
  return prFor(parseRemote(url), branch, hostExec, treePath)
}

// PR-mode integrate: plan rebase-onto-remote-base + consent-gated push + PR.
// The skill runs what is printed, exactly as the ff path; the difference is
// that nothing here moves the base branch — the host does, later.
function specEnvIntegratePr(dir, config, spec, base, flags, retarget = null) {
  const checkout = config.mode === 'checkout'
  const treePath = checkout ? dir : spec.worktreePath
  if (!checkout && !fs.existsSync(spec.worktreePath)) {
    process.stdout.write(
      `spec-env integrate: ${spec.folder} has no worktree — nothing to integrate.\n`,
    )
    return
  }
  const remote = (config.land && config.land.remote) || 'origin'
  const git = gitReader(treePath)
  const status = git(['status', '--porcelain'])
  const dirty = status !== null && status.length > 0
  // A branch already on the remote at this exact HEAD is the positive signal
  // that the operator published it — the consent the hold otherwise waits for.
  const headSha = git(['rev-parse', 'HEAD'])
  const lsRemote = git(['ls-remote', remote, `refs/heads/${spec.branch}`])
  const pushedAtHead = Boolean(headSha && lsRemote && lsRemote.split(/\s/)[0] === headSha)

  // The host's answer decides what the PR step says — `prPlanCommand` owns the
  // mapping (create · the-push-updates-it · flip-a-draft-ready · null for
  // cannot-tell, which keeps the planner's degraded placeholder). `--draft` is
  // the mid-spec form (/spec-pr before every phase is done): a draft cannot be
  // merged, so nothing downstream can close a ticket early. Plain integrate is
  // the landing verb, so a draft met without the flag is flipped ready.
  const draft = flags.draft === true
  const remoteInfo = parseRemote(git(['config', '--get', `remote.${remote}.url`]))
  const pr = remoteInfo.host ? hostPrFor(treePath, remote, spec.branch) : { state: 'cannot-tell', id: null, url: null }

  // Landed is asked two ways, and either positive answer is enough. Ancestry,
  // measured against the REMOTE image of base (local base may go stale in PR
  // mode), sees a fast-forward or merge commit; the host's merged-at-HEAD sees a
  // squash or rebase merge, which ancestry never can. null = the remote ref is
  // not here (never fetched): unknown, so the planner plans rather than
  // claiming landed — and /spec-complete reads that as not merged yet.
  const aheadRaw = git(['rev-list', '--count', `${remote}/${base}..HEAD`])
  const aheadOfRemoteBase = mergedAtHead(pr, headSha)
    ? false
    : aheadRaw === null ? null : Number(aheadRaw) > 0

  const plan = planIntegratePr(spec, config, {
    prCreateCommand: prPlanCommand(remoteInfo, pr, { branch: spec.branch, base, draft }),
    // The finish half (printed when the host has merged): catch local base up
    // in the primary checkout and run the deferred afterLand against the
    // branch's own range — remote image first, local base as the fallback
    // when the remote ref is not here.
    primaryPath: dir,
    changedFiles: aheadOfRemoteBase === false
      ? catchUpRange(git, base, `${remote}/${base}`)
      : landRange(git, `${remote}/${base}`, spec.branch) || landRange(git, base, spec.branch),
    worktreeState: { dirty },
    base,
    remote,
    treePath,
    aheadOfRemoteBase,
    pushedAtHead,
    push: flags.push === true,
    onBranch: checkout
      ? git(['rev-parse', '--abbrev-ref', 'HEAD']) === spec.branch
      : undefined,
  })

  if (plan.blocked) {
    process.stdout.write(`spec-env integrate: blocked — ${plan.reason}.\n`)
    return
  }
  if (plan.noop) {
    // Landed on the host — completion run 2. The deferred afterLand comes due
    // and local base wants catching up; the skill runs these, then its own
    // finalise (bucket move, teardown).
    const fout = [
      `spec-env integrate: ${spec.folder} already landed on ${remote}/${base} — ` +
        'finish what the merge deferred:',
    ]
    for (const cmd of plan.finish.commands) fout.push(`    ${cmd}`)
    process.stdout.write(fout.join('\n') + '\n' + afterLandSection(plan.finish.afterLand))
    return
  }

  const out = []
  out.push(`spec-env integrate: ${spec.folder} (pr${draft ? ', draft' : ''})`)
  out.push('')
  out.push(`  base:      ${remote}/${base}`)
  out.push(`  branch:    ${plan.branch}`)
  out.push(checkout ? `  checkout:  ${treePath}` : `  worktree:  ${treePath}`)
  out.push(...retargetLines(retarget), ...gapLines(config, gitReader(dir)))
  // Silent on cannot-tell: a line about a lookup that failed accuses nothing
  // and helps nobody — the placeholder in the commands already degrades.
  if (pr.state === 'none') out.push('  pr:        none yet')
  else if (pr.state !== 'cannot-tell') {
    out.push(`  pr:        ${pr.id ? `#${pr.id} ` : ''}${pr.state}${pr.url ? ` · ${pr.url}` : ''}`)
  }
  out.push('')
  out.push('  run these (abort the rebase on conflict):')
  for (const cmd of plan.commands) out.push(`    ${cmd}`)
  if (plan.push.via === 'hold') {
    out.push('')
    out.push('  then, to publish the branch and open the PR — with your consent')
    out.push('  (or re-run with --push to plan it all as one list):')
    for (const cmd of plan.holdCommands) out.push(`    ${cmd}`)
  }
  if (Array.isArray(config.afterLand) && config.afterLand.length) {
    out.push('')
    out.push('  after-land commands are deferred: base moves when the host merges,')
    out.push('  and the completion run that follows the merge plans them.')
  }
  process.stdout.write(out.join('\n') + '\n')
}

// The authoring land under `land.specDocs: "branch"`: publish the spec's branch,
// consent-gated, and touch nothing else. /spec runs what is printed.
function specEnvIntegrateDocs(dir, config, spec, flags) {
  const checkout = config.mode === 'checkout'
  const treePath = checkout ? dir : spec.worktreePath
  if (!checkout && !fs.existsSync(spec.worktreePath)) {
    process.stdout.write(`spec-env integrate: ${spec.folder} has no worktree — nothing to publish.\n`)
    return
  }
  const remote = (config.land && config.land.remote) || 'origin'
  const git = gitReader(treePath)
  const status = git(['status', '--porcelain'])
  const remoteConfigured = git(['remote', 'get-url', remote]) !== null
  const headSha = git(['rev-parse', 'HEAD'])
  const lsRemote = remoteConfigured ? git(['ls-remote', remote, `refs/heads/${spec.branch}`]) : null
  const plan = planIntegrateDocs(spec, config, {
    worktreeState: { dirty: status !== null && status.length > 0 },
    remote,
    treePath,
    remoteConfigured,
    pushedAtHead: Boolean(headSha && lsRemote && lsRemote.split(/\s/)[0] === headSha),
    push: flags.push === true,
  })

  if (plan.blocked) {
    process.stdout.write(`spec-env integrate: blocked — ${plan.reason}.\n`)
    return
  }
  const out = [`spec-env integrate: ${spec.folder} (spec docs ride the branch)`, '']
  out.push('  lane:      branch — land.specDocs; the base branch is not touched')
  out.push(`  branch:    ${plan.branch}`)
  out.push(checkout ? `  checkout:  ${treePath}` : `  worktree:  ${treePath}`)
  if (plan.noRemote) {
    out.push(`  remote:    no "${remote}" configured — the branch stays local`)
  } else if (plan.push.via === 'remote') {
    out.push(`  pushed:    already on ${remote} at HEAD — nothing to run`)
  } else if (plan.push.via === 'push') {
    out.push('')
    out.push('  run these:')
    for (const cmd of plan.commands) out.push(`    ${cmd}`)
  } else {
    out.push('')
    out.push('  then, to publish the branch — with your consent')
    out.push('  (or re-run with --push to plan it as one list):')
    for (const cmd of plan.holdCommands) out.push(`    ${cmd}`)
  }
  process.stdout.write(out.join('\n') + '\n')
}

// `spec-env disposition [<spec>] [--json]` — enumerate the loose ends a
// completion must dispose before a PR goes ready: unticked tasks, phase-index
// rows not ✅ or ➖, surfaced follow-ups. Information only — it never refuses and
// nothing gates on it; /spec-complete's PR-mode guard is the consumer, and the
// deciding (tick · spin off · drop) is the operator's there.
/**
 * `spec-env handoff <spec> [--json]` — what handing this spec to someone else
 * needs: its branch published, and a note for the ticket saying where the work
 * is. A planner, like `integrate`: it prints the push and runs nothing, because
 * a push is outward-facing and the skill asks before running it. The note is
 * written under `.spec-env/handoff/` (gitignored) for `spec-sync comment` to
 * post. Refusals exit 0 — `--json` carries `blocked`, and the `/commit` offer
 * where uncommitted work is what stands in the way.
 */
function specEnvHandoff(dir, config, specArg, flags = {}) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  const worktree = Boolean(spec.worktreePath && fs.existsSync(spec.worktreePath))
  const wtGit = worktree ? gitReader(spec.worktreePath) : () => null
  const remote = baseRemote(config)
  const remoteConfigured = worktree && wtGit(['remote', 'get-url', remote]) !== null
  const lsRemote = remoteConfigured ? wtGit(['ls-remote', '--heads', remote, `refs/heads/${spec.branch}`]) : null
  let phases = []
  if (worktree) {
    for (const folder of folderRels(rootsOf(config), spec.folder).map((rel) => path.join(spec.projectPath, ...rel.split('/')))) {
      if (!fs.existsSync(path.join(folder, '00-overview.md'))) continue
      phases = fs
        .readdirSync(folder)
        .filter((f) => /^(?!00-)\d{2}-.*\.md$/.test(f))
        .sort()
        .map((f) => ({ file: f, content: fs.readFileSync(path.join(folder, f), 'utf-8') }))
      break
    }
  }
  const plan = planHandoff({
    spec: { folder: spec.folder, branch: spec.branch, worktreePath: spec.worktreePath },
    worktree,
    dirtyPaths: worktree ? dirtyPaths(wtGit) : [],
    remote,
    remoteConfigured,
    headSha: worktree ? wtGit(['rev-parse', 'HEAD']) : null,
    remoteSha: lsRemote === null ? null : lsRemote.split(/\s+/)[0] || '',
    phases,
  })

  let notePath = null
  if (!plan.blocked) {
    notePath = path.join(dir, '.spec-env', 'handoff', `${spec.folder}.md`)
    fs.mkdirSync(path.dirname(notePath), { recursive: true })
    fs.writeFileSync(notePath, plan.note)
  }
  if (flags.json) {
    const { note, ...rest } = plan
    process.stdout.write(JSON.stringify({ spec: spec.folder, ...rest, ...(notePath ? { notePath } : {}) }, null, 2) + '\n')
    return
  }
  if (plan.blocked) {
    const out = [`spec-env handoff: ${spec.folder} — blocked: ${plan.reason}`]
    if (plan.offer) out.push(`  way out:   ${plan.offer.command} — ${plan.offer.label}`)
    process.stdout.write(out.join('\n') + '\n')
    return
  }
  const where = plan.published
    ? 'already published at HEAD'
    : plan.remoteUnknown
      ? `could not ask ${remote} — push to be sure`
      : `not published at HEAD`
  const out = [
    `spec-env handoff: ${spec.folder}`,
    `  branch:    ${plan.branch} @ ${plan.sha}  (${plan.progress.total ? `${plan.progress.done} of ${plan.progress.total} phases done` : 'no phase files'})`,
    `  remote:    ${remote} — ${where}`,
    `  note:      ${notePath}  (post it: spec-sync comment ${spec.folder} --file <note>)`,
  ]
  if (plan.commands.length) {
    out.push('', '  push it, once the operator agrees:')
    for (const c of plan.commands) out.push(`    ${c}`)
  }
  process.stdout.write(out.join('\n') + '\n')
}

async function specEnvDisposition(dir, config, specArg, flags = {}) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  const tree = spec.projectPath && fs.existsSync(spec.projectPath) ? spec.projectPath : dir
  let folder = null
  outer: for (const root of rootsOf(config)) {
    for (const bucket of ['in-progress', 'backlog', 'complete', 'cancelled']) {
      const p = path.join(tree, ...root.dir.split('/'), bucket, spec.folder)
      if (fs.existsSync(path.join(p, '00-overview.md'))) {
        folder = p
        break outer
      }
    }
  }
  if (!folder) {
    // A specless (/no-spec) branch, or a legacy bare-file spec: nothing to
    // enumerate is a clean answer, not an error.
    const msg = `spec-env disposition: ${spec.folder} — no spec documents found; nothing to enumerate.`
    process.stdout.write(
      flags.json
        ? JSON.stringify({ spec: spec.folder, tasks: [], phases: [], followUps: [], findings: [], notes: [], reviewerProblems: [], clean: true }, null, 2) + '\n'
        : msg + '\n',
    )
    return
  }
  const overview = fs.readFileSync(path.join(folder, '00-overview.md'), 'utf-8')
  const phases = fs
    .readdirSync(folder)
    .filter((f) => /^(?!00-)\d{2}-.*\.md$/.test(f))
    .sort()
    .map((f) => ({ file: f, content: fs.readFileSync(path.join(folder, f), 'utf-8') }))

  // THE REVIEWERS, only when asked. `reviewersSaid` is one line about the
  // whole run: why nothing ran, or that a cached run was reused. A project
  // with none configured is told so and accused of nothing.
  let reviewers = null
  let reviewersSaid = null
  if (flags.reviewers) {
    const ran = await branchReviewerChecks(dir, config, spec)
    if (ran.skipped) reviewersSaid = ran.skipped
    else {
      reviewers = { checks: ran.checks, outcomes: ran.outcomes }
      if (ran.cached) reviewersSaid = 'reviewers: reused the findings for this exact branch diff'
    }
  }

  const d = collectDisposition({ overview, phases, reviewers })
  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: spec.folder, ...d, ...(reviewersSaid ? { reviewersSaid } : {}) }, null, 2) + '\n')
    return
  }
  const said = reviewersSaid ? `  ${reviewersSaid}\n` : ''
  if (d.clean) {
    process.stdout.write(
      `spec-env disposition: ${spec.folder} — clean (no unticked tasks, no open phases, no surfaced follow-ups` +
        `${reviewers ? ', no open reviewer findings' : ''}).\n` +
        said +
        notesBlock(d.notes),
    )
    return
  }
  const out = [`spec-env disposition: ${spec.folder}`]
  if (d.tasks.length) {
    out.push(`  unticked tasks (${d.tasks.length}):`)
    for (const t of d.tasks) out.push(`    ${t.file}:${t.line}  ${t.text}`)
  }
  if (d.phases.length) {
    out.push(`  phases not ✅ or ➖ (${d.phases.length}):`)
    for (const p of d.phases) out.push(`    ${p.n}  ${p.title} — ${p.status}`)
  }
  if (d.followUps.length) {
    out.push(`  follow-ups surfaced (${d.followUps.length}):`)
    for (const f of d.followUps) out.push(`    ${f.text}`)
  }
  if (d.findings.length) {
    out.push(`  open reviewer findings (${d.findings.length}):`)
    for (const f of d.findings) out.push(`    ${f.id}  ${f.source || 'reviewer'} · ${f.file || '(no file)'}${f.line != null ? `:${f.line}` : ''}  ${f.note}`)
  }
  if (d.reviewerProblems.length) {
    out.push(`  reviewers that did not run (${d.reviewerProblems.length}):`)
    for (const r of d.reviewerProblems) out.push(`    ${r.name || 'reviewer'} — ${r.state}${r.detail ? `: ${r.detail}` : ''}`)
  }
  if (reviewersSaid) out.push(`  ${reviewersSaid}`)
  out.push('  dispose each before the PR goes ready: tick with evidence · spin off a ticket · drop with a reason.')
  if (d.findings.length) out.push('  record a finding\'s disposal in the Changelog: `Finding disposed: <id> — <how>`.')
  process.stdout.write(out.join('\n') + '\n' + notesBlock(d.notes))
}

// `confirm` findings: listed for the reader, never counted.
function notesBlock(notes) {
  if (!notes || !notes.length) return ''
  const out = [`  reviewer notes, nothing to dispose (${notes.length}):`]
  for (const n of notes) out.push(`    ${n.source || 'reviewer'} · ${n.file || '(no file)'}${n.line != null ? `:${n.line}` : ''}  ${n.note}`)
  return out.join('\n') + '\n'
}

/**
 * The configured reviewers' checks for a spec's whole branch, as the `--final`
 * page would show them, through the same cache. Returns `{ checks, outcomes,
 * cached }`, or `{ skipped: <one line> }` when nothing could run.
 *
 * Cannot-tell is always `skipped`, never an empty result: no worktree or no
 * merge-base means no diff was read, and an empty checks list would say the
 * branch was reviewed and found clean.
 */
async function branchReviewerChecks(dir, config, spec) {
  if (!(config.review.reviewers || []).length) {
    return { skipped: 'reviewers: none configured (review.reviewers) — nothing reviewed, nothing blocks' }
  }
  if (!spec.worktreePath || !fs.existsSync(spec.worktreePath)) {
    return { skipped: `reviewers: not run — ${spec.folder} has no worktree to review` }
  }
  const git = rawGitReader(spec.worktreePath)
  const trimmed = gitReader(spec.worktreePath)
  const base = spec.baseRef || preferRemoteBase(config, resolveBaseBranch(config, trimmed), trimmed)
  const mergeBase = trimmed(['merge-base', base, 'HEAD'])
  if (!mergeBase) {
    return { skipped: `reviewers: not run — no merge-base between ${base} and ${spec.branch}` }
  }
  const now = new Date().toISOString()
  const data = collectReview({ spec, git, mode: 'branch', ref: mergeBase, base, now, buttons: 'final', project: projectName(config) })
  return cachedReviewerRun(config, {
    out: reviewOutPath(dir, spec.folder),
    specFolder: spec.folder,
    files: data.files,
    worktree: spec.worktreePath,
    base,
    scope: 'branch',
    now,
    specDir: spec.path || null,
  })
}

// The files a land brings into the base branch: `base...branch`, merge-base to
// the branch tip. Read before the rebase runs, so it is the branch's own
// changes — `base..branch` would also list what the base gained meanwhile and
// over-match. A diff git would not answer is null: unknown, never empty.
function landRange(git, base, branch) {
  const out = git(['diff', '--name-only', `${base}...${branch}`])
  if (out === null) return null
  return out.split('\n').map((l) => l.trim()).filter(Boolean)
}

// The range of a PR-mode finish: what local base gains by catching up with the
// remote image the host merged into. The branch's own range cannot answer once
// it has landed — it is inside `<remote>/<base>`, so `<remote>/<base>...branch`
// is empty, and an empty known range skipped every conditional entry
// (bug-pr-afterland-range).
//
// WHAT WOULD FOOL IT: a base already caught up by hand (`git pull`), which
// leaves nothing between the two refs while the afterLand those files wanted
// never ran. Empty therefore reads as unknown, which runs the conditional
// entries (`.claude/rules/negative-checks.md` rule 4).
function catchUpRange(git, base, remoteBase) {
  const range = landRange(git, base, remoteBase)
  return range && range.length ? range : null
}

// The `afterLand` commands, as a section printed after a land plan — or after
// integrate's already-landed line. Empty string when none apply, so a project
// without the key sees exactly the output it always has, and one of plain
// strings sees exactly what it saw before entries could be conditional.
function afterLandSection(afterLand) {
  if (!afterLand || !afterLand.entries || afterLand.entries.length === 0) return ''
  const entries = afterLand.entries
  const ran = entries.filter((e) => e.decision !== 'skipped')
  const skipped = entries.filter((e) => e.decision === 'skipped')
  const width = Math.max(...entries.map((e) => e.run.length))
  const out = ['']
  if (ran.length) {
    out.push(`  then, in the primary checkout (${afterLand.cwd}), run (stop at the first failure):`)
    for (const e of ran) {
      // The reason is a shell COMMENT, not prose after a dash: these lines are
      // run as printed, and `cmd — path changed` would hand the command two
      // stray arguments.
      if (e.decision === 'matched') out.push(`    ${e.run.padEnd(width)}   # ${e.matched} changed`)
      else if (e.decision === 'unknown') out.push(`    ${e.run.padEnd(width)}   # range unknown`)
      else out.push(`    ${e.run}`)
    }
  } else {
    out.push(`  after-land, in the primary checkout (${afterLand.cwd}): nothing to run.`)
  }
  if (ran.some((e) => e.decision === 'unknown')) {
    out.push("  the land's changed files are unknown here, so the conditional entries run.")
  }
  if (skipped.length) {
    out.push('  skipped (nothing in the land matched):')
    for (const e of skipped) out.push(`    ${e.run.padEnd(width)}   # when ${e.when.join(', ')}`)
  }
  return out.join('\n') + '\n'
}

// Land a hotfix: release the branch (the project's `hotfix.releaseWith`, else
// the built-in tagger), cherry-pick the fix onto any extra base tags (test/demo
// lines) and onto the base branch for the next release.
//
// THE ENGINE RUNS IT, the way `bootstrap` runs a worktree's steps. It used to
// print a plan for the skill to run, and a project's own release command broke
// that: the prod tag is only known once the command has said what it cut. So
// this probes git, plans (hotfix.js), runs (hotfixland.js), and records the
// release beside the review store the moment it is cut, so a land that stops
// later resumes without cutting a second one. `--plan` describes it and runs
// nothing. NEVER pushes — pushing the deploy tag is the operator's.
function hotfixRecordPath(dir, config, name) {
  return path.join(path.dirname(path.resolve(dir, config.registry)), 'hotfix', `${name}.json`)
}

function readHotfixRecord(dir, config, name) {
  try {
    return JSON.parse(fs.readFileSync(hotfixRecordPath(dir, config, name), 'utf8'))
  } catch {
    return null
  }
}

function writeHotfixRecord(dir, config, name, record) {
  const file = hotfixRecordPath(dir, config, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n')
}

/**
 * What `hotfix land` carries to the base branch, and how.
 *
 * The fix commits are `baseRef..branch` in order, minus the version commit a
 * recorded release left on the branch — it holds package.json, CHANGELOG and
 * RELEASES, and main's version line never moves on a hotfix. The carry is that
 * list minus whatever `git cherry` says the base branch already has, so a
 * re-run after a partial carry picks up where it stopped. A `git cherry` that
 * cannot answer excludes nothing: a duplicate then fails as an empty
 * cherry-pick, loudly, which is the safe direction to be wrong in.
 *
 * Where the base branch is decides the strategy: checked out and clean → in
 * place; checked out and dirty → refuse; not checked out → a throwaway worktree.
 */
function hotfixCarry(dir, spec, base, wtGit, released) {
  const version = released && released.versionCommit
  const listed = wtGit(['rev-list', '--reverse', `${spec.baseRef}..${spec.branch}`])
  const fixCommits = (listed ? listed.split('\n') : [])
    .map((x) => x.trim())
    .filter((sha) => sha && sha !== version)
  const git = gitReader(dir)
  const cherry = git(['cherry', base, spec.branch])
  const already = new Set(
    (cherry ? cherry.split('\n') : [])
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- '))
      .map((l) => l.slice(2).trim()),
  )
  const commits = fixCommits.filter((sha) => !already.has(sha))
  // What main gains from the whole fix, for afterLand's `when` — taken from
  // every fix commit rather than the remaining ones, so a carry resumed after a
  // partial run still sees what the earlier picks changed. A commit git would
  // not describe makes the range unknown (null), which runs the conditional
  // entries rather than skipping them.
  const files = carryFiles(wtGit, fixCommits)

  // Which checkout, if any, has the base branch checked out.
  const list = git(['worktree', 'list', '--porcelain']) || ''
  let where = null
  let current = null
  for (const line of list.split('\n')) {
    if (line.startsWith('worktree ')) current = line.slice('worktree '.length)
    else if (line === `branch refs/heads/${base}`) where = current
  }
  let carry
  if (where) {
    const st = gitReader(where)(['status', '--porcelain'])
    carry = { strategy: st ? 'dirty' : 'inplace', path: where, commits, files }
  } else {
    const tmpPath = path.join(path.dirname(spec.worktreePath), `${spec.slug}-carry-${base}`)
    carry = { strategy: 'worktree', path: dir, tmpPath, commits, files }
  }
  return { fixCommits, carry }
}

/**
 * The release that already holds this hotfix's fix, when another hotfix's land
 * cut it: two hotfixes from one tag, one rebased onto the other, and the top
 * one landed. `{ tag, fixCommits }`, or null.
 *
 * The fix commits are `baseRef..branch` minus the commits that touch only spec
 * documents — the completion committed after the other land is exactly such a
 * commit. Shipped means EVERY fix commit is in one release on the base's own
 * line (`shippedCandidates`), by ancestry or by patch (`missingOn`). No fix
 * commits at all is not "shipped": an empty set is contained in anything.
 *
 * WHAT WOULD FOOL IT: a tag on the line that holds the fix but never reached
 * prod — cut and abandoned, or a deploy that failed with nothing re-cut. The
 * land still asks the remote for the tag before carrying, and a fix added
 * after a failed deploy is a commit no tag holds, so it cuts again. A tag list,
 * prefix or commit git will not read routes to null, which cuts a release as
 * before (`.claude/rules/negative-checks.md` rule 4).
 */
function hotfixShipped(spec, wtGit, existingTags) {
  const candidates = shippedCandidates(spec.baseRef, existingTags)
  if (!candidates.length) return null
  const listed = wtGit(['rev-list', '--reverse', `${spec.baseRef}..${spec.branch}`])
  if (!listed) return null
  const shown = gitReader(spec.projectPath || spec.worktreePath)(['rev-parse', '--show-prefix'])
  if (shown === null) return null
  const prefix = shown.replace(/\/$/, '')
  let roots = [IMPLICIT_ROOT]
  try {
    roots = specRoots(spec.projectPath || spec.worktreePath)
  } catch {
    // malformed products.json: only specs/ counts as documents, as before
  }
  const isDoc = (rel) => rel.startsWith('specs/') || Boolean(matchSpecPath(rel, roots))
  const fixCommits = listed
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
    .filter((sha) => {
      const out = wtGit(['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
      const files = out ? out.split('\n').map((f) => f.trim()).filter(Boolean) : []
      // Unreadable or empty (a merge) counts as a fix: it must be contained.
      return !files.length || !files.every((f) => isDoc(fromRepoPath(f, prefix) || ''))
    })
  if (!fixCommits.length) return null
  const tag = candidates.find((t) => missingOn(wtGit, t, fixCommits).length === 0)
  return tag ? { tag, fixCommits } : null
}

function carryFiles(git, commits) {
  const files = new Set()
  for (const sha of commits) {
    const out = git(['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
    if (out === null) return null
    for (const line of out.split('\n')) if (line.trim()) files.add(line.trim())
  }
  return [...files]
}

// `hotfix finish`: tear a landed hotfix down once its deploy is out. The guards
// live in `planHotfixFinish`; this gathers the facts, refuses from inside the
// worktree it is about to remove, and runs the two git commands itself.
function hotfixFinish(dir, config, specArg, flags) {
  const json = flags.json === true
  const say = (line) => process.stdout.write(line + '\n')
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  const refuse = (reasons) => {
    if (json) say(JSON.stringify({ ok: false, spec: spec.folder, refused: reasons }, null, 2))
    else {
      say(`spec-env hotfix finish: ${spec.folder} — refused, nothing removed:`)
      for (const r of reasons) say(`  - ${r}`)
    }
    process.exitCode = 1
  }
  if (spec.type !== 'hotfix') {
    refuse([`${spec.folder} is not a hotfix — \`spec-env down\` tears it down`])
    return
  }
  if (!fs.existsSync(spec.worktreePath)) {
    if (json) say(JSON.stringify({ ok: true, spec: spec.folder, noop: true }, null, 2))
    else say(`spec-env hotfix finish: ${spec.folder} has no worktree — nothing to do.`)
    return
  }
  // Removing the tree a shell is standing in succeeds, and then every command
  // after it fails with "Unable to read current working directory".
  const cwd = process.cwd()
  const inside = (() => {
    try {
      const rel = path.relative(fs.realpathSync.native(spec.worktreePath), fs.realpathSync.native(cwd))
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
    } catch {
      return false
    }
  })()
  if (inside) {
    refuse([`this shell is inside the worktree — \`cd ${shellPath(dir)}\` first, then re-run`])
    return
  }

  if (spec.baseVersion && spec.baseVersion.kind === 'branch') {
    hotfixFinishBranch(dir, config, spec, { say, refuse, json })
    return
  }

  const wtGit = gitReader(spec.worktreePath)
  const status = wtGit(['status', '--porcelain'])
  const head = wtGit(['rev-parse', 'HEAD'])
  const remote = 'origin'
  // `ls-remote` exits 0 with nothing on stdout when the branch is absent, and
  // non-zero when the remote cannot be asked — two different answers.
  const lsRemote = wtGit(['ls-remote', '--heads', remote, `refs/heads/${spec.branch}`])
  const remoteHead = lsRemote === null ? undefined : lsRemote ? lsRemote.split(/\s+/)[0] : null
  const registry = readRegistry(dir, config)
  const tagsAtHead = (wtGit(['tag', '--points-at', 'HEAD']) || '').split('\n').filter(Boolean)
  // No release at HEAD: the fix may have shipped in another hotfix's release.
  // That stands in for the tag only once the release is on the remote and the
  // base has every commit of the branch, so deleting it loses nothing.
  let shipped = null
  if (!tagsAtHead.length && config.hotfix.cherryPickMain !== false) {
    const tagList = wtGit(['tag', '--list'])
    const found = hotfixShipped(spec, wtGit, tagList === null ? null : tagList.split('\n').map((t) => t.trim()).filter(Boolean))
    if (found) {
      const onRemote = wtGit(['ls-remote', '--tags', remote, `refs/tags/${found.tag}`])
      const git = gitReader(dir)
      const base = resolveBaseBranch(config, git)
      const all = (wtGit(['rev-list', `${spec.baseRef}..HEAD`]) || '').split('\n').map((x) => x.trim()).filter(Boolean)
      const refs = [base, `${remote}/${base}`].filter((r) => git(['rev-parse', '--verify', '--quiet', r]) !== null)
      shipped = {
        tag: found.tag,
        onRemote: onRemote === null ? undefined : Boolean(onRemote),
        base,
        carried: all.length > 0 && refs.some((r) => missingOn(git, r, all).length === 0),
      }
    }
  }
  const plan = planHotfixFinish(spec, {
    dirty: status === null || status.length > 0,
    tagsAtHead,
    shipped,
    head,
    remoteHead,
    remote,
    mainRepoPath: dir,
    hasSlot: Object.prototype.hasOwnProperty.call(registry.slots, spec.folder),
  })
  if (plan.blocked) {
    refuse(plan.reasons)
    return
  }
  const git = gitReader(dir)
  for (const argv of plan.argvs) {
    if (git(argv) === null) {
      refuse([`git ${argv.join(' ')} failed — nothing after it ran`])
      return
    }
  }
  fs.rmSync(hotfixRecordPath(dir, config, spec.folder), { force: true })
  if (json) {
    say(JSON.stringify({ ok: true, spec: spec.folder, releaseTag: plan.releaseTag, removed: spec.worktreePath, branchDeleted: spec.branch }, null, 2))
    return
  }
  say(`spec-env hotfix finish: ${spec.folder}`)
  say('')
  say(`  release:   ${plan.releaseTag} (on ${remote}${plan.shipped ? `; ${spec.branch} carried to ${shipped.base}` : ` with ${spec.branch}`})`)
  say(`  removed:   ${spec.worktreePath}`)
  say(`  deleted:   ${spec.branch} (local; ${remote} keeps it)`)
}

// `hotfix finish` for a branch-based hotfix: the land and the carry, each
// asked of git first and of the host only where git cannot answer (a squash
// merge leaves nothing ancestry can see).
function hotfixFinishBranch(dir, config, spec, { say, refuse, json }) {
  const remote = baseRemote(config)
  const releaseBranch = spec.baseVersion.branch
  const releaseRef = `${remote}/${releaseBranch}`
  const wtGit = gitReader(spec.worktreePath)
  const git = gitReader(dir)
  try {
    execFileSync('git', ['-C', dir, 'fetch', remote, releaseBranch], { stdio: 'ignore' })
  } catch {}
  const status = wtGit(['status', '--porcelain'])
  const record = readHotfixRecord(dir, config, spec.folder) || {}
  const fixCommits = Array.isArray(record.fixCommits) ? record.fixCommits : null

  // Landed: HEAD on the release branch, or every fix commit's patch there, or
  // the host saying the PR merged. Only a host that cannot answer is cannot-tell.
  let landed = wtGit(['merge-base', '--is-ancestor', 'HEAD', releaseRef]) !== null
  if (!landed && fixCommits) landed = missingOn(git, releaseRef, fixCommits).length === 0
  if (!landed) {
    const pr = hostPrFor(spec.worktreePath, remote, spec.branch)
    landed = pr.state === 'merged' ? true : pr.state === 'cannot-tell' ? undefined : false
  }

  process.stdout.write(fetchNote('hotfix finish', config, fetchForPattern(dir, config)))
  const base = resolveBaseBranch(config, git)
  let carried
  if (config.hotfix.cherryPickMain === false || base === releaseBranch) carried = 'not-needed'
  else if (!fixCommits) carried = undefined
  else {
    try {
      execFileSync('git', ['-C', dir, 'fetch', remote, base], { stdio: 'ignore' })
    } catch {}
    const refs = [`${remote}/${base}`, base].filter((r) => git(['rev-parse', '--verify', '--quiet', r]) !== null)
    carried = refs.some((r) => missingOn(git, r, fixCommits).length === 0)
    if (!carried) {
      const pr = hostPrFor(dir, remote, `carry/${spec.slug}`)
      if (pr.state === 'merged') carried = true
    }
  }

  const registry = readRegistry(dir, config)
  const plan = planBranchHotfixFinish(spec, {
    dirty: status === null || status.length > 0,
    landed,
    carried,
    releaseBranch,
    base,
    mainRepoPath: dir,
    hasSlot: Object.prototype.hasOwnProperty.call(registry.slots, spec.folder),
  })
  if (plan.blocked) {
    refuse(plan.reasons)
    return
  }
  for (const argv of plan.argvs) {
    if (git(argv) === null) {
      refuse([`git ${argv.join(' ')} failed — nothing after it ran`])
      return
    }
  }
  fs.rmSync(hotfixRecordPath(dir, config, spec.folder), { force: true })
  if (json) {
    say(JSON.stringify({ ok: true, spec: spec.folder, landedOn: releaseBranch, carriedTo: carried === 'not-needed' ? null : base, removed: spec.worktreePath, branchDeleted: spec.branch }, null, 2))
    return
  }
  say(`spec-env hotfix finish: ${spec.folder}`)
  say('')
  say(`  landed:    on ${releaseRef}`)
  say(`  carried:   ${carried === 'not-needed' ? 'nothing to carry' : `to ${base}`}`)
  say(`  removed:   ${spec.worktreePath}`)
  say(`  deleted:   ${spec.branch}`)
}

function specEnvHotfix(dir, config, positional, flags) {
  const action = positional[0]
  const specArg = positional[1]
  const json = flags.json === true
  const say = (line) => process.stdout.write(line + '\n')
  const refuse = (msg, extra = {}) => {
    if (json) say(JSON.stringify({ ok: false, refused: msg, ...extra }, null, 2))
    else say(`spec-env hotfix land: ${msg}`)
    process.exitCode = 1
  }
  // The action must be named; the spec may be omitted (resolved from the registry).
  if (action === 'finish') {
    hotfixFinish(dir, config, specArg, flags)
    return
  }
  if (action !== 'land') {
    // Bare is a question about the verb; a word it does not know is a mistake.
    if (action) {
      process.stderr.write(`spec-env hotfix: unknown action "${action}" — one of land, finish.\n`)
      process.exitCode = 1
    }
    process.stdout.write(
      'Usage: skitterspec spec-env hotfix land [spec] [--push] [--plan] [--json] [--also <tag>]...\n' +
        '       skitterspec spec-env hotfix finish [spec] [--json]\n',
    )
    return
  }

  // A hotfix may be authored entirely on its branch, so fall back to its worktree.
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  if (spec.type !== 'hotfix') {
    refuse(`${spec.folder} is not a hotfix — needs Type: Hotfix / a hotfix- prefix.`)
    return
  }
  if (!fs.existsSync(spec.worktreePath)) {
    refuse(`${spec.folder} has no worktree — nothing to land.`)
    return
  }
  // A release BRANCH rather than a tag: the fix lands on it by `land.strategy`.
  // Decided by the spec's own header, so a hotfix cut before the project set
  // `hotfix.releaseBranch` keeps landing the way it was cut.
  if (spec.baseVersion && spec.baseVersion.kind === 'branch') {
    hotfixLandBranch(dir, config, spec, flags, { say, refuse, json })
    return
  }

  const base = resolveBaseBranch(config, gitReader(dir))
  const wtGit = gitReader(spec.worktreePath)
  const status = wtGit(['status', '--porcelain'])
  const dirty = status !== null && status.length > 0
  const ahead = wtGit(['rev-list', '--count', `${spec.baseRef}..HEAD`])
  const aheadOfBase = ahead !== null && Number(ahead) > 0
  const tagList = wtGit(['tag', '--list'])
  const existingTags = tagList ? tagList.split('\n').map((s) => s.trim()).filter(Boolean) : []

  // A release cut on an earlier run counts only while HEAD still carries its
  // tag — the positive signal that nothing has been committed since. A fix
  // added after a failed deploy moves HEAD, and the next run cuts a new one.
  const record = readHotfixRecord(dir, config, spec.folder)
  const atHead = (wtGit(['tag', '--points-at', 'HEAD']) || '').split('\n').map((s) => s.trim())
  const released = record && record.tag && atHead.includes(record.tag) ? record : null
  // No release of its own, but its fix may have shipped in another hotfix's.
  const shipped = released ? null : hotfixShipped(spec, wtGit, tagList === null ? null : existingTags)
  // Already published? Asked of the remote itself, for the one tag that could
  // be there. Only a non-empty answer counts: an unreachable remote is "cannot
  // tell", and cannot-tell holds rather than carrying a fix whose deploy tag
  // may not be public (`.claude/rules/negative-checks.md` rule 4).
  const remote = 'origin'
  const publishing = released || shipped
  const pushed =
    publishing !== null &&
    Boolean(wtGit(['ls-remote', '--tags', remote, `refs/tags/${publishing.tag}`]))

  const carry = hotfixCarry(dir, spec, base, wtGit, released)

  // Extra targets: --also flags first, then any config defaults; drop blanks, the
  // base tag itself, and duplicates.
  const seen = new Set()
  const extraTargets = [...(flags.also || []), ...(config.hotfix.targets || [])].filter((t) => {
    if (!t || t === spec.baseRef || seen.has(t)) return false
    seen.add(t)
    return true
  })

  let plan
  try {
    plan = planHotfixLand(spec, config, {
      // A recorded release leaves HEAD tagged and the tree clean; neither
      // `dirty` nor `aheadOfBase` changes because of it.
      worktreeState: { dirty },
      aheadOfBase,
      fixRange: `${spec.baseRef}..${spec.branch}`,
      mainRepoPath: dir,
      base,
      extraTargets,
      existingTags,
      released,
      shipped,
      push: flags.push === true,
      pushed,
      remote,
      fixCommits: carry.fixCommits,
      carry: carry.carry,
    })
  } catch (error) {
    refuse(`${error.message}.`)
    return
  }

  if (plan.blocked) {
    refuse(`blocked — ${plan.reason}.`)
    return
  }
  if (plan.noop) {
    if (json) say(JSON.stringify({ ok: true, noop: true, reason: plan.reason }, null, 2))
    else say(`spec-env hotfix land: ${plan.reason}.`)
    return
  }

  const header = () => {
    say(`spec-env hotfix land: ${spec.folder}${flags.plan ? ' (plan — nothing run)' : ''}`)
    say('')
    say(`  base tag:  ${spec.baseRef}`)
    say(`  branch:    ${spec.branch}`)
  }

  if (flags.plan) {
    if (json) {
      say(JSON.stringify({ spec: spec.folder, planned: true, steps: plan.steps }, null, 2))
      return
    }
    header()
    say('')
    plan.steps.forEach((st, i) => say(`  ${i + 1}. ${describeHotfixStep(st)}`))
    return
  }

  if (!json) {
    header()
    say('')
  }
  const result = runHotfixLand(plan.steps, {
    write: json ? () => {} : (line) => say(`  ${line}`),
    childStdout: json ? process.stderr : 'inherit',
    record: (release) =>
      writeHotfixRecord(dir, config, spec.folder, { ...release, at: new Date().toISOString() }),
  })
  const tag = result.release ? result.release.tag : null

  if (json) {
    say(
      JSON.stringify(
        {
          spec: spec.folder,
          planned: false,
          ok: result.ok,
          held: result.held === true,
          failedAt: result.failedAt,
          release: result.release,
          steps: result.results.map((r) => ({ ...r.step, outcome: r.outcome, line: r.line })),
          remaining: plan.steps.slice(result.results.length),
        },
        null,
        2,
      ),
    )
  } else if (result.held) {
    // Stopped for want of consent. Both ways on are named: the engine pushes
    // on `--push`, or a push run by hand is found on the remote next time.
    say('')
    say(`  prod tag:  ${tag}  (cut locally — not pushed, nothing carried yet)`)
    say(`  to deploy, push the branch, then the tag — re-run with --push, or run:`)
    say(`    git -C ${shellPath(spec.worktreePath)} push ${remote} ${spec.branch}`)
    say(`    git -C ${shellPath(spec.worktreePath)} push ${remote} ${tag}`)
    say(`  then re-run \`skitterspec spec-env hotfix land ${spec.folder}\` to carry the fix.`)
  } else if (result.ok) {
    say('')
    say(`  prod tag:  ${tag}  (pushed to ${remote})`)
    // Only a carry that moved the base branch leaves anything to catch up on.
    if (result.carried) process.stdout.write(afterLandSection(plan.afterLand))
  } else {
    const failed = result.results[result.results.length - 1]
    process.stderr.write(`  ${failed.line}\n`)
    say(
      `spec-env hotfix land: stopped at step ${result.failedAt} of ${plan.steps.length} ` +
        `(${describeHotfixStep(failed.step)}) — nothing after it ran.`,
    )
    if (tag) say(`  ${tag} was cut and is recorded — a re-run carries on from it.`)
  }
  if (!result.ok) process.exitCode = 1
}

// The fix commits of a branch-based hotfix, and which of them `ref` already
// has. The list is taken BEFORE the land — `<release>..HEAD`, the hotfix's own
// commits — and recorded, because once the land has happened that range is
// empty and nothing else in the history says which commits were the fix.
// A recorded list wins on every later run.
function branchFixCommits(dir, config, spec, wtGit, releaseRef) {
  const record = readHotfixRecord(dir, config, spec.folder) || {}
  if (Array.isArray(record.fixCommits) && record.fixCommits.length) return record.fixCommits
  const own = wtGit(['rev-list', '--reverse', '--no-merges', `${releaseRef}..HEAD`])
  const commits = (own ? own.split('\n') : []).map((x) => x.trim()).filter(Boolean)
  if (commits.length) writeHotfixRecord(dir, config, spec.folder, { ...record, fixCommits: commits })
  return commits.length ? commits : null
}

// Which of `commits` `ref` does not have yet, by patch rather than by sha — a
// cherry-pick or a squash merge is the same change under another sha. `git
// cherry` prints `+ <sha>` for a change `ref` lacks, `- <sha>` for one it has
// under another sha, and NOTHING when the commit itself is already in `ref`. A
// commit git will not compare stays in the list: it then fails as an empty
// pick, loudly, which is the safe direction to be wrong in.
function missingOn(git, ref, commits) {
  return commits.filter((sha) => {
    const out = git(['cherry', ref, sha, `${sha}^`])
    return out === null || out.split('\n').some((l) => l.trim().startsWith('+'))
  })
}

// How a branch-based hotfix's carry would run now, or null for no carry.
function branchCarry(dir, config, spec, strategy, releaseBranch, fixCommits) {
  if (config.hotfix.cherryPickMain === false || !fixCommits) return null
  process.stdout.write(fetchNote('hotfix land', config, fetchForPattern(dir, config)))
  const base = resolveBaseBranch(config, gitReader(dir))
  if (base === releaseBranch) return null
  const remote = baseRemote(config)
  const git = gitReader(dir)
  try {
    execFileSync('git', ['-C', dir, 'fetch', remote, base], { stdio: 'ignore' })
  } catch {}
  const hasLocal = git(['show-ref', '--verify', '--quiet', `refs/heads/${base}`]) !== null
  const files = carryFiles(git, fixCommits)
  if (strategy === 'pr') {
    const carryBranch = `carry/${spec.slug}`
    const commits = missingOn(git, `${remote}/${base}`, fixCommits)
    const pr = hostPrFor(dir, remote, carryBranch)
    const info = parseRemote(git(['config', '--get', `remote.${remote}.url`]))
    return {
      base,
      strategy: 'pr',
      path: dir,
      root: dir,
      tmpPath: path.join(path.dirname(spec.worktreePath), `${spec.slug}-carry`),
      commits,
      startRef: `${remote}/${base}`,
      carryBranch,
      prState: pr.state,
      prCommand: prPlanCommand(info, pr, { branch: carryBranch, base, draft: false }),
      files,
    }
  }
  const commits = missingOn(git, hasLocal ? base : `${remote}/${base}`, fixCommits)
  // Where the base is checked out decides how: in place when clean, refused
  // when dirty, a throwaway worktree when it is checked out nowhere.
  const list = git(['worktree', 'list', '--porcelain']) || ''
  let where = null
  let current = null
  for (const line of list.split('\n')) {
    if (line.startsWith('worktree ')) current = line.slice('worktree '.length)
    else if (line === `branch refs/heads/${base}`) where = current
  }
  if (where) {
    const st = gitReader(where)(['status', '--porcelain'])
    return { base, strategy: st ? 'dirty' : 'inplace', path: where, root: dir, commits, files }
  }
  const tmpPath = path.join(path.dirname(spec.worktreePath), `${spec.slug}-carry-${base.replace(/[^a-zA-Z0-9]+/g, '-')}`)
  return { base, strategy: 'worktree', path: dir, root: dir, tmpPath, commits, files }
}

// `hotfix land` for a branch-based hotfix: gather the facts, plan with
// `planBranchHotfixLand`, run the steps — land, tag, then carry to the rc.
function hotfixLandBranch(dir, config, spec, flags, { say, refuse, json }) {
  if (flags.strategy !== undefined && flags.strategy !== 'ff' && flags.strategy !== 'pr') {
    refuse(`unknown --strategy "${flags.strategy}" — use ff or pr.`)
    return
  }
  const strategy = flags.strategy || (config.land && config.land.strategy) || 'ff'
  const remote = baseRemote(config)
  const releaseBranch = spec.baseVersion.branch
  const releaseRef = `${remote}/${releaseBranch}`
  const wtGit = gitReader(spec.worktreePath)

  // The land is onto the release branch as it is NOW. A failed fetch leaves the
  // last-fetched image, which a non-fast-forward push refuses loudly if stale.
  try {
    execFileSync('git', ['-C', spec.worktreePath, 'fetch', remote, releaseBranch], { stdio: 'ignore' })
  } catch {}

  const status = wtGit(['status', '--porcelain'])
  const isAncestor = (a, b) => wtGit(['merge-base', '--is-ancestor', a, b]) !== null
  const head = wtGit(['rev-parse', 'HEAD'])
  const tagList = wtGit(['tag', '--list'])
  const existingTags = tagList ? tagList.split('\n').map((t) => t.trim()).filter(Boolean) : []
  const record = readHotfixRecord(dir, config, spec.folder)
  const atHead = (wtGit(['tag', '--points-at', 'HEAD']) || '').split('\n').map((t) => t.trim())
  // ff: a recorded release counts while HEAD still carries it. pr: the tag sits
  // on the release branch, never on HEAD, so the record and the tag existing is
  // the signal.
  const released =
    record && record.tag && (strategy === 'pr' ? existingTags.includes(record.tag) : atHead.includes(record.tag))
      ? record
      : null
  const tagPushed = released !== null && Boolean(wtGit(['ls-remote', '--tags', remote, `refs/tags/${released.tag}`]))
  const remoteHead = (wtGit(['ls-remote', '--heads', remote, `refs/heads/${spec.branch}`]) || '').split(/\s+/)[0] || null

  let pr = null
  let prCommand = null
  if (strategy === 'pr') {
    pr = hostPrFor(spec.worktreePath, remote, spec.branch)
    const info = parseRemote(wtGit(['config', '--get', `remote.${remote}.url`]))
    // Ready, never draft: a hotfix is finished work.
    prCommand = prPlanCommand(info, pr, { branch: spec.branch, base: releaseBranch, draft: false })
  }
  const fixCommits = branchFixCommits(dir, config, spec, wtGit, releaseRef)
  const carry = branchCarry(dir, config, spec, strategy, releaseBranch, fixCommits)

  let plan
  try {
    plan = planBranchHotfixLand(spec, config, {
      dirty: status === null || status.length > 0,
      remote,
      strategy,
      push: flags.push === true,
      behind: !isAncestor(releaseRef, 'HEAD'),
      onRelease: isAncestor('HEAD', releaseRef),
      headOnRemote: Boolean(head) && remoteHead === head,
      pr,
      prCommand,
      lastTag: wtGit(['describe', '--tags', '--abbrev=0', releaseRef]),
      existingTags,
      released,
      tagPushed,
      carry,
    })
  } catch (error) {
    refuse(`${error.message}.`)
    return
  }
  if (plan.blocked) {
    refuse(`blocked — ${plan.reason}.`)
    return
  }
  if (plan.noop) {
    if (json) say(JSON.stringify({ ok: true, noop: true, reason: plan.reason }, null, 2))
    else say(`spec-env hotfix land: ${plan.reason}.`)
    return
  }

  const header = () => {
    say(`spec-env hotfix land: ${spec.folder}${flags.plan ? ' (plan — nothing run)' : ''}`)
    say('')
    say(`  release:   ${releaseRef}  (${strategy === 'pr' ? 'by pull request' : 'fast-forward'})`)
    say(`  branch:    ${spec.branch}`)
    if (carry) say(`  carry to:  ${carry.base}${carry.strategy === 'pr' ? ` (via ${carry.carryBranch})` : ''}`)
  }
  if (flags.plan) {
    if (json) {
      say(JSON.stringify({ spec: spec.folder, planned: true, strategy, steps: plan.steps }, null, 2))
      return
    }
    header()
    say('')
    plan.steps.forEach((st, i) => say(`  ${i + 1}. ${describeHotfixStep(st)}`))
    return
  }

  if (!json) {
    header()
    say('')
  }
  const result = runHotfixLand(plan.steps, {
    write: json ? () => {} : (line) => say(`  ${line}`),
    childStdout: json ? process.stderr : 'inherit',
    // Merged into what is there, so the recorded fix commits survive a release.
    record: (release) =>
      writeHotfixRecord(dir, config, spec.folder, {
        ...(readHotfixRecord(dir, config, spec.folder) || {}),
        ...release,
        at: new Date().toISOString(),
      }),
  })
  const tag = result.release ? result.release.tag : null
  const last = result.results[result.results.length - 1]

  if (json) {
    say(
      JSON.stringify(
        {
          spec: spec.folder,
          planned: false,
          strategy,
          ok: result.ok,
          held: result.held === true,
          waiting: Boolean(last && last.step.kind === 'wait'),
          failedAt: result.failedAt,
          release: result.release,
          steps: result.results.map((r) => ({ ...r.step, outcome: r.outcome, line: r.line })),
          remaining: plan.steps.slice(result.results.length),
        },
        null,
        2,
      ),
    )
  } else if (result.held && last.step.kind === 'wait') {
    say('')
    say(`  landing:   the PR into ${releaseBranch} is open — re-run \`skitterspec spec-env hotfix land ${spec.folder}\` once it merges`)
  } else if (result.held && last.step.kind === 'carry') {
    say('')
    say(`  landed:    on ${releaseRef}${tag ? ` · tagged ${tag}` : ''}`)
    say(`  held:      the carry to ${last.step.base} — re-run with --push to push ${last.step.carryBranch} and open its PR.`)
  } else if (result.held) {
    const st = last.step
    const refs = [...(Array.isArray(st.refs) ? st.refs : []), ...(st.withTag !== false && tag ? [tag] : [])]
    say('')
    say(`  held:      nothing pushed — the push to ${remote} is what ${strategy === 'pr' ? 'opens the PR' : 'lands the fix'}.`)
    say('  re-run with --push, or run:')
    for (const ref of refs) {
      say(`    git -C ${shellPath(spec.worktreePath)} push ${st.force ? '--force-with-lease -u ' : ''}${remote} ${ref}`)
    }
    say(`  then re-run \`skitterspec spec-env hotfix land ${spec.folder}\`.`)
  } else if (result.ok) {
    say('')
    say(`  landed:    on ${releaseRef}${tag ? ` · tagged ${tag}` : ''}`)
    if (result.carried) process.stdout.write(afterLandSection(plan.afterLand))
  } else {
    process.stderr.write(`  ${last.line}\n`)
    say(
      `spec-env hotfix land: stopped at step ${result.failedAt} of ${plan.steps.length} ` +
        `(${describeHotfixStep(last.step)}) — nothing after it ran.`,
    )
    if (tag) say(`  ${tag} was cut and is recorded — a re-run carries on from it.`)
  }
  if (!result.ok) process.exitCode = 1
}

// What the primary checkout has GAINED right now, by content. `dir` is already
// anchored on the primary checkout by the dispatcher, so this reads the tree the
// build must not be writing into. See env/building.js for why this is two
// content-based queries rather than one `status --porcelain`.
// Read from the repo ROOT, so a build that leaked outside a subfolder project —
// into `Sql/`, say — is still seen (feat-subfolder-project).
function primaryPaths(dir, config) {
  const git = gitReader(repoRootOf(dir, config))
  return building.mergePaths(
    git(['diff', '--name-only', 'HEAD']),
    git(['ls-files', '--others', '--exclude-standard']),
  )
}

// Where a skill builds this spec: its worktree, or — while the spec is live —
// the primary checkout, because `live take` detached the worktree and handed
// the branch over, so an edit made in the worktree never reaches the running
// server and a commit there never moves the branch (feat-live-edits-follow).
//
// WHAT WOULD FOOL THIS: it trusts the branch the primary checkout is on, as
// `liveStateFor` does, so a branch checked out there by hand with no receipt
// reads as live. That is the right answer — the branch, and so the work, IS
// there. Anything it cannot read (`held`, `unavailable`) answers the worktree,
// which is today's behaviour.
function buildTreeFor(dir, config, r) {
  let live = false
  try {
    const primary = assertPrimaryOnMain(config, gitReader(dir))
    const state = liveStateFor(r, liveContext(dir, config, r, { onBase: primary.onBase, primaryBranch: primary.branch }))
    live = state.state === 'on'
  } catch {
    live = false
  }
  return { live, tree: live ? dir : r.projectPath }
}

// The leak check's stand-down while a spec is live: the primary checkout is
// where its work is meant to go then, so a path appearing there is not a leak.
// It says `cannot tell`, never `clean` — a stand-down must not read as a pass
// (.claude/rules/negative-checks.md rule 4).
function liveStandDown(r) {
  return `primary is the build tree while ${r.folder} is live`
}

// `--record-primary`: stamp the baseline a later --assert-primary-clean reads.
function recordPrimary(dir, config, r, build = {}) {
  if (build.live) {
    process.stdout.write(
      `spec-env resolve: no baseline recorded — ${liveStandDown(r)}\n` +
        `  build in:  ${dir} (edits hot-reload)\n`,
    )
    return
  }
  const file = building.baselinePath(dir, config)
  const baseline = building.buildBaseline({
    spec: r.folder,
    worktreePath: r.worktreePath,
    primary: dir,
    paths: primaryPaths(dir, config),
  })
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(baseline, null, 2) + '\n')
  const n = baseline.paths.length
  process.stdout.write(
    `spec-env resolve: baseline recorded for ${r.folder}\n` +
      `  primary:   ${dir}\n` +
      `  worktree:  ${r.worktreePath}\n` +
      `  dirty now: ${n === 0 ? 'nothing' : `${n} path(s) — these will not be reported later`}\n`,
  )
}

// `--assert-primary-clean`: did the build write into the primary checkout?
//
// THREE OUTCOMES, NOT TWO. It accuses only on `leaked`; `unknown` reports what
// blinded it and exits 0, because a baseline that is missing or belongs to
// another spec is an absence, and an absence is not evidence
// (`.claude/rules/negative-checks.md` rules 1 and 4). The blind spots this
// cannot see are named on `compare()` in env/building.js.
function assertPrimaryClean(dir, config, r, build = {}) {
  if (build.live) {
    process.stdout.write(
      `spec-env resolve: cannot tell — ${liveStandDown(r)}.\n` +
        '  no leak is being claimed; edits made while live belong in the primary checkout.\n',
    )
    return
  }
  const file = building.baselinePath(dir, config)
  let baseline = null
  try {
    baseline = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    baseline = null
  }
  const result = building.compare(baseline, primaryPaths(dir, config), {
    spec: r.folder,
    worktreePath: r.worktreePath,
    primary: dir,
  })

  if (result.verdict === 'leaked') {
    // States the OBSERVATION, not the attribution. All this knows is that the
    // primary checkout gained these paths since the baseline — it cannot know
    // who wrote them, and in practice another session writing a backlog spec
    // into the primary looks identical to a leaked build write. Both readings
    // get a next step, so being wrong about which one costs a re-record rather
    // than someone deleting work that was never a leak.
    throw new Error(
      `${result.paths.length} path(s) appeared in the PRIMARY checkout since the baseline:\n` +
        result.paths.map((p) => `    ${p}`).join('\n') +
        `\n  primary:  ${dir}` +
        `\n  worktree: ${r.worktreePath}` +
        '\n  if this build wrote them, move them into the worktree before committing.' +
        '\n  if something else did, re-run --record-primary and carry on.',
    )
  }
  if (result.verdict === 'unknown') {
    process.stdout.write(
      `spec-env resolve: cannot tell — ${result.reason}.\n` +
        '  no leak is being claimed; run --record-primary before the build to enable this check.\n',
    )
    return
  }
  process.stdout.write(
    `spec-env resolve: primary checkout clean for ${r.folder}\n` +
      `  nothing was written into ${dir}\n`,
  )
}

// Print the resolved identity/coordinates for a single spec.
const RESOLVED_VIA = {
  here: 'the worktree you are standing in',
  'last-live': 'last live on this checkout',
  sole: 'the only spec provisioned',
}

function specEnvResolve(dir, config, specArg, flags = {}) {
  // Bare, say HOW it resolved as well as what: a caller standing in the primary
  // checkout cannot see which rung answered. `--json` also reports the two
  // empty-handed cases as data — `ambiguous` and `none` call for different
  // next steps, and a skill should not tell them apart by an Error's wording.
  let via = 'named'
  if (!specArg) {
    try {
      const choice = provisionedSpecChoiceOrThrow(dir, config)
      specArg = choice.folder
      via = choice.via
    } catch (err) {
      if (!flags.json || !err.reason) throw err
      process.stdout.write(
        JSON.stringify({ ok: false, reason: err.reason, error: err.message, candidates: err.candidates }, null, 2) +
          '\n',
      )
      return
    }
  }
  const r = resolveSpecWithWorktree(dir, config, specArg)
  const build = buildTreeFor(dir, config, r)
  if (flags.recordPrimary) return recordPrimary(dir, config, r, build)
  if (flags.assertPrimaryClean) return assertPrimaryClean(dir, config, r, build)
  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          ok: true,
          spec: r.folder,
          via,
          bucket: r.specless ? null : r.bucket,
          type: r.type,
          slug: r.slug,
          branch: r.branch,
          worktree: r.projectPath,
          // Where a skill writes this spec's code: the worktree, or the primary
          // checkout while the spec is live there (feat-live-edits-follow).
          buildTree: build.tree,
          live: build.live,
          // Only with products.json: the product, and the specs folder the
          // spec's buckets are in — what a skill's `git mv` uses.
          ...(r.product ? { product: r.product, specsDir: r.specsDir } : {}),
        },
        null,
        2,
      ) + '\n',
    )
    return
  }
  process.stdout.write(
    // A specless branch has no bucket because it has no document — say that
    // rather than printing `(null)`, which reads as a lookup that failed.
    `spec:       ${r.folder} (${r.specless ? 'no spec' : r.bucket})\n` +
      (RESOLVED_VIA[via] ? `via:        ${RESOLVED_VIA[via]}\n` : '') +
      `type/slug:  ${r.type} / ${r.slug}\n` +
      `branch:     ${r.branch}\n` +
      `worktree:   ${r.projectPath}\n` +
      `build:      ${build.tree}${build.live ? ' (live — edits hot-reload)' : ''}\n` +
      (r.product ? `specs dir:  ${r.specsDir}/  (product ${r.product})\n` : '') +
      projectLine(config.checkout),
  )
}

/**
 * `skitterspec spec-env title --tab "<args>"` — what `/spec-tab` prints
 * (feat-spec-tab decision 9). It reads config and sets nothing: the
 * `session-title` hook already answered the prompt that ran the command, and
 * this verb has no session id to answer for.
 *
 * WHAT WOULD FOOL THIS: it says what was asked, not what happened. A project
 * whose hook is not installed, or whose engine the hook cannot reach, still
 * reads `named:` here while the title stays as it was.
 */
function sayTab(config, present, flags = {}, dir = null, invokedFrom = dir) {
  if (!present || config.session.title === false) {
    const why = present ? '"session": { "title": false } in specs/.core/env.config.json' : 'no specs/.core/env.config.json'
    process.stdout.write(`spec-tab: session titles are off (${why}) — nothing changed\n`)
    return
  }
  const tab = tabOf(`/spec-tab ${typeof flags.tab === 'string' ? flags.tab : ''}`)
  // In a linked spec the prefix carries the ticket (feat-title-ticket), so
  // the line names it. A ticket that cannot be read is not mentioned.
  let ticket = null
  if (tab.prefix && tab.name && dir) {
    try {
      ticket = ticketForTitle(specForSession(dir, config, invokedFrom), config)
    } catch {
      ticket = null
    }
  }
  const how = !tab.prefix ? 'no prefix' : ticket ? `after the project's prefix, with ticket ${ticket}` : "after the project's prefix"
  process.stdout.write(tab.name ? `spec-tab: named: ${tab.name} (${how})\n` : 'spec-tab: handed back — the default title is set\n')
}

function sayTitle(title, flags = {}) {
  if (flags.json) process.stdout.write(JSON.stringify({ title: title || null }) + '\n')
  else process.stdout.write(`spec-env title: ${title || 'unchanged'}\n`)
}

/**
 * The spec a session standing in `cwd` is working on, or null.
 *
 * STRICTER THAN A BARE VERB, on purpose. `provisionedSpecChoice` also answers
 * "the only spec provisioned" and "the one last live", which suit a person who
 * typed a command and can read which spec it picked. A title is set with
 * nobody looking, on every session in the project, so a session in the primary
 * checkout must not be named after a spec merely because that spec is the only
 * one in flight. Two positive signals, and nothing else:
 *
 *   1. `cwd` is inside a spec's worktree;
 *   2. `cwd` is inside the primary checkout and its branch is a spec's branch
 *      (`checkout` mode, or a spec taken live).
 */
function specForSession(dir, config, cwd) {
  const here = provisionedSpecChoice(dir, config, cwd, { lastLive: false })
  if (here.via === 'here') return resolveSpecWithWorktree(dir, config, here.folder)
  const real = (p) => {
    try {
      return fs.realpathSync.native(path.resolve(p))
    } catch {
      return path.resolve(p)
    }
  }
  const at = real(cwd)
  const primary = real(dir)
  if (at !== primary && !at.startsWith(primary + path.sep)) return null
  const git = gitReader(dir)
  const branch = currentBranch(git)
  if (!branch || branch === resolveBaseBranch(config, git)) return null
  const worktreePaths = liveWorktreePaths(git)
  for (const s of allSpecs(dir, config, worktreePaths, speclessMap(dir, config))) {
    const spec = resolveSpecWithWorktree(dir, config, s.folder)
    if (spec.branch === branch) return spec
  }
  return null
}

/**
 * The spec a typed ref names — a folder name, or a ticket in any spelling
 * `/spec-resume` takes (`#983`, `983`, `AB#983`) — resolved, or null
 * (bug-title-names-spec).
 *
 * NULL ON EVERY CANNOT-TELL. A ref that matches nothing, matches two specs, or
 * matches a spec that will not resolve here (one that lives only on a branch)
 * leaves the title as it was. WHAT WOULD FOOL THIS: a spec linked on its
 * branch but not on the copy read here is not found by its ticket until the
 * stamp reaches that copy; its name still finds it.
 */
function specNamedBy(dir, config, ref) {
  if (typeof ref !== 'string' || !ref.trim()) return null
  try {
    const copies = specCopies(dir, config)
    let folder = copies.some((c) => c.folder === ref) ? ref : null
    if (!folder) {
      const field = (config.branch && config.branch.identifierField) || null
      const linked = new Set(
        copies
          .filter((c) => {
            const t = readTicket(c.overview || '', field)
            return t && sameRef(t.id, ref)
          })
          .map((c) => c.folder),
      )
      if (linked.size === 1) folder = [...linked][0]
    }
    return folder ? resolveSpecWithWorktree(dir, config, folder) : null
  } catch {
    return null
  }
}

/**
 * The id of the ticket a spec is linked to, for its session's title
 * (feat-title-ticket decision 6), or null.
 *
 * NO TICKET IS NO CHANGE. An unlinked spec, a spec with no documents, an
 * overview that will not read: each is a title exactly as it was, never an
 * error. WHAT WOULD FOOL THIS: a spec linked on another branch than the one
 * this worktree holds reads as unlinked until the stamp reaches it.
 */
function ticketForTitle(spec, config) {
  if (!spec || spec.specless || !spec.path) return null
  try {
    const field = (config.branch && config.branch.identifierField) || null
    const ticket = readTicket(safeRead(path.join(spec.path, '00-overview.md')) || '', field)
    return ticket ? ticket.id : null
  } catch {
    return null
  }
}

/**
 * The session's agent name (feat-agent-names), or null. The code is the
 * project's — its default product's under products.json — never a spec's, so
 * a spec in another product does not rename the session. No code falls back
 * to the project name. `--state-dir` keeps a test out of the real hub dir.
 */
function agentForTitle(dir, config, flags) {
  const code = sessionCode(dir, config, null) || projectName(config)
  // Required here, not at the top: the hub server's module is only wanted on
  // the prompts of a project that asked for agent names.
  const { hubStateDir } = require('./hub/server.js')
  return agentName({
    stateDir: hubStateDir({ override: typeof flags.stateDir === 'string' ? flags.stateDir : null }),
    code,
    sessionId: flags.session,
    current: flags.current,
  })
}

/**
 * `skitterspec spec-env title --dir <cwd> --session <id> [--current <title>]
 * [--prompt <text>] [--cleared] --json` (feat-session-titles)
 *
 * A prompt that starts with `/spec-tab` names the session or hands it back
 * (feat-spec-tab); `--tab` is that command's own acknowledgement (`sayTab`).
 *
 * Answers `{ "title": "…" }` when the session should be retitled and
 * `{ "title": null }` when it should be left alone. The `session-title` hook
 * relays the first and stays silent on the second.
 *
 * EXIT 0 AND `null` ON EVERY CANNOT-TELL. This runs on every prompt of every
 * session, so anything that throws on the way — a spec that will not resolve,
 * a base branch that will not either — is a session left as it was, never a
 * failed prompt.
 */
function specEnvTitle(dir, config, flags = {}, invokedFrom = dir) {
  let title = null
  try {
    // `--cleared`: the session was just cleared. Record it and answer null —
    // a `SessionStart` hook's title is not applied (feat-session-title-clear),
    // so the next prompt is what retitles it.
    if (flags.cleared) markCleared({ rootDir: dir, config, sessionId: flags.session })
    else if (config.session.title !== false) {
      let spec = specForSession(dir, config, invokedFrom)
      // Where the session stands names no spec, the prompt's command may, and
      // a command an earlier prompt ran may have (bug-title-names-spec). A
      // hand-back (`/spec-tab`) is the session leaving that spec, so it does
      // not bring the remembered one back.
      let pinned = null
      if (!spec && !tabOf(flags.prompt)) {
        const typed = namedSpecOf(flags.prompt)
        const read = typed ? null : readTitles(dir, config)
        const kept = read && !read.corrupt && read.sessions[flags.session] ? read.sessions[flags.session].pinned : null
        spec = specNamedBy(dir, config, typed || kept)
        pinned = spec ? spec.folder : null
      }
      // `/spec-complete` and `/spec-cancel` mark the session finished on the
      // prompt that runs them (feat-session-title-idle decisions 4 and 7).
      const finish = finishOf(flags.prompt)
      // A name that will not resolve is the completion's problem to report;
      // here it falls back to the session's own spec.
      if (finish && finish.name) {
        try {
          spec = resolveSpecWithWorktree(dir, config, finish.name)
        } catch {
          // keep the session's spec
        }
      }
      const phases = spec && !spec.specless ? readPhases(spec.path) : null
      let finished = finish && spec ? finish.finished : null
      // A completion about to refuse must not read as done: ✅ only when every
      // phase is, and a spec whose phases cannot be read is not marked.
      if (finished === 'complete' && !(phases && phases.total > 0 && phases.done >= phases.total)) finished = null
      title = sessionTitle({
        rootDir: dir,
        config,
        project: projectName(config),
        spec: spec ? spec.folder : null,
        ticket: ticketForTitle(spec, config),
        phases,
        sessionId: flags.session,
        current: flags.current,
        prompt: flags.prompt,
        code: sessionCode(dir, config, spec),
        finished,
        pinned,
        agent: config.session.title === 'agent' ? agentForTitle(dir, config, flags) : null,
      })
    }
  } catch {
    title = null
  }
  sayTitle(title, flags)
}

/**
 * `skitterspec spec-env code [<ABC>] [--unset] [--json]` (feat-product-colours)
 * — show this project's code in session titles, and each product's; set or
 * clear the committed `session.code`.
 *
 * THE WRITE GOES TO THE TREE YOU ARE STANDING IN, as `skitterspec project`'s
 * does: in a worktree that is the branch, where the change is meant to land.
 * It edits the text in place (`env/projectedit.js`), never regenerates it, and
 * leaves committing to the caller. Product codes are not written here: they
 * live in `products.json`, which is edited by hand.
 */
function specEnvCode(dir, config, value, flags = {}, invokedFrom = dir) {
  const say = (obj, text) => process.stdout.write(flags.json ? JSON.stringify(obj, null, 2) + '\n' : text)
  const refuse = (error) => {
    process.exitCode = 1
    say({ ok: false, error }, `spec-env code: ${error}. Nothing changed.\n`)
  }
  const changing = Boolean(flags.unset) || value !== undefined
  let here = dir
  if (changing) {
    const code = flags.unset ? null : normaliseCode(String(value))
    if (!flags.unset && !code) return refuse(`${JSON.stringify(String(value))} is not three letters`)
    const top = gitReader(invokedFrom)(['rev-parse', '--show-toplevel'])
    here = top ? projectIn(path.resolve(top), prefixOf(config)) : invokedFrom
    const file = path.join(here, 'specs', '.core', 'env.config.json')
    let edited
    try {
      edited = setSessionCode(fs.readFileSync(file, 'utf8'), code)
    } catch (e) {
      return refuse(`${file}: ${e.code === 'ENOENT' ? 'no such file' : e.message}`)
    }
    fs.writeFileSync(file, edited)
    try {
      config = loadEnvConfig(here).config
    } catch (e) {
      return refuse(e.message)
    }
  }
  const name = projectName(config)
  let others = []
  try {
    others = otherProjectCodes(dir)
  } catch {
    others = []
  }
  const off = config.session.code === false
  const local = readLocal(dir, config)
  const source = off
    ? 'off'
    : normaliseCode(config.session.code)
      ? 'session.code'
      : local.ok && normaliseCode(local.data.code)
        ? 'kept on this machine'
        : 'derived'
  const code = off ? null : ensureCode(dir, config, name, () => others)
  const products = productsOrNull(here) || productsOrNull(dir)
  const productCodes = products
    ? products.products
        .map((p) => ({ key: p.key, code: normaliseCode(p.code), default: p.key === products.defaultProduct }))
        .sort((a, b) => Number(b.default) - Number(a.default) || a.key.localeCompare(b.key))
    : []
  const mine = [code, ...productCodes.map((p) => p.code)].filter(Boolean)
  const shared = others.filter((o) => mine.includes(o.code)).map((o) => o.name)
  const whose = name ? `${name}'s` : "this project's"
  let text = off
    ? `spec-env code: codes are off (session.code false) — titles end with · ${name || '<project>'}\n`
    : `spec-env code: ${whose} code is ${code || 'none (no project name)'}  (${source})\n`
  if (productCodes.length) {
    text += '  products — a session in a spec shows its product\'s code, in no spec the default\'s:\n'
    for (const p of productCodes) text += `    ${p.code || '???'} ${p.key}${p.default ? '  (default)' : ''}\n`
  }
  if (changing) {
    text += flags.unset
      ? '  removed session.code from specs/.core/env.config.json — commit it to keep it\n'
      : `  set session.code to ${code} in specs/.core/env.config.json — commit it to keep it\n`
    text += '  titles show it from the next prompt\n'
  } else if (others.length) {
    const width = Math.max(...others.map((o) => o.name.length))
    text += '  other projects on this machine:\n'
    for (const o of others) {
      const notes = []
      if (!o.pinned) notes.push('not kept yet')
      if (mine.includes(o.code)) notes.push('same as this one')
      const twins = others.filter((x) => x !== o && x.code === o.code).map((x) => x.name)
      if (twins.length) notes.push(`same as ${twins.join(', ')}`)
      text += `    ${o.code} ${notes.length ? `${o.name.padEnd(width)}   ${notes.join(' · ')}` : o.name}\n`
    }
  }
  if (!changing && !off) text += '  set it for everyone: spec-env code <ABC> (writes session.code; --unset removes it)\n'
  say({ ok: true, code, source, products: productCodes, others, shared, off }, text)
}

/**
 * `skitterspec spec-env ide [spec] [--with <ide>] [--set <ide> | --unset] [--json]`
 * (feat-spec-ide) — open a spec's worktree in the reader's IDE.
 *
 * Bare, the spec is the one `resolve` would name: the worktree you are
 * standing in, else the only provisioned spec, else a refusal listing them.
 * `--set`/`--unset` record this project's IDE on this machine and open
 * nothing. Which IDE wins is `env/ide.js`'s business, and its header carries
 * the order.
 */
async function specEnvIde(dir, config, specArg, flags = {}) {
  const ide = require('./env/ide.js')
  const say = (obj, text) => process.stdout.write(flags.json ? JSON.stringify(obj, null, 2) + '\n' : text)

  if (flags.unset || flags.set !== undefined) {
    const value = flags.unset ? null : String(flags.set || '').trim()
    if (value === '') {
      process.exitCode = 1
      say({ ok: false, error: '--set needs a value' }, 'spec-env ide: --set needs a value — `--set cursor`, or --unset to clear it.\n')
      return
    }
    const w = ide.writeLocal(dir, config, value)
    if (!w.ok) {
      process.exitCode = 1
      say({ ok: false, error: w.error }, `spec-env ide: ${w.error}.\n`)
      return
    }
    say(
      { ok: true, ide: value, file: w.file },
      value
        ? `spec-env ide: this project opens in ${value} on this machine\n  saved: ${w.file}\n`
        : `spec-env ide: cleared this project's IDE on this machine\n  saved: ${w.file}\n`,
    )
    return
  }

  if (!specArg) specArg = provisionedSpecChoiceOrThrow(dir, config).folder
  const r = resolveSpecWithWorktree(dir, config, specArg)
  const target = r.projectPath
  if (!target || !fs.existsSync(target)) {
    process.exitCode = 1
    say(
      { ok: false, spec: r.folder, error: 'no worktree on this machine', path: target || null },
      `spec-env ide: ${r.folder} has no worktree on this machine — /spec-resume ${r.folder} rebuilds it.\n`,
    )
    return
  }

  const local = ide.readLocal(dir, config)
  const pick = ide.pickIde({
    target,
    flag: flags.with,
    local: local.data.ide,
    env: process.env,
    config,
    onPath: (name) => ide.onPathSync(name),
  })
  if (pick.refused) {
    process.exitCode = 1
    say({ ok: false, spec: r.folder, path: target, error: pick.refused }, `spec-env ide: ${pick.refused}\n`)
    return
  }

  const result = await ide.launch(pick.argv)
  if (!result.ok) {
    process.exitCode = 1
    say(
      { ok: false, spec: r.folder, path: target, argv: pick.argv, source: pick.source, error: result.error },
      `spec-env ide: could not start ${pick.command} (from ${pick.source}) — ${result.error}\n` +
        `  set another with: spec-env ide --set <ide>\n`,
    )
    return
  }

  const reader = resolveReader(config, process.env, process.platform)
  const note = ide.remoteNote(reader)
  say(
    { ok: true, spec: r.folder, path: target, argv: pick.argv, source: pick.source, reader: reader.reader, note },
    `spec-env ide: ${r.folder}\n` +
      `  opened:  ${target}\n` +
      `  with:    ${pick.command}  (from ${pick.source})\n` +
      (note ? `  note:    ${note}\n` : ''),
  )
}

/**
 * `skitterspec spec-env run <resolve|phase|stop|compacted|end|status> [spec]`
 * (feat-autonomous-run)
 *
 *   resolve   [spec] [--auto|--supervised] [--then pause|push|pr] [--phase <n>]
 *             which mode and ending this run takes; an autonomous one opens
 *             (or keeps) the run record. A supervised one writes nothing —
 *             unless a record is active, when a flag that changes its mode is
 *             written to it, so `--supervised` sticks.
 *   mode      [on|off] [spec] [--then <ending>] [--always] [--via command|page]
 *             (feat-spec-auto-command, `/spec-auto`) switch this spec's run;
 *             `--always` also sets the person's own default for this project
 *             (`<stateDir>/auto.json`, gitignored). Bare, prints the
 *             effective mode, where it came from, and that default.
 *   phase     [spec] <n> [--commit <sha>]
 *             a phase the run committed; also logs `auto-commit` in the
 *             review outcome log, so "nobody pressed a verdict" is on record.
 *   stop      [spec] --reason <text>   the run stopped on a stop condition
 *   compacted [spec]                   the context compacted (the hook's call)
 *   end       [spec] [--outcome <ending>]
 *   status    [spec]
 *
 * `--json` on every action. The record lives in the primary checkout's state
 * dir, beside the review sidecars, so every worktree reads the same one.
 *
 * NEVER FATAL BEYOND A TYPO. A flag that contradicts itself refuses (exit 1);
 * a corrupt record is cannot-tell — reported, never written over — and the
 * `compacted` action exits 0 and says nothing on every cannot-tell, because a
 * hook that fails loudly on a session with no run is accusing a healthy one.
 */
function specEnvRun(dir, config, positional, flags = {}) {
  const action = positional[0] || 'status'
  let rest = positional.slice(1)
  // `mode on <spec>`: the switch word is not a spec name.
  const switchWord = action === 'mode' && ['on', 'off'].includes(rest[0]) ? rest[0] : null
  if (switchWord) rest = rest.slice(1)
  const numeric = rest.find((a) => /^\d+$/.test(a))
  const specArg = rest.find((a) => !/^\d+$/.test(a))
  const quietOnUnknown = action === 'compacted'
  const say = (obj, text) => {
    if (flags.json) process.stdout.write(JSON.stringify(obj, null, 2) + '\n')
    else if (text) process.stdout.write(text + '\n')
  }
  if (!RUN_ACTIONS.includes(action)) {
    process.exitCode = 1
    say({ ok: false, reason: `unknown action ${action}` }, `spec-env run: unknown action "${action}" — use ${RUN_ACTIONS.join(', ')}`)
    return
  }
  const stateDir = path.join(dir, stateDirLabel(config))
  let spec
  try {
    spec = resolveSpecWithWorktree(dir, config, specArg)
  } catch (err) {
    // THE HOOK'S FALLBACK, and only the hook's. A session compacting in the
    // primary checkout names no spec and stands in no worktree, so the usual
    // resolution has nothing to go on. The run record itself is a positive
    // signal: exactly ONE active run is the run that is compacting. None, or
    // several, is cannot-tell and records nothing.
    const sole = quietOnUnknown && !specArg ? soleActiveRun(stateDir) : null
    // `/spec-auto on --always` with no spec in reach: the default alone is
    // the whole request, and it needs no spec. A named spec that does not
    // resolve still refuses — a typo must not quietly become a default.
    if (action === 'mode' && flags.always && switchWord && !specArg) {
      specEnvRunDefault(stateDir, switchWord, flags, say)
      return
    }
    if (sole) {
      try {
        spec = resolveSpecWithWorktree(dir, config, sole)
      } catch {
        return
      }
    } else {
      if (quietOnUnknown) return
      say({ ok: false, reason: err.message }, `spec-env run: cannot tell which spec — ${err.message}`)
      return
    }
  }
  const read = readRun(stateDir, spec.folder)
  if (read.corrupt) {
    if (quietOnUnknown) return
    say(
      { ok: false, spec: spec.folder, corrupt: true },
      `spec-env run: ${runPath(stateDir, spec.folder)} is not readable JSON — move it aside rather than losing what it holds.`,
    )
    return
  }
  const at = new Date().toISOString()
  const active = read.record && read.record.active ? read.record : null

  if (action === 'resolve') {
    let overview = ''
    try {
      overview = fs.readFileSync(path.join(spec.path, '00-overview.md'), 'utf8')
    } catch {
      // No overview is no header: the config decides, as for any spec without one.
    }
    const header = parseRunHeader(overview)
    const resolved = resolveRun({ flags, header, config, active, user: readUserDefault(stateDir).value })
    if (!resolved.ok) {
      process.exitCode = 1
      say({ ok: false, spec: spec.folder, reason: resolved.reason }, `spec-env run: ${resolved.reason}`)
      return
    }
    let record = null
    if (active && resolved.modeFrom === 'flag' && resolved.mode !== active.mode) {
      // A flag that changes an active record's mode is a switch, and it is
      // WRITTEN: `--supervised` once wrote nothing here, so the record still
      // said auto and the next bare resolve dropped back into autonomy.
      record = switchMode(active, { mode: resolved.mode, then: resolved.thenFrom === 'flag' ? resolved.then : null, at, via: 'flag' }).record
      writeRun(stateDir, spec.folder, record)
    } else if (resolved.mode === 'auto') {
      record = openRun(read.record, resolved, { spec: spec.folder, at, startPhase: flags.phase })
      writeRun(stateDir, spec.folder, record)
    }
    const from = RUN_FROM
    say(
      { ok: true, spec: spec.folder, ...resolved, resumed: Boolean(active && resolved.mode === 'auto'), record: record || active ? runPath(stateDir, spec.folder) : null },
      `spec-env run: ${spec.folder}\n` +
        `  mode:     ${resolved.mode}  (${from[resolved.modeFrom]})\n` +
        (resolved.mode === 'auto'
          ? `  then:     ${resolved.then}  (${from[resolved.thenFrom]})\n` +
            `  fixes:    up to ${resolved.maxFixAttempts} at a red phase\n` +
            `  record:   ${active ? 'resumed' : 'opened'} · ${runPath(stateDir, spec.folder)}`
          : record || active
            ? `  record:   ${record ? 'switched to supervised' : 'kept'} · ${runPath(stateDir, spec.folder)}`
            : '  record:   none — a supervised run stops on every phase'),
    )
    return
  }

  if (action === 'mode') {
    specEnvRunMode({ dir, config, spec, stateDir, read, active, at, switchWord, flags, say })
    return
  }

  if (action === 'status') {
    // DEFERRED STEPS (feat-run-self-checks): every open manual step, and the
    // ones that hold the phase about to be built (`Blocks: phase N`). Null
    // when the phase files cannot be read: cannot-tell, which blocks nothing.
    const deferred = spec.path ? require('./env/manual.js').openSteps(spec.path) : null
    const upNext = read.record ? currentPhase(read.record) : null
    const blocking = (deferred || []).filter((s) => s.blocks !== null && s.blocks === upNext)
    say(
      { ok: true, spec: spec.folder, record: read.record, compactions: compactionSummary(read.record) || null, deferred, blocking },
      read.record
        ? `spec-env run: ${spec.folder} — ${read.record.active ? 'active' : 'ended'} · ${read.record.mode} · then ${read.record.then}\n` +
            `  phases:   ${(read.record.phases || []).map((p) => `${p.n}${p.commit ? `@${String(p.commit).slice(0, 7)}` : ''}`).join(', ') || 'none yet'}\n` +
            `  stops:    ${(read.record.stops || []).length}` +
            (deferred && deferred.length ? `\n  steps:    ${deferred.length} open, deferred to the run's end` + (blocking.length ? ` · ${blocking.length} block phase ${upNext}` : '') : '') +
            (compactionSummary(read.record) ? `\n  context:  ${compactionSummary(read.record)}` : '')
        : `spec-env run: ${spec.folder} — no run recorded`,
    )
    return
  }

  // Every remaining action writes to an ACTIVE run. Without one there is
  // nothing to write to, and inventing a run would put an autonomous run in
  // the record that nobody started.
  if (!active) {
    if (quietOnUnknown) return
    say({ ok: false, spec: spec.folder, reason: 'no active run' }, `spec-env run ${action}: ${spec.folder} has no active run — nothing recorded`)
    return
  }

  let record = active
  if (action === 'phase') {
    const n = numeric || flags.phase
    // What the auto gate said about this phase (feat-auto-review-gate), read
    // from the reviewers' last reading rather than the tree: the commit has
    // happened, so the working diff is empty now.
    const review = autogate.phaseReview({
      config,
      record,
      gate: gateReading(reviewOutPath(dir, spec.folder), spec.folder),
      phase: Number(n),
      rounds: flags.rounds === undefined ? null : flags.rounds,
    })
    const result = recordPhase(record, { n: Number(n), commit: flags.commit, stepsOpen: Boolean(flags.stepsOpen), at, review })
    if (!result.ok) {
      process.exitCode = 1
      say({ ok: false, spec: spec.folder, reason: result.reason }, `spec-env run phase: ${result.reason}`)
      return
    }
    record = result.record
    // On the review's own record too, where a reader of the page looks: the
    // phase was committed by the run, not by a verdict.
    const out = reviewOutPath(dir, spec.folder)
    const notesRead = readNotes(out, spec.folder)
    if (!notesRead.corrupt) {
      writeNotes(out, appendDecision(notesRead.notes, { verdict: 'auto-commit', at, note: `phase ${n}${flags.commit ? ` · ${flags.commit}` : ''} · autonomous run` }))
    }
  } else if (action === 'stop') {
    record = recordStop(record, { reason: flags.reason, at, kind: flags.kind || null })
  } else if (action === 'unreviewed') {
    // THE RECORDED BYPASS (decision 7): this phase's diff is committed though
    // the reviewer did not run. Only the operator chooses it — it is the
    // `offer` the gate declares, raised once — and only an unrun review can
    // be stepped past: a finding, or a stale reading, refuses here too.
    const gateNow = autoGateFor(dir, config, spec, reviewOutPath(dir, spec.folder))
    const taken = autogate.recordBypass(record, { judged: gateNow.judged, currentHash: gateNow.currentHash, at, reason: flags.reason || undefined })
    if (!taken.ok) {
      process.exitCode = 1
      say({ ok: false, spec: spec.folder, reason: taken.reason }, `spec-env run unreviewed: ${taken.reason}`)
      return
    }
    record = taken.record
    const out = reviewOutPath(dir, spec.folder)
    const notesRead = readNotes(out, spec.folder)
    if (!notesRead.corrupt) {
      writeNotes(out, appendDecision(notesRead.notes, { verdict: 'auto-commit', at, note: `phase ${gateNow.judged.phase} · ${autogate.UNREVIEWED_REASON} · operator's choice` }))
    }
  } else if (action === 'compacted') {
    record = recordCompaction(record, { at })
  } else if (action === 'end') {
    const outcome = flags.outcome && ENDINGS.includes(flags.outcome) ? flags.outcome : null
    record = endRun(record, { at, outcome })
  }
  writeRun(stateDir, spec.folder, record)
  const line = {
    phase: () => `spec-env run: ${spec.folder} — phase ${numeric || flags.phase} recorded`,
    stop: () => `spec-env run: ${spec.folder} — stopped at phase ${currentPhase(record)}`,
    unreviewed: () => `spec-env run: ${spec.folder} — phase ${currentPhase(record)} may be committed unreviewed (recorded)`,
    compacted: () => `spec-env run: ${spec.folder} — ${compactionSummary(record)}`,
    end: () => `spec-env run: ${spec.folder} — ended (${record.outcome})` + (compactionSummary(record) ? ` · ${compactionSummary(record)}` : ''),
  }[action]()
  say({ ok: true, spec: spec.folder, action, record, compactions: compactionSummary(record) || null }, line)
}

const RUN_ACTIONS = Object.freeze(['resolve', 'mode', 'phase', 'stop', 'compacted', 'end', 'status', 'unreviewed'])

const RUN_FROM = Object.freeze({
  flag: 'flag',
  run: "this spec's run",
  header: 'the spec header',
  user: 'your default (--always)',
  config: 'env.config.json',
  default: 'default',
})

const SWITCH_WORD = { on: 'auto', off: 'supervised' }

// `--always` with nothing else to act on: write the person's own default. A
// corrupt `auto.json` is cannot-tell and is never written over.
function specEnvRunDefault(stateDir, word, flags, say) {
  if (flags.then != null && !ENDINGS.includes(flags.then)) {
    process.exitCode = 1
    say({ ok: false, reason: `--then ${flags.then} is not an ending` }, `spec-env run mode: --then ${flags.then} is not an ending — use ${ENDINGS.join(', ')}`)
    return null
  }
  const current = readUserDefault(stateDir)
  if (current.corrupt) {
    process.exitCode = 1
    say(
      { ok: false, corrupt: true, path: userDefaultPath(stateDir) },
      `spec-env run mode: ${userDefaultPath(stateDir)} is not readable — move it aside; it was not written over`,
    )
    return null
  }
  const value = { ...(current.value || {}), mode: SWITCH_WORD[word], ...(flags.then ? { then: flags.then } : {}) }
  writeUserDefault(stateDir, value)
  if (!say.quiet) {
    say({ ok: true, default: value, path: userDefaultPath(stateDir) }, `spec-env run mode: your default here is now ${value.mode}${value.then ? ` · then ${value.then}` : ''}  (${userDefaultPath(stateDir)})`)
  }
  return value
}

/**
 * `spec-env run mode [on|off]` for a resolved spec (feat-spec-auto-command).
 * Bare: the effective mode, where it came from, the ending, the default.
 * `on`/`off`: switch the spec's run record (opening one when there is
 * none, at the first unfinished phase); `--always` also writes the default.
 */
function specEnvRunMode({ spec, stateDir, read, active, at, switchWord, flags, say, config }) {
  const user = readUserDefault(stateDir)
  if (!switchWord) {
    let overview = ''
    try {
      overview = fs.readFileSync(path.join(spec.path, '00-overview.md'), 'utf8')
    } catch {
      // No overview is no header.
    }
    const resolved = resolveRun({ header: parseRunHeader(overview), config, active, user: user.value })
    say(
      { ok: true, spec: spec.folder, mode: resolved.mode, modeFrom: resolved.modeFrom, then: resolved.then, thenFrom: resolved.thenFrom, default: user.value, defaultCorrupt: user.corrupt, switches: (active && active.switches) || [] },
      `spec-env run mode: ${spec.folder}\n` +
        `  mode:     ${resolved.mode === 'auto' ? 'auto (on)' : 'supervised (off)'}  (${RUN_FROM[resolved.modeFrom]})\n` +
        `  then:     ${resolved.then}  (${RUN_FROM[resolved.thenFrom]})\n` +
        `  default:  ${user.corrupt ? `cannot tell — ${userDefaultPath(stateDir)} is not readable` : user.value ? `${user.value.mode || 'unset'}${user.value.then ? ` · then ${user.value.then}` : ''} (--always)` : 'none — /spec-auto on|off --always sets one'}`,
    )
    return
  }
  if (flags.then != null && !ENDINGS.includes(flags.then)) {
    process.exitCode = 1
    say({ ok: false, spec: spec.folder, reason: `--then ${flags.then} is not an ending` }, `spec-env run mode: --then ${flags.then} is not an ending — use ${ENDINGS.join(', ')}`)
    return
  }
  // Unreadable phase files are cannot-tell, and the run opens at phase 1.
  const phases = phaseFilesIn(spec.path)
  const mode = SWITCH_WORD[switchWord]
  const result = switchMode(active || read.record, {
    mode,
    then: flags.then || null,
    at,
    via: flags.via,
    spec: spec.folder,
    startPhase: firstUnfinishedPhase(phases),
    maxFixAttempts: resolveRun({ config }).maxFixAttempts,
  })
  if (!result.ok) {
    process.exitCode = 1
    say({ ok: false, spec: spec.folder, reason: result.reason }, `spec-env run mode: ${result.reason}`)
    return
  }
  let def = null
  if (flags.always) {
    const quiet = (obj, text) => say(obj, text)
    quiet.quiet = true
    def = specEnvRunDefault(stateDir, switchWord, flags, quiet)
    if (!def) return
  }
  writeRun(stateDir, spec.folder, result.record)
  const then = result.record.then
  say(
    { ok: true, spec: spec.folder, mode, then, opened: result.opened, record: result.record, default: def },
    `spec-env run mode: ${spec.folder} — ${mode === 'auto' ? 'auto (on)' : 'supervised (off)'}` +
      (mode === 'auto' ? ` · then ${then}` : '') +
      `\n  takes effect: ${mode === 'auto' ? 'from the next phase — a page already waiting still owes its verdict' : 'before the phase being built commits — it ends on its page and waits'}` +
      (def ? `\n  default:  ${def.mode}${def.then ? ` · then ${def.then}` : ''} for every spec here with no Run: header (${userDefaultPath(stateDir)})` : ''),
  )
}

// The one spec with an active run in this state dir, or null when there are
// none or several. Never throws: an unreadable record is not an active run.
function soleActiveRun(stateDir) {
  let names
  try {
    names = fs.readdirSync(path.join(stateDir, 'runs')).filter((n) => n.endsWith('.json'))
  } catch {
    return null
  }
  const active = names.map((n) => n.slice(0, -5)).filter((spec) => {
    const read = readRun(stateDir, spec)
    return !read.corrupt && read.record && read.record.active
  })
  return active.length === 1 ? active[0] : null
}

/**
 * Every copy of every spec this checkout can see, for a lookup by name or
 * ticket: the checkout the command ran from, each spec's own worktree, and the
 * spec branches (`specBranchDocs`). Shared by `/spec-resume` and the session
 * title (bug-title-names-spec), so a ref names the same spec in both.
 */
function specCopies(dir, config, git = gitReader(dir)) {
  const prefix = prefixOf(config)
  const ownTree = (folder) => resolveSpecless(folder, dir, config, { spec: true }).worktreePath
  const copies = []
  const roots = [dir, ...[...liveWorktreePaths(git)].filter((p) => !sameDir(p, dir))]
  for (const root of roots) {
    const project = sameDir(root, dir) ? dir : projectIn(root, prefix)
    let found
    try {
      found = listSpecFolders(project)
    } catch {
      // A malformed products.json in that tree: it adds no copies.
      continue
    }
    for (const { folder, bucket, path: folderPath, specsDir } of found) {
      // Another spec's worktree carries every base spec too; only a spec's
      // OWN tree speaks for it, and the checkout this ran from speaks last.
      const own = sameDir(ownTree(folder), root)
      if (!own && !sameDir(root, dir)) continue
      const copy = readSpecCopy(folderPath)
      if (copy) copies.push({ folder, bucket, origin: own ? 'worktree' : 'here', ...(specsDir !== 'specs' ? { specsDir } : {}), ...copy })
    }
  }
  let base = null
  try {
    base = resolveBaseBranch(config, git)
  } catch {
    // An unresolvable base hides branch-only specs; the disk copies still answer.
  }
  for (const b of specBranchDocs(git, config, base)) {
    copies.push({ folder: b.folder, bucket: b.bucket, origin: 'branch', local: b.local, ref: b.ref, overview: b.overview, phases: b.phases })
  }
  return copies
}

/**
 * `skitterspec spec-env resume <name|#N> [--reopen] [--json]` (feat-spec-resume)
 *
 * Which in-flight spec the argument means, what it is blocked on, and — where
 * this machine has no worktree for it — the commands that rebuild one from its
 * branch. Plans and prints; creates nothing, moves nothing, asks no tracker.
 * A refusal exits 1. A completed spec's refusal carries an `offer` of
 * `--reopen` (feat-resume-reopen), which plans a fresh branch at the base and
 * the move back to in-progress.
 *
 * Every copy of the spec this clone can see is read — the checkout it runs
 * from, each live worktree, and each spec branch (local, then remote-tracking,
 * never fetched) — because under `land.specDocs: "branch"` an in-flight spec
 * may exist nowhere else than its branch, and on the base branch its bucket
 * reads `backlog` whatever it really is. `env/resume.js` picks which copy
 * speaks.
 */
function specEnvResume(dir, config, arg, flags = {}) {
  const git = gitReader(dir)
  const ownTree = (folder) => resolveSpecless(folder, dir, config, { spec: true }).worktreePath
  const copies = specCopies(dir, config, git)
  let base = null
  try {
    base = resolveBaseBranch(config, git)
  } catch {
    // An unresolvable base: no merge check, and never read as on the base.
  }

  // Bare means what every bare spec-env verb means: the worktree you are
  // standing in, else the sole provisioned spec. Neither answering leaves the
  // argument empty, and findTarget refuses that rather than guessing.
  if (!arg) {
    try {
      arg = resolveSpecWithWorktree(dir, config).folder
    } catch {
      arg = ''
    }
  }
  const identifierField = config.branch && config.branch.identifierField
  const found = findTarget(arg, copies, identifierField)
  if (found.refused) {
    process.exitCode = 1
    const r = { ok: false, refused: found.refused, refusedOnly: true }
    process.stdout.write(flags.json ? JSON.stringify({ ok: false, refused: found.refused }, null, 2) + '\n' : resumeLines(r).join('\n') + '\n')
    return
  }
  const target = found.target
  const remote = baseRemote(config)
  let branch
  if (target.origin === 'branch') {
    branch = target.ref.replace(/^refs\/heads\//, '').replace(new RegExp(`^refs/remotes/${remote}/`), '')
  } else {
    try {
      branch = resolveSpecWithWorktree(dir, config, target.folder).branch
    } catch {
      branch = resolveSpecless(target.folder, dir, config, { spec: true }).branch
    }
  }
  const worktreePath = ownTree(target.folder)
  if (flags.reopen) {
    // Merged means an ancestor of the base: `merge-base --is-ancestor` exits 0
    // for yes and 1 for no, and the reader returns null for any non-zero exit,
    // so a git error reads as NOT merged, the side that resets nothing.
    const merged = (ref) => (base ? git(['merge-base', '--is-ancestor', ref, base]) !== null : null)
    const localBranch = git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]) !== null
    const remoteBranch = git(['show-ref', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]) !== null
    const rr = planReopen(target, {
      branch,
      base,
      remote,
      worktreePath,
      worktreeExists: fs.existsSync(worktreePath),
      localBranch,
      localMerged: localBranch ? merged(`refs/heads/${branch}`) : null,
      remoteBranch,
      remoteMerged: remoteBranch ? merged(`refs/remotes/${remote}/${branch}`) : null,
    })
    if (!rr.ok) process.exitCode = 1
    process.stdout.write(flags.json ? JSON.stringify(rr, null, 2) + '\n' : reopenLines(rr).join('\n') + '\n')
    return
  }
  // A detached HEAD or a git error reads `HEAD` or null, never the base, so
  // either refuses as before.
  const head = git(['rev-parse', '--abbrev-ref', 'HEAD'])
  const r = planResume(target, {
    branch,
    base,
    onBase: Boolean(base) && head === base,
    worktreePath,
    worktreeExists: fs.existsSync(worktreePath),
    localBranch: git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]) !== null,
    remoteBranch: git(['show-ref', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]) !== null,
    remote,
    identifierField,
    today: localDay(new Date()),
  })
  if (!r.ok) process.exitCode = 1
  process.stdout.write(flags.json ? JSON.stringify(r, null, 2) + '\n' : resumeLines(r).join('\n') + '\n')
}

const WAIT_ACTIONS = Object.freeze(['happened', 'check', 'due'])

/**
 * This project's waits that want a person today: each in-progress spec's
 * blocker on its next build, where that blocker is `ask` or `due`.
 *
 * Each spec is read from the copy that speaks for it (`findTarget`'s rank:
 * its own worktree, then its branch, then this checkout), because the base
 * branch reads `backlog` for the life of a spec and holds none of its
 * `Blocked on:` edits.
 *
 * WHAT WOULD FOOL THIS: an unfetched branch. A spec parked from another
 * machine and never fetched here is not seen, so its wait is missed — a
 * reminder not given, never a false one. Anything that cannot be read is left
 * out rather than reported (`.claude/rules/negative-checks.md` rule 4).
 */
function waitsDue(dir, config, today) {
  let copies
  try {
    copies = specCopies(dir, config)
  } catch {
    return []
  }
  const identifierField = config.branch && config.branch.identifierField
  const out = []
  for (const folder of [...new Set(copies.map((c) => c.folder))].sort()) {
    const found = findTarget(folder, copies, identifierField)
    const copy = found.target
    if (!copy || copy.bucket !== 'in-progress') continue
    const b = blockingNext(copy)
    const state = b ? waitState(b, today) : null
    if (state === 'ask' || state === 'due') out.push({ spec: folder, ...b, state })
  }
  // Due first: it is ready to resume, where an ask is only a question.
  return out.sort((a, b) => (a.state === b.state ? 0 : a.state === 'due' ? -1 : 1))
}

// The one line a session starts with, or null when nothing is waiting.
function waitDueLine(waits) {
  if (!waits.length) return null
  const first = waits[0]
  const where = first.where === 'spec' ? '' : ` phase ${first.where}`
  const what =
    first.state === 'due'
      ? `${first.spec}${where} is due — ${first.kind ? `${first.kind}: ` : ''}${first.text}`
      : `${first.spec}${where}: has ${first.kind ? `${first.kind}: ` : ''}${first.text} happened?`
  const more = waits.length > 1 ? ` (+${waits.length - 1} more · skitterspec todo)` : ''
  return `${waits.length} wait${waits.length === 1 ? '' : 's'} to look at: ${what} · /spec-resume ${first.spec}${more}`
}

/**
 * `skitterspec spec-env wait happened|check <spec> [--phase N] [--on D | --in Nd] [--json]`
 * (feat-wait-reminders)
 *
 * Rewrites the dates on one `Blocked on:` line — the spec's, or phase N's —
 * and prints the new line. The engine does the arithmetic (Decision 4); the
 * skill commits the file.
 *
 *   happened [--on D]   the event the wait counts from happened on D (today
 *                       when omitted): `(after Nd)` becomes `(until D+N)`, and
 *                       any check date goes, since what it asked is answered.
 *   check --in Nd|--on D   ask again on that date: sets or replaces `(check D)`.
 *
 *   due                 this project's `ask` and `due` waits, as one line
 *                       (`--json`: each wait); reads only, always exits 0.
 *
 * Every refusal writes nothing and exits 1: no such line, no such phase, a
 * date that is not a calendar date, or `happened` on a wait with no
 * `(after Nd)` to start.
 */
function specEnvWait(dir, config, positional, flags = {}) {
  const [action, specArg] = positional
  const say = (obj, text) => process.stdout.write(flags.json ? JSON.stringify(obj, null, 2) + '\n' : text + '\n')
  // `due` reads, writes nothing and always exits 0: a hook asks it at every
  // session start, and a reminder that fails is a reminder not given.
  if (action === 'due') {
    const waits = waitsDue(dir, config, localDay(new Date()))
    const line = waitDueLine(waits)
    if (flags.json) say({ ok: true, waits, line }, '')
    else if (line) process.stdout.write(line + '\n')
    return
  }
  const refuse = (reason) => {
    process.exitCode = 1
    say({ ok: false, reason }, `spec-env wait: refused — ${reason}`)
  }
  if (!WAIT_ACTIONS.includes(action)) return refuse(`unknown action ${action || '(none)'} — use ${WAIT_ACTIONS.join(' or ')}`)
  let spec
  try {
    spec = resolveSpecWithWorktree(dir, config, specArg)
  } catch (err) {
    return refuse(`cannot tell which spec — ${err.message}`)
  }
  const today = localDay(new Date())
  let on = null
  if (flags.on !== undefined) {
    on = calendarDate(String(flags.on))
    if (!on) return refuse(`--on ${flags.on} is not a calendar date (YYYY-MM-DD)`)
  }
  let file = path.join(spec.path, '00-overview.md')
  let where = 'spec'
  if (flags.phase !== undefined) {
    if (!/^\d+$/.test(String(flags.phase))) return refuse(`--phase ${flags.phase} is not a phase number`)
    const n = Number(flags.phase)
    let names = []
    try {
      names = fs.readdirSync(spec.path)
    } catch {
      // An unreadable folder has no phase files; refused below.
    }
    const name = names.find((f) => /^\d{2}-.*\.md$/.test(f) && !f.startsWith('00-') && Number(f.slice(0, 2)) === n)
    if (!name) return refuse(`${spec.folder} has no phase ${n}`)
    file = path.join(spec.path, name)
    where = n
  }
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return refuse(`cannot read ${file}`)
  }
  const label = where === 'spec' ? spec.folder : `${spec.folder} phase ${where}`
  const b = parseBlockedOn(specHeaderValue(text, 'Blocked on'))
  if (!b) return refuse(`${label} has no Blocked on: line`)
  let next
  if (action === 'happened') {
    if (b.afterDays == null) return refuse(`${label} waits on no (after Nd) — nothing to start counting`)
    next = { ...b, until: addDays(on || today, b.afterDays), afterDays: null, check: null }
  } else {
    let when = on
    if (flags.in !== undefined) {
      if (on) return refuse('give --in or --on, not both')
      const m = /^(\d+)d$/.exec(String(flags.in))
      if (!m) return refuse(`--in ${flags.in} is not a number of days (e.g. 3d)`)
      when = addDays(today, Number(m[1]))
    }
    if (!when) return refuse('check needs --in Nd or --on D')
    next = { ...b, check: when }
  }
  const value = formatBlockedOn(next)
  const updated = setBlockedOn(text, value)
  if (updated === null) return refuse(`${label} has no Blocked on: line`)
  fs.writeFileSync(file, updated)
  say(
    { ok: true, spec: spec.folder, where, file, line: `> **Blocked on:** ${value}`, blocker: next },
    `spec-env wait ${action}: ${label}\n  file:  ${file}\n  line:  > **Blocked on:** ${value}`,
  )
}

// A spec folder's overview and phase files, or null when it has no overview.
function readSpecCopy(specDir) {
  let overview
  try {
    overview = fs.readFileSync(path.join(specDir, '00-overview.md'), 'utf8')
  } catch {
    return null
  }
  const phases = []
  for (const f of fs.readdirSync(specDir).filter((n) => /^(?!00-)\d{2}-.*\.md$/.test(n)).sort()) {
    try {
      phases.push({ n: Number(f.slice(0, 2)), text: fs.readFileSync(path.join(specDir, f), 'utf8') })
    } catch {
      // An unreadable phase file is left out, never counted as done or blocked.
    }
  }
  return { overview, phases }
}

/**
 * `skitterspec spec-env base [--json] [--use-fallback | --unpin]`
 *
 * Which branch is the base, how it was found, and — under `baseBranchPattern` —
 * every match newest-first plus the provisioned specs that forked from an older
 * one. It fetches first, because the resolver itself never does: a release
 * candidate cut since the last fetch is invisible to it.
 *
 * Bare, it lists only and always exits 0; the one thing it writes is deleting a
 * gap pin a match has retired. A failed fetch is reported and the listing
 * carries on from the refs already here.
 *
 * `--use-fallback` is the offer's command: it writes the gap pin
 * (`env/basepin.js`) when the pattern matches nothing and a fallback resolves.
 * `--unpin` removes it. Both exit 1 on a refusal, since a caller retries on 0.
 * A permanent pin stays a hand edit of `baseBranch`.
 */
function specEnvBase(dir, config, flags = {}) {
  if (flags.useFallback) return baseUseFallback(dir, config, flags)
  if (flags.unpin) return baseUnpin(dir, config, flags)

  const pattern = (config.baseBranchPattern || '').trim()
  const remote = baseRemote(config)
  const git = gitReader(dir)

  // No pattern: the base is today's chain, and there is nothing to fetch for —
  // origin/HEAD is not updated by a fetch.
  const fetch = fetchForPattern(dir, config)
  const pin = pattern ? readBasePin(dir, config) : null
  const { base, how, stalePin, refused } = describeBaseBranch(config, git, pin)
  const pinCleared = Boolean(flags.pinRetired) || (Boolean(stalePin) && clearBasePin(dir, config))

  let matches = []
  let forks = []
  if (pattern) {
    matches = patternMatches(git, config)
    const names = matches.map((m) => m.name)
    forks = provisionedBranches(dir, config).map(({ spec, branch }) => ({
      spec,
      forkedFrom: forkedFromMatch(git, config, names, branch),
    }))
  }

  const { json, lines } = planBaseReport({
    pattern,
    remote,
    base,
    how,
    fetch,
    matches,
    forks,
    pin,
    pinCleared,
    offer: refused ? refused.offer : null,
  })
  process.stdout.write(flags.json ? JSON.stringify(json, null, 2) + '\n' : lines.join('\n') + '\n')
}

// One answer for both pin verbs: a line of text, or `{ ok, ... }` as JSON.
function basePinAnswer(flags, ok, line, extra = {}) {
  if (!ok) process.exitCode = 1
  process.stdout.write(flags.json ? JSON.stringify({ ok, ...extra, message: line }, null, 2) + '\n' : line + '\n')
}

// WHAT WOULD FOOL THIS: an unfetched remote looks exactly like the gap — no
// branch matches in either case. So it fetches first and will not pin on a
// failed fetch: a pin made then could hold the base on the fallback while the
// next release branch already exists on the remote.
function baseUseFallback(dir, config, flags) {
  const pattern = (config.baseBranchPattern || '').trim()
  if (!pattern) {
    return basePinAnswer(flags, false, 'spec-env base: no baseBranchPattern is set — there is no gap to pin.')
  }
  const fetch = fetchForPattern(dir, config)
  if (fetch && !fetch.ok) {
    return basePinAnswer(
      flags,
      false,
      `spec-env base: fetch from ${baseRemote(config)} failed${fetch.reason ? ` (${fetch.reason})` : ''} — ` +
        `cannot tell whether a ${pattern} branch exists, so nothing was pinned.`,
    )
  }
  // null, not the attached pin: the question is whether the PATTERN matches.
  const { base, refused } = describeBaseBranch(config, gitReader(dir), null)
  if (base) {
    clearBasePin(dir, config)
    return basePinAnswer(flags, false, `spec-env base: ${base} matches ${pattern} — no gap to pin; it is the base.`, { base })
  }
  if (!refused || !refused.fallback) {
    return basePinAnswer(
      flags,
      false,
      `spec-env base: no branch matches ${pattern}, and no fallback resolves — set baseBranchFallback, ` +
        `or run git remote set-head ${baseRemote(config)} --auto.`,
    )
  }
  const pin = writeBasePin(dir, config, { base: refused.fallback, pattern })
  basePinAnswer(
    flags,
    true,
    `spec-env base: pinned ${pin.base} for the gap — no ${pattern} branch on ${baseRemote(config)}. ` +
      `It clears itself when one appears.`,
    { base: pin.base, pin },
  )
}

function baseUnpin(dir, config, flags) {
  const removed = clearBasePin(dir, config)
  basePinAnswer(flags, true, removed ? 'spec-env base: gap pin removed.' : 'spec-env base: no gap pin to remove.', { removed })
}

// Fetch the base's remote, but only where `baseBranchPattern` decides the base:
// the resolver reads remote-tracking refs and never the network, so a release
// candidate cut since the last fetch is invisible until something fetches. With
// no pattern nothing is fetched and every plan stays byte-identical.
// Returns null (no pattern) or { ok, reason }; never throws.
function fetchForPattern(dir, config) {
  if (!(config.baseBranchPattern || '').trim()) return null
  try {
    execFileSync('git', ['-C', dir, 'fetch', '--prune', baseRemote(config)], { stdio: ['ignore', 'ignore', 'pipe'] })
    return { ok: true, reason: null }
  } catch (error) {
    const stderr = error.stderr ? error.stderr.toString() : ''
    return { ok: false, reason: stderr.split('\n').map((l) => l.trim()).find(Boolean) || null }
  }
}

// One line for a plan whose fetch failed; nothing for one that worked or never
// ran. A failed fetch is not a refusal — the refs already here still resolve.
function fetchNote(verb, config, fetch) {
  if (!fetch || fetch.ok) return ''
  return (
    `spec-env ${verb}: fetch from ${baseRemote(config)} failed` +
    `${fetch.reason ? ` (${fetch.reason})` : ''} — resolving from the refs already here.\n`
  )
}

// Every remote branch matching `baseBranchPattern`, newest first by committer
// date, as { name, date } with the remote prefix stripped.
function patternMatches(git, config) {
  const pattern = (config.baseBranchPattern || '').trim()
  if (!pattern) return []
  const prefix = `refs/remotes/${baseRemote(config)}/`
  const out = git([
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname)%09%(committerdate:short)',
    `${prefix}${pattern}`,
  ])
  return (out || '')
    .split('\n')
    .map((line) => line.split('\t'))
    .filter(([ref]) => ref && ref.startsWith(prefix) && ref !== `${prefix}HEAD`)
    .map(([ref, date]) => ({ name: ref.slice(prefix.length), date: date || null }))
}

// Which pattern match `branch` forked from (see `forkMatch`), or null.
function forkedFromMatch(git, config, names, branch) {
  const prefix = `refs/remotes/${baseRemote(config)}/`
  return forkMatch(
    names,
    (name) => git(['merge-base', branch, `${prefix}${name}`]),
    (a, b) => git(['merge-base', '--is-ancestor', a, b]) !== null,
  )
}

// `{ from, to }` when a branch forked from an older pattern match than the base
// it is about to land on — the rc rolled while the spec was in flight. Null
// whenever the pattern did not choose the base (a pin is a deliberate choice,
// and no pattern means no roll), and on every cannot-tell.
function retargetFor(git, config, branch) {
  const { base, how } = describeBaseBranch(config, git)
  if (how !== 'pattern' || !base) return null
  const from = forkedFromMatch(git, config, patternMatches(git, config).map((m) => m.name), branch)
  return from && from !== base ? { from, to: base } : null
}

// Every provisioned spec with the branch its worktree has checked out. A
// worktree on a detached HEAD (a spec taken live) names no branch and is left
// out: there is nothing to compute a fork from, and saying nothing is the
// harmless answer.
function provisionedBranches(dir, config) {
  const list = gitReader(dir)(['worktree', 'list', '--porcelain'])
  const branchAt = new Map()
  let current = null
  for (const line of (list || '').split('\n')) {
    if (line.startsWith('worktree ')) current = path.resolve(line.slice('worktree '.length).trim())
    else if (line.startsWith('branch refs/heads/') && current) branchAt.set(current, line.slice('branch refs/heads/'.length))
  }
  return allSpecs(dir, config, new Set(branchAt.keys()), speclessMap(dir, config))
    .map((s) => ({ spec: s.folder, wt: path.resolve(s.worktreePath) }))
    .filter((s) => s.wt !== path.resolve(dir) && branchAt.has(s.wt))
    .map((s) => ({ spec: s.spec, branch: branchAt.get(s.wt) }))
    .sort((a, b) => a.spec.localeCompare(b.spec))
}

/**
 * `skitterspec spec-env stage [<spec>] [--json]`
 *
 * Which uncommitted paths belong to this spec, and which belong to someone else?
 *
 * `classifyDirtyTree` has answered that since the `/spec-start` gate was written,
 * but only `spec-env up` could reach it — so every skill that commits a spec
 * hand-wrote `git add specs/` instead, staging a DIRECTORY. With more than one
 * session writing into `specs/` at once that sweeps a colleague's in-progress
 * spec into this spec's commit, under this spec's ticket trailer. This verb is
 * how a skill asks instead of guessing.
 *
 * IT ACCUSES NOBODY. `foreign` is not a complaint and not a refusal — it is the
 * list of paths to leave alone. Nothing here exits non-zero and nothing here
 * writes.
 *
 * `owned` IS THE SPEC'S DOCUMENTS, NEVER ITS CODE. A phase's own implementation
 * lands in `foreign` — correctly, and this is the point: the commits this verb
 * exists to bound are the lifecycle ones (`chore(spec): complete <name>`), which
 * carry a status flip and a folder move and nothing else. A caller that staged
 * `owned` expecting a phase's work would commit the spec file alone and think it
 * had committed the feature.
 *
 * WHICH TREE IT READS: the one the caller is standing in, resolved from the
 * invocation cwd rather than from `dir` (which every subcommand re-anchors on
 * the primary checkout so worktree paths and the registry resolve identically).
 * That distinction is the whole point here: `/spec-complete` and `/spec-cancel`
 * run INSIDE the spec's worktree and must be told about that tree, while
 * `/spec-start` runs in the primary checkout and must be told about that one.
 * Re-anchoring would silently answer about the wrong checkout, so the tree read
 * is printed rather than assumed.
 */
// `spec-env checks [spec]` — run the project's `complete.checks` in the spec's
// worktree, for `/spec-complete` to relay before it lands. Always exits 0: the
// checks inform the completion and never stop it (`env/checks.js`).
function specEnvChecks(dir, config, specArg, flags = {}) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  const { runChecks, formatChecks } = require('./env/checks.js')
  const results = runChecks(config.complete.checks, { cwd: spec.projectPath || spec.worktreePath })
  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: spec.folder, checks: results }, null, 2) + '\n')
    return
  }
  process.stdout.write(formatChecks(spec.folder, results) + '\n')
}

// `spec-env selfcheck [spec] [--phase n]` — run the phase's `## Self-checks`
// from the spec's worktree, record each one's output beside its reviews, and
// tick the ones that passed (feat-run-self-checks). A `fail` exits 1, which is
// what stops an auto run; `cannot-tell` never does.
function specEnvSelfcheck(dir, config, specArg, flags = {}) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  const sc = require('./env/selfcheck.js')
  let n = flags.phase === undefined ? null : Number(flags.phase)
  if (n === null && spec.path) {
    // No phase named: the first one that is not done, as `/spec-next` reads it.
    const { parsePhase, phaseIsDone, phaseIsCancelled } = require('./env/resolve.js')
    try {
      for (const name of fs.readdirSync(spec.path).filter((x) => /^\d\d-.+\.md$/.test(x) && x !== '00-overview.md').sort()) {
        const text = fs.readFileSync(path.join(spec.path, name), 'utf8')
        if (phaseIsDone(text) || phaseIsCancelled(text) || !parsePhase(text, name)) continue
        n = Number(name.slice(0, 2))
        break
      }
    } catch {
      n = null
    }
  }
  if (!Number.isInteger(n) || n < 1) {
    process.stderr.write(`spec-env selfcheck: ${spec.folder} — no phase to check; name one with --phase <n>.\n`)
    process.exitCode = flags.phase === undefined ? 0 : 1
    return
  }
  const found = spec.path ? sc.readSelfChecks(spec.path, n) : null
  // Nobody could read the phase file: that is not "no checks", and not a fail.
  if (found === null) {
    process.stderr.write(`spec-env selfcheck: ${spec.folder} — phase ${n}'s file could not be read, so nothing was run.\n`)
    return
  }
  const t = Number(config.auto && config.auto.selfCheckTimeoutMs)
  const results = sc.runSelfChecks(found.checks, {
    // The spec's own tree where it has one; in checkout mode that is here.
    cwd: [spec.projectPath, spec.worktreePath].find((p) => p && fs.existsSync(p)) || dir,
    timeoutMs: Number.isInteger(t) && t > 0 ? t : sc.DEFAULT_TIMEOUT_MS,
    all: Boolean(flags.rerun),
  })
  let record = null
  if (results.length) {
    record = sc.writeRecord(reviewsDirFor(repoRootOf(dir, config), config), spec.folder, n, results, new Date().toISOString())
    sc.tickPassed(found.file, results)
  }
  const tally = sc.tally(results)
  if (flags.json) process.stdout.write(JSON.stringify({ spec: spec.folder, phase: n, ...tally, record, checks: results }, null, 2) + '\n')
  else process.stdout.write(sc.formatSelfChecks(spec.folder, n, results) + '\n')
  if (tally.fail) process.exitCode = 1
}

// `spec-env manual [spec]` — the open manual steps of the phase that owes them,
// each with its commands verbatim (feat-manual-steps-inline). `--script sh|ps`
// prints one script that runs them in order instead. The report, the review page
// and the hub all print this, so none of them can name a file in its place.
function specEnvManual(dir, config, specArg, flags = {}) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  const { manualSteps, formatManual, scriptFor, runAllCommands } = require('./env/manual.js')
  if (flags.results !== undefined) return specEnvManualResults(dir, spec, flags)
  // `--lint`: steps with no reason a person is needed. Advisory, exit 0 always.
  if (flags.lint) {
    const { openSteps, lintSteps, formatLint } = require('./env/manual.js')
    const steps = spec.path ? openSteps(spec.path) : null
    if (flags.json) process.stdout.write(JSON.stringify({ spec: spec.folder, steps, ...(steps ? lintSteps(steps) : { unjustified: null, globalKill: null }) }, null, 2) + '\n')
    else process.stdout.write(formatLint(spec.folder, steps) + '\n')
    return
  }
  const found = spec.path ? manualSteps(spec.path, { phase: flags.phase ?? null }) : null
  // Nobody could read the phase files: that is not "no steps".
  if (found === null) {
    process.stderr.write(`spec-env manual: ${spec.folder} — its phase files could not be read, so no steps can be listed.\n`)
    process.exitCode = 1
    return
  }
  if (flags.script) {
    if (flags.script !== 'sh' && flags.script !== 'ps') {
      process.stderr.write(`spec-env manual: --script takes sh or ps, not "${flags.script}".\n`)
      process.exitCode = 1
      return
    }
    const script = scriptFor(spec.folder, found, flags.script)
    if (!script) {
      process.stderr.write(`spec-env manual: ${spec.folder} — no open manual steps, so there is nothing to run.\n`)
      return
    }
    process.stdout.write(script)
    return
  }
  if (flags.json) {
    const out = { spec: spec.folder, phase: found.phase, steps: found.steps, commands: found.steps.length ? runAllCommands(spec.folder) : null }
    process.stdout.write(JSON.stringify(out, null, 2) + '\n')
    return
  }
  process.stdout.write(formatManual(spec.folder, found))
}

// `spec-env steps [spec] [--apply] [--json]` — what was sent from the spec
// page's Steps tab (feat-spec-page-questions phase 5): results, Done and
// Passed. Bare, it lists what is waiting; `--apply` writes it into the phase
// files (a tick, a result under its script, a proof's Actual and evidence) and
// never commits, so the skill that ran it commits and says the tick was the
// reader's. A store that will not parse is reported and nothing is applied.
//   steps wait <spec> --since <iso> [--timeout <s>]   wait for a press in the window (phase 7)
//   steps <spec> --claim-since <iso> [--json]          read every press in it
//   steps <spec> --judge <id> --verdict pass|fail|problem --why "<line>"
async function specEnvSteps(dir, config, positional, flags = {}) {
  const sub = positional[0] === 'wait' ? 'wait' : null
  const spec = resolveSpecWithWorktree(dir, config, sub ? positional[1] : positional[0])
  const steps = require('./env/steps.js')
  const out = reviewOutPath(dir, spec.folder)
  const say = (line) => process.stdout.write(`spec-env steps: ${line}\n`)
  const fail = (line) => {
    say(line)
    process.exitCode = 1
  }
  if (sub === 'wait') return specEnvStepsWait(spec, out, flags, say, fail)
  const read = steps.readSteps(out, spec.folder)
  if (read.corrupt) {
    if (flags.json) process.stdout.write(JSON.stringify({ spec: spec.folder, corrupt: true, entries: [] }, null, 2) + '\n')
    else process.stderr.write(steps.formatSteps(spec.folder, { corrupt: true }))
    process.exitCode = 1
    return
  }
  if (flags.claimSince) {
    // EVERY PRESS IN THE WINDOW IS READ. Unlike two verdicts, two presses choose
    // nothing between them: each is a step's, or a later attempt at one.
    const window = passesSince(read.store, flags.claimSince, steps.heldEntries)
    if (!window.usable) return say(`--claim-since ${flags.claimSince} is not a timestamp — nothing claimed`)
    const now = steps.readSteps(out, spec.folder)
    if (now.corrupt) return fail('the steps store is not readable JSON — nothing claimed')
    const { store, claimed } = steps.claimEntries(now.store, window.codes, { at: new Date().toISOString() })
    if (claimed.length) steps.writeSteps(out, store)
    const g = spec.path ? require('./env/manual.js').guide(spec.path) || [] : []
    const withAsk = claimed.map((e) => ({ ...e, expected: steps.expectedFor(g, e) }))
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, claimed: withAsk }, null, 2) + '\n')
      return
    }
    if (!claimed.length) return say(`no press has arrived since ${flags.claimSince} — nothing claimed`)
    process.stdout.write(steps.formatClaimed(spec.folder, withAsk))
    return
  }
  if (flags.judge) {
    const res = steps.judgeEntry(read.store, String(flags.judge), { verdict: flags.verdict, why: flags.why, at: new Date().toISOString() })
    if (!res.ok) return fail(`${spec.folder} — ${res.reason}; nothing recorded`)
    steps.writeSteps(out, res.store)
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, entry: res.entry }, null, 2) + '\n')
      return
    }
    return say(`${spec.folder} — ${res.entry.id} judged ${res.entry.verdict.kind}; the page shows it under the step`)
  }
  if (flags.applySteps) {
    if (!spec.path) {
      process.stderr.write(`spec-env steps: ${spec.folder} — its folder could not be found, so nothing was applied.\n`)
      process.exitCode = 1
      return
    }
    const res = steps.applySteps(spec.path, out, spec.folder)
    const rel = (f) => path.relative(spec.worktreePath || dir, f) || f
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, applied: res.applied, skipped: res.skipped, files: res.files.map(rel) }, null, 2) + '\n')
      return
    }
    process.stdout.write(steps.formatSteps(spec.folder, { applied: { ...res, files: res.files.map(rel) } }))
    return
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: spec.folder, waiting: steps.waitingEntries(read.store), entries: read.store.entries }, null, 2) + '\n')
    return
  }
  process.stdout.write(steps.formatSteps(spec.folder, { store: read.store }))
}

// The wait a run stopped at its steps ends on (decision 15): the review
// wait's loop over the steps store, every press held until it is claimed.
/**
 * Run a wait with its stamp beside the page (feat-turn-engine decision 7): the
 * stamp says a wait is running, so the page can tell "sent" from "nobody is
 * listening", and records the code it woke on, which the page shows as picked
 * up. A Ctrl-C or a kill that can be caught ends the stamp; one that cannot is
 * caught by the pid check when the stamp is read.
 */
async function stampedWait(out, kind, since, run) {
  const turn = require('./env/turn.js')
  turn.startWaitStamp(out, kind, { since })
  const onSignal = (sig) => {
    turn.endWaitStamp(out, kind)
    process.exit(sig === 'SIGINT' ? 130 : 143)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  let result = null
  try {
    result = await run()
    return result
  } finally {
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
    turn.endWaitStamp(out, kind, { code: result && result.state === 'arrived' ? result.code : null })
  }
}

async function specEnvStepsWait(spec, out, flags, say, fail) {
  const steps = require('./env/steps.js')
  if (!flags.since) return fail('--since <iso> is required — it is the window that decides which presses are yours')
  const timeoutMs = flags.timeout === undefined || flags.timeout === null ? null : Number(flags.timeout) * 1000
  if (timeoutMs !== null && !Number.isFinite(timeoutMs)) return fail(`--timeout ${flags.timeout} is not a number of seconds`)
  if (!flags.json) say(`${spec.folder} — waiting for a press sent since ${flags.since}`)
  const heartbeatMs = resolveHeartbeatMs(flags)
  const onHeartbeat =
    flags.json || heartbeatMs === 0
      ? null
      : ({ elapsedMs }) => process.stderr.write(`spec-env steps wait: ${spec.folder} — still waiting (${Math.round(elapsedMs / 60000)}m), window since ${flags.since}\n`)
  const result = await stampedWait(out, 'steps', flags.since, () => waitForPass(
    () => {
      const r = steps.readSteps(out, spec.folder)
      return { pending: r.store, corrupt: r.corrupt }
    },
    flags.since,
    { timeoutMs, onHeartbeat, heartbeatMs: heartbeatMs || WAIT_HEARTBEAT_MS, itemsOf: steps.heldEntries },
  ))
  // Several presses in the window are not a refusal here: claiming reads them all.
  const state = result.state === 'ambiguous' ? 'arrived' : result.state
  const count = result.state === 'ambiguous' ? result.count : result.state === 'arrived' ? 1 : 0
  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: spec.folder, since: flags.since, state, count }, null, 2) + '\n')
    return
  }
  if (state === 'arrived') {
    say(`${spec.folder} — ${count === 1 ? 'a press arrived' : `${count} presses arrived`}`)
    process.stdout.write(`  read them: skitterspec spec-env steps ${spec.folder} --claim-since ${flags.since}\n`)
  } else if (state === 'timeout') {
    say(`${spec.folder} — nothing sent within ${flags.timeout}s`)
  } else {
    fail(`--since ${flags.since} is not a timestamp — there is no window to wait in`)
  }
}

// `spec-env manual <spec> --results <file|->`: the run-all output, pasted back.
// Ticks the steps marked ok, keeps the output under the spec's `evidence/`,
// and prints what is still open. A failed or unrun step is not an error here:
// it is the answer, so the exit stays 0 unless nothing could be read.
function specEnvManualResults(dir, spec, flags) {
  const { applyResults, formatResults } = require('./env/manual.js')
  let pasted
  try {
    pasted = !flags.results || flags.results === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(flags.results), 'utf8')
  } catch (e) {
    process.stderr.write(`spec-env manual: could not read the results (${e.code || e.message}).\n`)
    process.exitCode = 1
    return
  }
  const res = spec.path ? applyResults(spec.path, pasted, { phase: flags.phase ?? null }) : null
  if (res === null) {
    process.stderr.write(`spec-env manual: ${spec.folder} — its phase files could not be read, so nothing was ticked.\n`)
    process.exitCode = 1
    return
  }
  // Absolute: the spec may live in a worktree this command was not run from.
  const rel = res.evidence
  if (flags.json) {
    const { steps, ...rest } = res
    process.stdout.write(JSON.stringify({ spec: spec.folder, ...rest, evidence: rel, open: steps || [] }, null, 2) + '\n')
    return
  }
  process.stdout.write(formatResults(spec.folder, res, rel))
}

function specEnvStage(dir, config, specArg, flags = {}, invokedFrom = dir) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)

  // The git root CONTAINING the caller, not the primary checkout. `git ls-files`
  // is scoped to its cwd, so reading from a subdirectory would list only that
  // subdirectory's untracked files and report the rest of the spec as absent.
  const git = gitReader(invokedFrom)
  // `path.resolve`d: git prints the toplevel with `/` on every platform
  // (`C:/Users/…` on Windows), and every other path here is an OS path.
  const top = git(['rev-parse', '--show-toplevel'])
  const tree = top ? path.resolve(top) : invokedFrom
  const paths = dirtyPaths(gitReader(tree))

  // Three states, not two (`.claude/rules/negative-checks.md` rule 4). A null
  // here is "nobody could look", never "clean" — so it must not become an empty
  // owned set, which a caller would stage happily and commit as nothing.
  if (paths === null) {
    if (flags.json) {
      process.stdout.write(
        JSON.stringify({
          spec: spec.folder,
          tree,
          owned: null,
          foreign: null,
          error: 'git could not be read',
        }) + '\n',
      )
      return
    }
    process.stdout.write(
      `spec-env stage: ${spec.folder} — git could not be read at ${tree}, so nothing was classified.\n` +
        '  This is not "clean": stage nothing on the strength of it.\n',
    )
    return
  }

  // Classified as git paths from the tree's ROOT, reported relative to the
  // PROJECT folder in it — what a pathspec is when run from where a session
  // stands. The same thing at the root of a repo (feat-subfolder-project).
  const prefix = prefixOf(config)
  // The same reader the page uses, so an epic stages the members it shows.
  const split = classifyDirtyTree(spec, paths, config, { readFile: treeReader(tree) })
  const owned = split.owned.map((p) => projectRelative(p, prefix))
  const foreign = split.foreign.map((p) => projectRelative(p, prefix))
  const treeShown = prefix ? projectIn(tree, prefix) : tree

  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: spec.folder, tree: treeShown, owned, foreign }) + '\n')
    return
  }

  const out = [
    `spec-env stage: ${spec.folder} — ${owned.length} owned, ${foreign.length} foreign`,
    `  tree:  ${treeShown}`,
  ]
  // An empty list is omitted rather than printed under its heading: a heading
  // with nothing beneath it reads as a finding.
  if (owned.length) {
    out.push('', `  owned (${spec.folder}'s — safe to commit):`)
    for (const p of owned) out.push(`    ${p}`)
  }
  if (foreign.length) {
    out.push('', '  foreign (not this spec\'s — leave them alone):')
    for (const p of foreign) out.push(`    ${p}`)
  }
  if (!owned.length && !foreign.length) {
    out.push('', '  nothing uncommitted.')
  }
  process.stdout.write(out.join('\n') + '\n')
}

/**
 * The tree and the file set behind `review --docs`: this spec's own uncommitted
 * documents, in the checkout the caller is standing in.
 *
 * It is `stage`'s split, reused rather than re-derived — same tree resolution,
 * same `classifyDirtyTree`. THE `owned` HALF IS WHAT MAKES THIS SAFE TO RENDER:
 * a checkout is shared by every session standing in it, so the uncommitted tree
 * routinely holds spec documents this spec has no claim on. Rendering the tree
 * would put them on this page, and a committing verdict here would then commit
 * them under this spec's ticket.
 *
 * WHAT WOULD FOOL THIS: nothing, for a path outside the spec's folder that the
 * project declared a companion — those are owned by construction. What it
 * cannot see is a document belonging to this spec that is already committed:
 * `dirtyPaths` answers about the uncommitted tree only, so a spec whose files
 * are all committed renders as nothing to review rather than as its own text.
 * That is the intended reading — there is no change to review — and it is why
 * the empty case says so instead of drawing an empty page.
 *
 * Three states, never two (`.claude/rules/negative-checks.md` rule 4). A git
 * that could not be read is `cannot tell`, and must not become an empty file
 * set: an empty set renders a page saying nothing changed, which is the one
 * reading that is certainly wrong.
 *
 * @returns {{tree: string, owned: string[]}|{error: string}}
 */
function resolveSpecDocs(config, spec, invokedFrom) {
  const git = gitReader(invokedFrom)
  // `path.resolve`d: git prints the toplevel with `/` on every platform
  // (`C:/Users/…` on Windows), and every other path here is an OS path.
  const top = git(['rev-parse', '--show-toplevel'])
  const tree = top ? path.resolve(top) : invokedFrom
  // THE CLASSIFICATION IS SHARED with the review server's route for the same
  // spec (`specDocsIn`), so the served page and the written page cannot
  // disagree about which files they show. This function adds only the wording.
  const found = specDocsIn(tree, spec, config, gitReader(tree))
  if (found.error) {
    return {
      error:
        `git could not be read at ${tree}, so ${spec.folder}'s documents were not classified — ` +
        'nothing rendered. This is not "nothing to review".',
    }
  }
  if (found.empty) {
    return {
      error: `${spec.folder} has no uncommitted documents in ${tree} — nothing to review.`,
    }
  }
  return found
}

/**
 * Write a self-contained HTML review of a spec's diff.
 *
 * Read entirely through `git -C <worktreePath>` — the caller's shell never moves,
 * which is the whole point: the work being reviewed lives in a worktree, and the
 * terminal is somewhere else (often a phone). Two shapes: the uncommitted working
 * tree (the default — "what did this phase just do") and `--branch` (everything
 * since the base branch — "what does this whole spec do").
 */
// How a judged verdict reads on the `notes:` line. The refused case leads with
// the word `refused` rather than burying it after the reason, because the one
// thing the reader must take away is that the approval did not happen.
function verdictSaid(v) {
  if (!v.honoured) return `commit refused — ${v.reason}`
  // A committing verdict names what it hands off to, because that is the next
  // thing that will happen to the repo and the reader should see it coming.
  if (v.effective === 'commit') return `committing with ${v.commitWith}`
  if (v.effective === 'commit-continue') return `committing with ${v.commitWith}, then the next phase`
  // EVERY COMMITTING VERDICT NEEDS A LINE HERE, and the fall-through below is
  // why: a verdict this function does not know reads as `discuss first`, so a
  // reader who pressed a green button would be told their review ended in a
  // conversation. Adding one to `COMMITTING` and not to this list is silent.
  if (v.effective === 'commit-start') return `committing with ${v.commitWith}, then putting it in flight`
  if (v.effective === 'commit-land') return `committing with ${v.commitWith}, then landing`
  // These three end an autonomous run, whose phases are already committed, so
  // they name the exit and no commit.
  if (v.effective === 'complete') return 'completing the spec'
  if (v.effective === 'push') return 'pushing the branch'
  if (v.effective === 'pr') return 'opening a PR'
  // Names what it does NOT do, because the reader of a mid-run page has just
  // pressed a green button and must not read it as a commit.
  if (v.effective === 'continue') return 'read — carrying on, nothing committed'
  if (v.effective === 'changes') return 'changes requested'
  return 'discuss first'
}

/**
 * Resolve the spec and its page path for a gate verb, or say why not.
 *
 * Shared by `arm`, `gate` and `skip` so all three answer about the same
 * sidecar the render writes beside the page — `--out` moves them together, and
 * a gate keyed to a different path than its page is a gate nobody can clear.
 *
 * It never throws. Resolution failure is a cannot-tell for these verbs, not an
 * error: `gate --check` is called by a commit hook, and a hook that fails on a
 * repo it could not resolve would block every commit in it.
 */
/**
 * Is this spec being cancelled, in its own worktree? The gate's one allowance
 * for a commit that abandons the work under review.
 *
 * A POSITIVE SIGNAL, AND ONLY THE MOVE (`.claude/rules/negative-checks.md`
 * rule 1): the spec's folder stands in `cancelled/` AND in no other bucket.
 * `/spec-cancel` `git mv`s it, so both halves hold; a folder merely copied into
 * `cancelled/` beside the live one fails the second half and is refused, or a
 * one-line copy would be a way past every review.
 *
 * WHAT WOULD FOOL THIS: a spec moved to `cancelled/` by hand, never cancelled
 * on the tracker. That still abandons the bucket the work lives in, and the
 * commit that records it is the cancel in all but name. Anything unreadable
 * answers false, which keeps the refusal.
 */
function cancelledInTree(config, spec) {
  try {
    const tree = spec && spec.worktreePath
    if (!tree || !fs.existsSync(tree)) return false
    let cancelled = false
    for (const root of rootsOf(config)) {
      for (const bucket of ['backlog', 'in-progress', 'complete', 'cancelled']) {
        const p = path.join(tree, ...root.dir.split('/'), bucket, spec.folder, '00-overview.md')
        if (!fs.existsSync(p)) continue
        if (bucket !== 'cancelled') return false
        cancelled = true
      }
    }
    return cancelled
  } catch {
    return false
  }
}

/**
 * The spec live in the primary checkout, when `from` is that checkout — or
 * null.
 *
 * A POSITIVE SIGNAL, BOTH HALVES (`.claude/rules/negative-checks.md` rule 1):
 * the live receipt names a spec and a branch, AND `from` is the primary
 * checkout itself standing on that branch. A receipt left behind after the
 * checkout moved on, a branch switched by hand with no receipt, or a command
 * run from any worktree all answer null, which leaves the gate exactly as it
 * was. Anything unreadable answers null too: the hook allows on cannot-tell.
 */
function livePrimarySpec(dir, config, from) {
  try {
    const receipt = readReceipt(dir, config)
    if (!receipt || !receipt.spec || !receipt.branch) return null
    const git = gitReader(from)
    const top = git(['rev-parse', '--show-toplevel'])
    const root = repoRootOf(dir, config)
    if (!top || fs.realpathSync.native(top) !== fs.realpathSync.native(root)) return null
    return currentBranch(git) === receipt.branch ? String(receipt.spec) : null
  } catch {
    return null
  }
}

function gateTarget(dir, config, specArg) {
  try {
    const spec = resolveSpecWithWorktree(dir, config, specArg)
    return { spec, out: reviewOutPath(dir, spec.folder), reason: null }
  } catch (err) {
    return { spec: null, out: null, reason: err.message }
  }
}

/**
 * `review wait` — block until a verdict arrives, so nobody has to improvise it.
 *
 * THE COMMAND EXISTS BECAUSE THE WAIT DID NOT. The skills said "watch the
 * pending store and end your turn", so every run wrote its own watcher in
 * shell — and one of them wrote `[ "$x" \> "$y" ]`, which is valid bash and a
 * syntax error in zsh. It could never be true, spun for five minutes, and
 * looked exactly like patience the whole time.
 *
 * So this says it started. A caller can then tell a live wait from a dead one,
 * which is the one thing none of the improvised watchers could offer.
 *
 * It is a WAIT and not a claim: the pass is left in the holding area for
 * `--claim-since` to take, so the rule that a pass is never claimed without a
 * person asking (`/spec-diff` §0) is untouched by anything here.
 */
/**
 * How often the wait says it is alive, in ms. `0` disables it.
 *
 * Three states, not two (`.claude/rules/negative-checks.md` rule 4): a value
 * that is not a number is a cannot-tell, and it takes the DEFAULT rather than
 * disabling — being wrong that way costs a line of stderr nobody reads, where
 * the opposite silently removes the thing keeping the wait alive.
 */
function resolveHeartbeatMs(flags) {
  if (flags.heartbeat === undefined || flags.heartbeat === null) return WAIT_HEARTBEAT_MS
  const seconds = Number(flags.heartbeat)
  if (!Number.isFinite(seconds) || seconds < 0) return WAIT_HEARTBEAT_MS
  return seconds * 1000
}

/**
 * Every this-many re-arms the stack is printed again. Default 5, `0` disables.
 * A value that is not a whole number takes the DEFAULT rather than disabling
 * (`.claude/rules/negative-checks.md` rule 4), the same as `--heartbeat`.
 */
function resolveReshowEvery(flags) {
  if (flags.reshowEvery === undefined || flags.reshowEvery === null) return WAIT_RESHOW_EVERY
  const n = Number(flags.reshowEvery)
  if (!Number.isInteger(n) || n < 0) return WAIT_RESHOW_EVERY
  return n
}

/**
 * The review server that is running, read and never touched — or null.
 *
 * NOT `ensureReviewServer`. That one adopts, and where a server is stale it
 * replaces it, and a re-show that restarted the server would kill the link
 * open on the reader's phone in order to remind them of it. This reads the
 * pidfile and the settings and stops there.
 *
 * WHAT WOULD FOOL THIS: a pidfile left by a crash names a pid the OS may have
 * reused for something else. `isAlive` cannot tell those apart, so the URL it
 * offers could point at nothing — the same blind spot every adopt has, and the
 * cost is a dead link in a reminder, never a lost pass.
 */
function readRunningReviewServer(dir, config) {
  const abs = (rel) => path.resolve(dir, rel)
  const settingsFile = `${stateDirLabel(config)}/review-serve.json`
  const proc = serveProcFor(config, abs(settingsFile), { root: dir })
  const pid = readPid(abs(proc.pidFile))
  if (!pid || !isAlive(pid)) return null
  let settings = null
  try {
    settings = JSON.parse(fs.readFileSync(abs(settingsFile), 'utf-8'))
  } catch {
    return null
  }
  if (!settings || !settings.port) return null
  return {
    port: settings.port,
    token: settings.token || null,
    loopback: settings.host === '127.0.0.1' || settings.host === 'localhost',
  }
}

/**
 * The stack a re-show prints: the same tiers and `live` a render reports, from
 * the same functions, with nothing rendered and nothing started.
 */
async function reshowStack(dir, config, spec, out) {
  const cfg = config
  const up = readRunningReviewServer(dir, cfg)
  const served = up ? reviewServedUrls(up, offerableLanAddresses(), spec.folder) : null
  const reader = resolveReader(cfg, process.env, process.platform)
  const direct = handedTiers(cfg, reviewTierStack({ served, fileUrl: reviewFileUrl(out), config: cfg, reader }), out, spec.folder)
  // The same hub stack the render printed; a re-show starts nothing.
  const viaHub = await hubStackFor(dir, cfg, spec.folder, { served, directTiers: direct, reader, start: false })
  const tiers = viaHub.tiers || direct
  let live = null
  try {
    const primaryState = assertPrimaryOnMain(cfg, gitReader(dir))
    live = liveStateFor(
      spec,
      liveContext(dir, cfg, spec, { onBase: primaryState.onBase, primaryBranch: primaryState.branch }),
    )
  } catch {
    // Cannot tell whether it is live — print no line rather than a wrong one.
    live = null
  }
  return { tiers, live }
}

// `spec-env ask` — a question put to the reader part-way through a run,
// answered on the spec's page or in the tab (feat-spec-page-questions).
//
//   ask <spec> --file <q.json|->             post a question
//   ask <spec> [--json]                      list its questions
//   ask wait <spec> --since <iso>            wait for a page answer in the window
//   ask answer <spec> <id> --option|--text   record the tab's answer
//   ask <spec> --claim-since <iso> | --claim <code>   claim one answer
//
// Every refusal names why and writes nothing; a store that will not parse is
// reported and never written over.
/**
 * `spec-env turn post <spec> --file <turn.json> [--reply <text> --changed]`
 * and `spec-env turn show <spec> [--json]` (feat-turn-engine). The agent posts
 * its message and the items in order; the engine derives each item's state
 * from the answer files and writes the turn beside the review page.
 */
async function specEnvTurn(dir, config, positional, flags) {
  const turn = require('./env/turn.js')
  const sub = positional[0]
  const say = (line) => process.stdout.write(`spec-env turn: ${line}\n`)
  const fail = (line) => {
    say(line)
    process.exitCode = 1
  }
  if (sub !== 'post' && sub !== 'show') return fail('usage: spec-env turn post <spec> --file <turn.json> [--reply "<text>" --changed] | turn show <spec> [--json]')
  let spec
  try {
    spec = resolveSpecWithWorktree(dir, config, positional[1])
  } catch (err) {
    // A name that no longer resolves but already has a turn on disk: a
    // specless branch that `down` forgot, whose closing reply is still owed
    // (bug-turn-after-teardown). Only a plain name, so it cannot reach out of
    // the reviews folder, and only with a turn posted, so a typo still refuses.
    const name = typeof positional[1] === 'string' ? positional[1] : ''
    const posted = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && turn.readTurn(reviewOutPath(dir, name, flags.out), name).present
    if (!posted) return fail(err.message)
    spec = { folder: name, path: null }
  }
  const out = reviewOutPath(dir, spec.folder, flags.out)
  const prev = turn.readTurn(out, spec.folder)
  if (prev.corrupt) return fail(`${turn.turnPath(out)} is not readable JSON — move it aside; nothing was changed`)

  if (sub === 'show') {
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, turn: prev.store }, null, 2) + '\n')
      return
    }
    process.stdout.write(turn.formatTurn(spec.folder, prev.store))
    return
  }

  if (flags.file === undefined) return fail('post needs --file <turn.json> (or --file - to read stdin)')
  let raw
  try {
    raw = JSON.parse(!flags.file || flags.file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(flags.file), 'utf8'))
  } catch (err) {
    return fail(`the turn is not readable JSON (${err.message}); nothing was posted`)
  }
  const v = turn.validateTurn(raw)
  if (!v.ok) return fail(`${v.reason}; nothing was posted`)
  const at = new Date().toISOString()
  const rep = turn.shapeReply(typeof flags.reply === 'string' ? flags.reply : null, flags.changed === true, at)
  if (rep.reason) return fail(`${rep.reason}; nothing was posted`)
  if (flags.changed && !rep.reply) return fail('--changed goes with --reply, which says what changed; nothing was posted')
  const ctx = turn.turnContext(out, spec.folder, spec.path || null)
  for (const it of v.turn.items) {
    const why = turn.unresolved(it, ctx)
    if (why) return fail(`${it.id}: ${why}; nothing was posted`)
  }
  const next = turn.deriveTurn(v.turn, prev.store, ctx, { at, spec: spec.folder, reply: rep.reply })
  turn.writeTurn(out, next)
  // The thread's copy (feat-hub-thread decision 2): turn.json is rewritten on
  // every post, so this line is what keeps an earlier turn readable.
  require('./env/thread.js').appendThread(out, { kind: 'turn', at, turn: next.turn, by: next.by, message: next.message, reply: next.reply, next: next.next, items: next.items })
  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: spec.folder, turn: next }, null, 2) + '\n')
    return
  }
  process.stdout.write(turn.formatTurn(spec.folder, next))
}

// `spec-env needs <spec> [--json]` (feat-agent-feed): what the spec waits on
// from a person, oldest first, read from the stores its page answers into.
function specEnvNeeds(dir, config, specArg, flags = {}) {
  const { readNeeds, formatNeeds } = require('./env/needs.js')
  let spec
  try {
    spec = resolveSpecWithWorktree(dir, config, specArg)
  } catch (err) {
    process.stdout.write(`spec-env needs: ${err.message}\n`)
    process.exitCode = 1
    return
  }
  const result = readNeeds(dir, config, spec, { hostState: typeof flags.hostState === 'string' ? path.resolve(flags.hostState) : null })
  process.stdout.write((flags.json ? JSON.stringify(result, null, 2) : formatNeeds(result)) + '\n')
}

async function specEnvAsk(dir, config, positional, flags) {
  const ask = require('./env/ask.js')
  const sub = positional[0] === 'wait' || positional[0] === 'answer' ? positional[0] : null
  const specArg = sub ? positional[1] : positional[0]
  const say = (line) => process.stdout.write(`spec-env ask: ${line}\n`)
  const fail = (line) => {
    say(line)
    process.exitCode = 1
  }
  let spec
  try {
    spec = resolveSpecWithWorktree(dir, config, specArg)
  } catch (err) {
    return fail(err.message)
  }
  const out = reviewOutPath(dir, spec.folder, flags.out)
  const file = ask.questionsPath(out)
  const now = () => new Date().toISOString()
  const read = () => ask.readQuestions(out, spec.folder)
  const unreadable = () => fail(`${file} is not readable JSON — move it aside rather than losing the questions it holds; nothing was changed`)

  if (sub === 'wait') {
    if (!flags.since) return fail('--since <iso> is required — it is the window that decides which answer is yours')
    const timeoutMs = flags.timeout === undefined || flags.timeout === null ? null : Number(flags.timeout) * 1000
    if (timeoutMs !== null && !Number.isFinite(timeoutMs)) return fail(`--timeout ${flags.timeout} is not a number of seconds`)
    if (!flags.json) say(`${spec.folder} — waiting for an answer sent since ${flags.since}`)
    const heartbeatMs = resolveHeartbeatMs(flags)
    const onHeartbeat =
      flags.json || heartbeatMs === 0
        ? null
        : ({ elapsedMs }) =>
            process.stderr.write(`spec-env ask wait: ${spec.folder} — still waiting (${Math.round(elapsedMs / 60000)}m), window since ${flags.since}\n`)
    const result = await stampedWait(out, 'ask', flags.since, () => waitForPass(
      () => {
        const r = read()
        return { pending: r.store, corrupt: r.corrupt }
      },
      flags.since,
      { timeoutMs, onHeartbeat, heartbeatMs: heartbeatMs || WAIT_HEARTBEAT_MS, itemsOf: ask.heldAnswers },
    ))
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, since: flags.since, ...result }, null, 2) + '\n')
      return
    }
    if (result.state === 'arrived') {
      say(`${spec.folder} — an answer arrived`)
      process.stdout.write(`  arrived: ${result.code}\n  claim it: skitterspec spec-env ask ${spec.folder} --claim-since ${flags.since}\n`)
    } else if (result.state === 'ambiguous') {
      say(`${spec.folder} — ${result.count} answers arrived in that window; claim one by its code rather than guessing`)
    } else if (result.state === 'timeout') {
      say(`${spec.folder} — no answer within ${flags.timeout}s`)
    } else {
      fail(`--since ${flags.since} is not a timestamp — there is no window to wait in`)
    }
    return
  }

  const r = read()
  if (r.corrupt) return unreadable()

  if (sub === 'answer') {
    const id = positional[2]
    if (!id) return fail('name the question: ask answer <spec> <id> --option <value> | --text "<words>"')
    const res = ask.answerQuestion(r.store, { id, option: flags.option ?? null, text: flags.text ?? null, at: now(), via: 'tab' })
    if (!res.ok) return fail(`${spec.folder} — ${res.reason}; nothing recorded`)
    ask.writeQuestions(out, res.store)
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, ...ask.answerPayload(res.question) }, null, 2) + '\n')
      return
    }
    say(`${spec.folder} — ${id} answered from the tab; it is closed on the page`)
    return
  }

  if (flags.claim || flags.claimSince) {
    let code = flags.claim
    if (!code) {
      const window = passesSince(r.store, flags.claimSince, ask.heldAnswers)
      if (!window.usable) return say(`--claim-since ${flags.claimSince} is not a timestamp — nothing claimed`)
      if (window.codes.length === 0) return say(`no answer has arrived since ${flags.claimSince} — nothing claimed`)
      // `--all` CLAIMS EVERY ANSWER IN THE WINDOW, for a batch of questions
      // posted together (the grill). That chooses nothing: the first answer to
      // a question wins, so each one here answers a different question. Without
      // it, two in one window stay a refusal, as a pass's do.
      if (flags.allAnswers) {
        let store = r.store
        const claimed = []
        for (const c of window.codes) {
          const one = ask.claimAnswer(store, c, { at: now() })
          if (!one.question) continue
          store = one.store
          claimed.push(ask.answerPayload(one.question))
        }
        ask.writeQuestions(out, store)
        const open = ask.openQuestions(store).map((q) => q.id)
        if (flags.json) {
          process.stdout.write(JSON.stringify({ spec: spec.folder, claimed, open }, null, 2) + '\n')
          return
        }
        say(`${spec.folder} — claimed ${claimed.length} answer${claimed.length === 1 ? '' : 's'}${open.length ? `; still open: ${open.join(', ')}` : ''}`)
        for (const a of claimed) process.stdout.write(ask.formatClaimed(store.questions.find((q) => q.id === a.id)))
        return
      }
      if (window.codes.length > 1) return say(`${window.codes.length} answers arrived in that window — claim one by its code rather than guessing between them, or pass --all for a batch`)
      code = window.codes[0]
    }
    const claimed = ask.claimAnswer(r.store, String(code).trim(), { at: now() })
    if (!claimed.question) return say(`no unclaimed answer has code ${code} — nothing claimed`)
    ask.writeQuestions(out, claimed.store)
    const payload = ask.answerPayload(claimed.question)
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, claimed: payload }, null, 2) + '\n')
      return
    }
    say(`${spec.folder} — claimed ${payload.code}`)
    process.stdout.write(ask.formatClaimed(claimed.question))
    return
  }

  if (flags.file !== undefined) {
    let raw
    try {
      raw = JSON.parse(!flags.file || flags.file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(flags.file), 'utf8'))
    } catch (e) {
      return fail(`could not read the question (${e.code || e.message})`)
    }
    const v = ask.validateQuestion(raw)
    if (!v.ok) return fail(`${v.reason}; nothing asked`)
    const at = now()
    const added = ask.addQuestion(r.store, v.question, { at })
    ask.writeQuestions(out, added.store)
    if (flags.json) {
      process.stdout.write(JSON.stringify({ spec: spec.folder, asked: added.question, since: at }, null, 2) + '\n')
      return
    }
    say(`${spec.folder} — asked ${added.question.id}`)
    process.stdout.write(ask.formatQuestion(spec.folder, added.question))
    process.stdout.write(
      `  wait:   skitterspec spec-env ask wait ${spec.folder} --since ${at}\n` +
        `  answer: skitterspec spec-env ask answer ${spec.folder} ${added.question.id} --option <value>${added.question.free ? ' | --text "<words>"' : ''}\n`,
    )
    return
  }

  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: spec.folder, questions: r.store.questions }, null, 2) + '\n')
    return
  }
  const open = ask.openQuestions(r.store)
  if (!open.length) return say(`${spec.folder} — no open questions`)
  say(`${spec.folder} — ${open.length} open question${open.length === 1 ? '' : 's'}`)
  for (const q of open) process.stdout.write(ask.formatQuestion(spec.folder, q))
}

async function specEnvReviewWait(dir, config, specArg, flags) {
  let spec
  try {
    spec = resolveSpecWithWorktree(dir, config, specArg)
  } catch (err) {
    process.stdout.write(`spec-env review wait: ${err.message}\n`)
    process.exitCode = 1
    return
  }

  // A WINDOW IS REQUIRED, and an absent one is not an open one. Without it
  // there is no way to tell this sitting's pass from a stranger's, and waiting
  // for "any pass at all" is how one gets swept up.
  if (!flags.since) {
    process.stdout.write(
      'spec-env review wait: --since <iso> is required — it is the window that decides which pass is yours\n',
    )
    process.exitCode = 1
    return
  }

  const out = reviewOutPath(dir, spec.folder, flags.out)
  const timeoutMs =
    flags.timeout === undefined || flags.timeout === null ? null : Number(flags.timeout) * 1000
  if (timeoutMs !== null && !Number.isFinite(timeoutMs)) {
    process.stdout.write(`spec-env review wait: --timeout ${flags.timeout} is not a number of seconds\n`)
    process.exitCode = 1
    return
  }

  // SAID BEFORE THE FIRST POLL, not after it. The whole point is that a caller
  // knows the wait is running; a line printed on the way out would arrive only
  // for the waits that already worked.
  //
  // WHICH START THIS IS, counted per window. A wait that dies is re-armed on the
  // same `--since`, and every re-arm leaves a trace in the conversation, so
  // after enough of them the banner and its links have scrolled out of sight.
  // Every `reshowEvery`th re-arm prints the stack again, read-only, for the
  // skill to relay as the banner.
  const reshowEvery = resolveReshowEvery(flags)
  const started = recordWaitStart(out, spec.folder, flags.since)
  const rearm = started ? started.rearm : null
  const reshow = reshowDue(rearm, reshowEvery)
  const stack = reshow ? await reshowStack(dir, config, spec, out) : null

  if (!flags.json) {
    process.stdout.write(
      `spec-env review wait: ${spec.folder} — waiting for a verdict sent since ${flags.since}` +
        `${timeoutMs === null ? '' : ` (up to ${flags.timeout}s)`}` +
        `${rearm ? ` (re-arm ${rearm})` : ''}\n` +
        (stack
          ? `  re-show: banner (re-arm ${rearm})\n` +
            reviewStackText(stack.tiers) +
            (liveStateLine(stack.live) ? `${liveStateLine(stack.live)}\n` : '')
          : ''),
    )
  }

  // THE HEARTBEAT GOES TO STDERR, and that is the whole reason it is safe.
  // Stdout is the result a backgrounded caller parses and, under a monitor,
  // every stdout line becomes a notification — so a proof-of-life line there
  // would either corrupt the answer or wake somebody every five minutes.
  // Stderr reaches the output file and raises neither.
  //
  // SUPPRESSED UNDER `--json`, which has one machine-readable payload and must
  // not grow a second stream beside it.
  const heartbeatMs = resolveHeartbeatMs(flags)
  const onHeartbeat =
    flags.json || heartbeatMs === 0
      ? null
      : ({ elapsedMs }) => {
          process.stderr.write(
            `spec-env review wait: ${spec.folder} — still waiting (${Math.round(elapsedMs / 60000)}m), ` +
              `window since ${flags.since}\n`,
          )
        }

  const result = await stampedWait(out, 'review', flags.since, () => waitForPass(() => readPending(out, spec.folder), flags.since, {
    timeoutMs,
    onHeartbeat,
    heartbeatMs: heartbeatMs || WAIT_HEARTBEAT_MS,
  }))

  if (flags.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          spec: spec.folder,
          since: flags.since,
          rearm,
          reshow,
          ...(stack ? { tiers: stack.tiers, live: stack.live } : {}),
          ...result,
        },
        null,
        2,
      )}\n`,
    )
  }

  if (result.state === 'arrived') {
    if (!flags.json) {
      process.stdout.write(
        `  arrived: ${result.code}\n` +
          `  claim it: skitterspec spec-env review ${spec.folder} --claim-since ${flags.since}\n`,
      )
    }
    return
  }

  process.exitCode = 1
  if (flags.json) return

  if (result.state === 'unusable') {
    process.stdout.write(`  --since ${flags.since} is not a timestamp — nothing to wait inside\n`)
    return
  }
  if (result.state === 'ambiguous') {
    // NAMES THE COUNT, NEVER THE CODES — the same silence `--claim-since` keeps.
    // Two in one window is two sittings or two people, and the operator has the
    // codes; printing them here would hand a guesser the answer.
    process.stdout.write(
      `  ${result.count} passes arrived in that window — claim one by its code rather than guessing\n`,
    )
    return
  }
  process.stdout.write('  timed out — no verdict arrived in the window\n')
}

// `review arm` — a phase ended, and its diff is now owed a verdict.
function specEnvReviewArm(dir, config, specArg, flags) {
  const target = gateTarget(dir, config, specArg)
  if (!target.spec) {
    // Arming is a best-effort half of a phase ending; the phase is still built.
    process.stdout.write(`spec-env review arm: cannot tell which spec — ${target.reason}\n`)
    return
  }
  const read = readGate(target.out, target.spec.folder)
  if (read.corrupt) {
    // Same rule as every other sidecar: never write over a file we could not
    // read. Here that also means never claiming to have armed something.
    process.stdout.write(
      `spec-env review arm: ${reviewGatePath(target.out)} is not readable JSON — ` +
        'move it aside rather than losing the history it holds.\n',
    )
    return
  }
  const phase = flags.phase === undefined ? null : flags.phase
  const before = read.gate
  const gate = armGate(before, { at: new Date().toISOString(), phase })
  writeGate(target.out, gate)
  const again = before.armed && gate.armedAt === before.armedAt
  // THE POSTED TURN, READ AGAIN (bug-rearmed-review-shown-done): the turn is
  // posted before the gate is armed, so a review this arming re-opens is
  // still drawn as answered. Best-effort: an unreadable or absent turn is
  // left alone, and the gate is armed either way.
  try {
    const turn = require('./env/turn.js')
    const posted = turn.readTurn(target.out, target.spec.folder)
    if (posted.present && !posted.corrupt && posted.store) {
      const fresh = turn.refreshTurn(posted.store, turn.turnContext(target.out, target.spec.folder, target.spec.path || null))
      if (fresh) turn.writeTurn(target.out, fresh)
    }
  } catch {
    // Arming is the obligation; the page catching up is a convenience.
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: target.spec.folder, armed: true, armedAt: gate.armedAt, phase: gate.phase, alreadyArmed: again }, null, 2) + '\n')
    return
  }
  process.stdout.write(
    `spec-env review arm: ${target.spec.folder} is awaiting a verdict` +
      `${gate.phase ? ` (phase ${gate.phase})` : ''}` +
      `${again ? ' — already was, since ' + String(gate.armedAt).slice(0, 19) : ''}\n`,
  )
}

/**
 * The auto review gate for a spec (feat-auto-review-gate): read the run
 * record, the reviewers' reading beside the checks, and the diff now in the
 * spec's worktree, and ask `autogate.autoGateState`. Never throws.
 *
 * The diff is collected exactly as the phase-end render collects it (working
 * tree against HEAD, in the worktree), so a hash match means the commit is of
 * the diff the reviewers read. Collected only when the gate applies: every
 * commit in a repo with no reviewers, or no auto run, costs nothing.
 */
function autoGateFor(dir, config, spec, out) {
  const stateDir = path.join(dir, stateDirLabel(config))
  const read = readRun(stateDir, spec.folder)
  const base = { config, record: read.record, corrupt: read.corrupt, spec: spec.folder }
  const off = autogate.inapplicable(base)
  if (off) return { judged: { state: 'off', reason: off }, stateDir, read, currentHash: null }
  let currentHash = null
  try {
    if (spec.worktreePath && fs.existsSync(spec.worktreePath)) {
      const data = collectReview({ spec, git: rawGitReader(spec.worktreePath), mode: 'working', ref: 'HEAD', now: new Date().toISOString() })
      currentHash = diffHashOf(data.files)
    }
  } catch {
    // Cannot read the diff: the gate cannot match a review to it, and says so
    // as `stale`/`not-run`, the branch that stops rather than commits.
  }
  const gate = gateReading(out, spec.folder)
  return { judged: autogate.autoGateState({ ...base, gate, currentHash }), stateDir, read, currentHash }
}

// The reviewers' last reading of a diff, from beside the checks: the stored
// `gate`, else one derived from a cache written before it was stored. Null
// when there is none, or it cannot be read — never a reading of nothing.
function gateReading(out, specFolder) {
  const checks = readChecks(out, specFolder)
  if (checks.corrupt || !checks.present) return null
  const c = checks.cache
  if (c.gate && typeof c.gate === 'object') return c.gate
  return c.diffHash ? autogate.gateFrom({ diffHash: c.diffHash, checks: c.checks, outcomes: c.outcomes }) : null
}

/**
 * `review gate` — is anything owed?
 *
 * `--check` is the one call a commit hook makes, and it exits non-zero ONLY on
 * `armed`: a positive signal, read from a present and parseable sidecar. Every
 * other state — cleared, unreadable, versioned past this engine, switched off
 * — exits 0 and says which, because a check that accuses on an absence accuses
 * healthy repos (`.claude/rules/negative-checks.md`).
 */
function specEnvReviewGate(dir, config, specArg, flags, invokedFrom = dir) {
  // `--for-command` is the hook's half: it asks about a command line rather
  // than about the repo, and a command that is not a commit is simply not this
  // check's business. Answered FIRST and in silence, because the overwhelming
  // majority of tool calls land here and every one of them must cost nothing
  // and say nothing.
  if (flags.forCommand !== undefined && !isGitCommit(flags.forCommand)) return

  // A COMMIT IN THE PRIMARY CHECKOUT ON A LIVE SPEC'S BRANCH is that spec's
  // commit (feat-live-edits-follow): while live, the primary checkout is where
  // its work is built and committed, so the gate must follow it there or a
  // phase owing a verdict could be committed past from the one tree that now
  // holds the branch.
  const livePrimary = flags.forCommand !== undefined && !specArg ? livePrimarySpec(dir, config, invokedFrom) : null
  if (livePrimary) specArg = livePrimary

  const target = gateTarget(dir, config, specArg)
  let judged = target.spec
    ? gateState({ ...readGate(target.out, target.spec.folder), required: config.review.required })
    : { state: 'unknown', reason: target.reason, gate: null }

  // ASKED ABOUT A COMMAND, the question is narrower than "is anything owed in
  // this repo": it is "does the commit happening HERE owe a verdict". The bare
  // resolution answers with the sole provisioned spec wherever you stand, which
  // is right for a person typing the verb and wrong for this — it denied a
  // commit on the base branch because some other spec was mid-review, which is
  // exactly how a backlog spec authored from the primary checkout (the thing
  // `commit-trailers.md` asks for) would be blocked by unrelated work.
  //
  // So it wants a POSITIVE signal (`.claude/rules/negative-checks.md` rule 1):
  // this commit is running inside that spec's own worktree. Anything else —
  // the primary checkout, another spec's tree, a path that cannot be resolved —
  // is a cannot-tell, and cannot-tell allows.
  if (flags.forCommand !== undefined && judged.state === 'armed') {
    const inside = (child, parent) => {
      try {
        const rel = path.relative(fs.realpathSync.native(parent), fs.realpathSync.native(child))
        return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
      } catch {
        return false
      }
    }
    if (!livePrimary && !inside(invokedFrom, target.spec.worktreePath)) {
      judged = {
        state: 'unknown',
        reason: `this command is not running inside ${target.spec.folder}'s worktree`,
        gate: judged.gate,
      }
    } else if (cancelledInTree(config, target.spec)) {
      // A CANCELLATION OWES NO VERDICT (bug-cancel-blocked-by-gate). The work
      // under review is being thrown away, so there is nothing left to answer
      // about it — and refusing here stopped `/spec-cancel` part-way, the spec
      // moved and the tracker already reading Cancelled. `cancelled` rather
      // than `clear`: the gate's record is untouched, because nothing was
      // concluded about the phase. Like every non-`armed` state it exits 0.
      judged = {
        state: 'cancelled',
        reason: `${target.spec.folder} is being cancelled`,
        gate: judged.gate,
      }
    } else if (permitHonoured(judged.gate, { head: gitReader(target.spec.worktreePath)(['rev-parse', 'HEAD']) })) {
      // A PRECONDITION, NOT AN ANSWER. The operator pressed `live-on`, whose
      // handling commits the phase before `live take` will touch it, so this
      // commit is the thing they asked for rather than a way around them. The
      // permit is bound to the HEAD it was granted against, so it covers this
      // one commit and dies the moment it lands — `grantPermit` carries the
      // reasoning.
      //
      // `permitted` rather than `clear`: the obligation is untouched and the
      // word should not say otherwise. It exits 0 like every other non-`armed`
      // state, and only `armed` ever sets a non-zero status.
      judged = {
        state: 'permitted',
        reason: `a claimed ${judged.gate.permit.for} press needs this commit first`,
        gate: judged.gate,
      }
    }
  }

  // THE AUTO GATE (feat-auto-review-gate). Asked about a commit, it answers
  // only where the verdict gate let it through and the commit runs inside the
  // spec's own worktree — the same positive signal as above. Asked bare, it is
  // reported beside the verdict gate under `auto`, never in place of it:
  // `/spec-next`'s pre-flight reads `state`, and a clean tree between phases is
  // not something to refuse a build over.
  let auto = null
  if (target.spec) {
    const insideTree = () => {
      try {
        const rel = path.relative(fs.realpathSync.native(target.spec.worktreePath), fs.realpathSync.native(invokedFrom))
        return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
      } catch {
        return false
      }
    }
    const asking = flags.forCommand !== undefined
    if (!asking || (!['armed', 'cancelled', 'permitted'].includes(judged.state) && insideTree())) {
      auto = autoGateFor(dir, config, target.spec, target.out)
      if (flags.offered && auto.judged.offer && !auto.read.corrupt && auto.read.record) {
        const marked = autogate.markOffered(auto.read.record, { phase: auto.judged.phase })
        if (marked.marked) {
          try {
            writeRun(auto.stateDir, target.spec.folder, marked.record)
          } catch {
            /* a second offer is the harmless direction */
          }
        }
      }
    }
  }
  const autoRefuses = Boolean(auto && autogate.refuses(auto.judged))

  // RECORDED BEFORE THE ANSWER IS WRITTEN, so the offer this call hands back is
  // also the one it spends. Explicit rather than automatic: a plain read of the
  // gate must stay a read, because `/spec-next` makes one on every run.
  //
  // Best-effort, like the render record. A sidecar that could not be written
  // costs a second offer, which is the harmless direction — where refusing to
  // answer would block a commit over a bookkeeping failure.
  if (flags.offered && judged.state === 'armed' && target.spec) {
    const marked = markGateOffered(judged.gate, { at: new Date().toISOString() })
    if (marked.marked) {
      try {
        writeGate(target.out, marked.gate)
      } catch {
        /* the gate is the guard; this is only its memory of having asked */
      }
    }
  }

  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          spec: target.spec ? target.spec.folder : null,
          state: judged.state,
          reason: judged.reason,
          armedAt: judged.gate ? judged.gate.armedAt : null,
          phase: judged.gate ? judged.gate.phase : null,
          required: config.review.required,
          // Absent stays absent, so a gate with no permit is byte-identical to
          // what it was before this existed. Present, it is the visible form of
          // the one commit an armed gate will not refuse.
          ...(judged.gate && judged.gate.permit ? { permit: judged.gate.permit } : {}),
          // Absent stays absent: only an `armed` gate has a way out to declare,
          // and every cannot-tell state carries none.
          ...(judged.offer ? { offer: judged.offer } : {}),
          log: judged.gate && Array.isArray(judged.gate.log) ? judged.gate.log : [],
          // Absent where it was not asked (a commit the verdict gate already
          // refused, or one outside the worktree). `state: "off"` is the gate
          // not applying, with the reason it does not.
          ...(auto ? { auto: auto.judged } : {}),
        },
        null,
        2,
      ) + '\n',
    )
  } else if (autoRefuses && judged.state !== 'armed') {
    process.stdout.write(autoRefusalText(target.spec.folder, auto.judged))
  } else if (judged.state === 'armed') {
    const g = judged.gate
    process.stdout.write(
      `spec-env review gate: ${target.spec.folder} is awaiting a verdict` +
        `${g.phase ? ` (phase ${g.phase})` : ''}` +
        `${g.armedAt ? ` since ${String(g.armedAt).slice(0, 19)}` : ''}\n` +
        '  read the page and send a verdict, or record why you are moving on:\n' +
        '    skitterspec spec-env review skip "<reason>"\n',
    )
  } else if (judged.state === 'clear') {
    process.stdout.write(`spec-env review gate: ${target.spec.folder} owes nothing — ${judged.reason}\n`)
  } else if (judged.state === 'permitted') {
    // Says what it let through AND what is still owed, in that order. A line
    // that only said "permitted" would read as the gate having been cleared,
    // which is the one thing this state does not do.
    process.stdout.write(
      `spec-env review gate: ${target.spec.folder} — ${judged.reason}.\n` +
        '  the phase still owes a verdict; this permits the commit and nothing else.\n',
    )
  } else if (judged.state === 'cancelled') {
    process.stdout.write(
      `spec-env review gate: ${judged.reason} — a cancel owes no verdict, so its commit goes ahead.\n`,
    )
  } else {
    process.stdout.write(
      `spec-env review gate: cannot tell — ${judged.reason}.\n` +
        '  nothing is being claimed, and nothing is blocked.\n',
    )
  }

  // The exit status is the whole interface for a hook, so it is set from the
  // one state that is evidence and never from the two that are not.
  if (flags.check && (judged.state === 'armed' || autoRefuses)) process.exitCode = 1
}

/**
 * The auto gate's refusal, as the hook relays it. It starts with the same
 * `spec-env review gate: ` prefix the hook reads as a positive refusal, and
 * names the auto gate so the hook can tell it from a verdict owed. Pure.
 */
function autoRefusalText(spec, judged) {
  const head = `spec-env review gate: ${spec} — auto review gate: ${judged.state} (phase ${judged.phase}) — ${judged.reason}\n`
  const lines = (judged.blocking || []).map((b) => `    ${b.file || '?'}${b.line ? `:${b.line}` : ''} — ${b.note}${b.source ? ` (${b.source})` : ''}`)
  const body = judged.state === 'blocking'
    ? '  fix them, render the page again with --run-reviewers, then commit:\n' + lines.join('\n') + '\n'
    : judged.state === 'stale'
      ? '  render the page again with --run-reviewers so the reviewers read this diff, then commit.\n'
      : '  the run stops here and asks the operator.\n'
  const offer = judged.offer ? `  offer: ${judged.offer.label} — ${judged.offer.command}\n` : ''
  return head + body + offer
}

/**
 * `review allow network [--off | --set <on|off|>]` — permit or withdraw the
 * served tiers beyond loopback.
 *
 * `network` is a BIND, and one server binds for every spec at once — so it is a
 * project setting and lives in the committed `env.config.json`. `remote` is the
 * tailnet address of that same server, so this one switch covers it too.
 *
 * `allow remote` used to permit publishing the review as a claude.ai page,
 * per spec. That tier is retired (feat-tailnet-remote-tier), and the verb
 * refuses by name rather than quietly doing the network thing: a person who
 * typed it wanted something specific, and should hear where it went.
 *
 * THE WRITE IS NARROW: it reads, sets one key under `review`, and writes back
 * with two-space indent. It never reorders, never adds a key nobody asked for,
 * and never touches another section.
 *
 * WHAT WOULD FOOL THIS: a config indented with anything other than two spaces
 * IS reformatted by the write — cosmetic, but worth knowing before it shows up
 * in someone's diff. A config with comments already fails to load, so there is
 * no comment-preserving case to protect.
 */
function specEnvReviewAllow(dir, config, tier, _specArg, flags) {
  const said = String(tier || '').trim()
  if (said === 'remote') {
    process.stdout.write(
      'spec-env review allow: remote is no longer a setting — publishing the review was retired.\n' +
        '  `remote:` is now the tailnet address of the review server, on whenever network is.\n' +
        '  Nothing changed.\n',
    )
    process.exitCode = 1
    return
  }
  if (said !== 'network') {
    // Refused by name, never coerced to a default: silently permitting the
    // wrong tier is the one outcome worth more than a round trip.
    process.stdout.write(
      `spec-env review allow: ${JSON.stringify(tier || '')} is not a tier — network is the one ` +
        'setting. Nothing changed.\n',
    )
    process.exitCode = 1
    return
  }
  const key = 'allowNetwork'

  const file = path.resolve(dir, 'specs/.core/env.config.json')
  const current = () => {
    try {
      const now = JSON.parse(fs.readFileSync(file, 'utf8'))
      return Boolean(now.review && now.review[key] !== undefined ? now.review[key] : config.review[key])
    } catch {
      return Boolean(config.review[key])
    }
  }

  // THREE WAYS TO SAY WHAT THE TIER SHOULD BE. Bare `allow network` turns it ON
  // and `--off` turns it off, exactly as they always have. `--set` exists
  // because a SLASH COMMAND can only make one static substitution: the word the
  // person typed reaches the engine as a word. An EMPTY value toggles.
  let on = !flags.off
  if (flags.set !== undefined) {
    const state = String(flags.set).trim().toLowerCase()
    if (state === '') {
      on = !current()
    } else if (state === 'on' || state === 'off') {
      on = state === 'on'
    } else {
      // Refused by name, like an unknown tier. The wrong default here opens a
      // port.
      process.stdout.write(
        `spec-env review allow: ${JSON.stringify(String(flags.set))} is not a state — ` +
          'one of on, off, or nothing at all to toggle. Nothing changed.\n',
      )
      process.exitCode = 1
      return
    }
  }

  const before = current()
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    // Cannot tell what is in there, so write nothing. Reachable only if the
    // file changes between `loadEnvConfig` and here — that load already
    // refuses an unparseable config.
    process.stdout.write(
      `spec-env review allow: ${file} could not be read as JSON (${err.message}) — ` +
        'nothing changed.\n',
    )
    process.exitCode = 1
    return
  }
  parsed.review = { ...(parsed.review || {}), [key]: on }
  fs.writeFileSync(file, JSON.stringify(parsed, null, 2) + '\n')

  const lines = [
    `spec-env review allow: network reviews are now ${on ? 'ON' : 'OFF'}` + (before === on ? ' (unchanged)' : ''),
    // THE ABSOLUTE PATH. `dir` is re-anchored to the primary checkout, so run
    // from a worktree this writes in a different tree — and a relative path
    // reads as the tree you are standing in.
    `  wrote: ${file}`,
    '  that is the primary checkout, whichever tree you ran this from, and the file is',
    '  COMMITTED — so it changes for everyone who pulls, and leaves that tree dirty.',
    on
      ? '  the next render binds every interface, so the page opens on your phone and your tailnet.'
      : '  the next render binds 127.0.0.1 only, reachable from this machine.',
  ]
  process.stdout.write(lines.join('\n') + '\n')
}

// `review skip` — move on without a verdict, on the record.
/**
 * Split `skip`'s positionals into a spec and a reason.
 *
 * WHY IT IS NOT SIMPLY `positional[1]`. It was, and it made the gate's own
 * documented exit unreachable: a spec whose worktree is gone resolves neither
 * from the cwd nor from a sole provisioned spec, so the refusal told the
 * operator to "name the one you mean" — a thing the command could not accept —
 * while its worktree, the other half of that advice, no longer existed. The
 * gate was then permanent, and clearing it meant hand-editing a gitignored
 * sidecar. `review gate <spec>` and `review <spec> --claim-since` both take a
 * name; this was the one that did not.
 *
 * TWO POSITIONALS are unambiguous: spec, then reason.
 *
 * ONE IS DECIDED BY A POSITIVE SIGNAL (`.claude/rules/negative-checks.md`
 * rule 1) — it is a spec only where it RESOLVES to one. `findSpecFolder`
 * matches a bucket folder by exact basename, so nothing fuzzy gets in: a reason
 * has to be spelled exactly like a spec folder to be read as one, and a reason
 * that is spelled exactly like a spec folder is a person naming a spec. Every
 * cannot-tell — an unknown name, an unresolvable repo, a thrown resolver —
 * falls to the reason, which is the behaviour this command has always had and
 * the harmless branch.
 *
 * THE PROBE NEVER DECIDES THE OUTCOME, only which slot the word fills. What
 * happens next is the ordinary resolution, refusal text and all.
 */
function splitSkipArgs(dir, config, rest) {
  const args = (rest || []).filter((a) => a !== undefined && a !== null)
  if (!args.length) return { specArg: null, reason: null }
  // SEVERAL POSITIONALS ARE NOT "SPEC, THEN REASON" EITHER (bug-cancel-blocked-
  // by-gate). `/spec-skip` quotes `$ARGUMENTS`, and an operator who also typed
  // quotes — as the gate's own refusal once told them to — has the two pairs
  // cancel and the shell split the reason into words. Reading the first word
  // as a spec then refused every such skip. So the same positive signal decides
  // here as for one positional: the first is a spec only where it resolves to
  // one, and every other word is the reason, joined back with spaces.
  if (gateTarget(dir, config, args[0]).spec) {
    const reason = args.slice(1).join(' ')
    return { specArg: args[0], reason: reason || null }
  }
  return { specArg: null, reason: args.join(' ') }
}

function specEnvReviewSkip(dir, config, rest, flags) {
  const { specArg, reason } = splitSkipArgs(dir, config, rest)
  const said = String(reason || '').trim()
  if (!said) {
    // The reason IS the feature. A skip with no reason is the silence this
    // whole gate exists to replace, so it is refused rather than defaulted —
    // and naming the spec is not giving one, which is why the probe above puts
    // a lone spec name in the spec slot and leaves this empty.
    process.stdout.write(
      'spec-env review skip: needs a reason — skitterspec spec-env review skip [<spec>] "<why>"\n',
    )
    process.exitCode = 1
    return
  }
  const target = gateTarget(dir, config, specArg)
  if (!target.spec) {
    process.stdout.write(`spec-env review skip: cannot tell which spec — ${target.reason}\n`)
    process.exitCode = 1
    return
  }
  const read = readGate(target.out, target.spec.folder)
  if (read.corrupt) {
    process.stdout.write(
      `spec-env review skip: ${reviewGatePath(target.out)} is not readable JSON — ` +
        'move it aside rather than losing the history it holds.\n',
    )
    process.exitCode = 1
    return
  }
  const result = disarmGate(read.gate, { at: new Date().toISOString(), by: 'skip', reason: said })
  if (!result.logged) {
    // Nothing was owed, so nothing is recorded: a log entry here would claim a
    // decision was taken about an obligation that did not exist.
    process.stdout.write(`spec-env review skip: ${target.spec.folder} owes nothing — nothing to skip\n`)
    return
  }
  writeGate(target.out, result.gate)
  if (flags.json) {
    process.stdout.write(JSON.stringify({ spec: target.spec.folder, skipped: true, reason: said }, null, 2) + '\n')
    return
  }
  process.stdout.write(
    `spec-env review skip: ${target.spec.folder} moved on without a verdict\n  reason: ${said}\n`,
  )
}

async function specEnvReview(dir, config, specArg, flags, invokedFrom = dir) {
  // THE FINAL PAGE of an autonomous run (feat-autonomous-run): the whole
  // branch, under the ending's buttons. Said as one flag because the two halves
  // are never wanted apart — a final page of one phase's diff would ask the
  // reader to judge the run from a part of it.
  if (flags.final) {
    if (flags.buttons && flags.buttons !== 'final') {
      process.stdout.write(`spec-env review: --final and --buttons ${flags.buttons} contradict each other — nothing rendered.\n`)
      return
    }
    flags = { ...flags, buttons: 'final', branch: true }
  }
  // REFUSED BY NAME, never coerced to the default. A typo'd button set silently
  // rendering the committing page is the same failure the verdict validator
  // refuses for the same reason: a caller asking for the mid-run page and
  // getting the committing one would offer a reader a commit on unfinished
  // work, and nothing would have said so.
  if (flags.buttons !== null && !BUTTON_SETS.includes(flags.buttons)) {
    process.stdout.write(
      `spec-env review: --buttons ${JSON.stringify(flags.buttons)} is not one of ` +
        `${BUTTON_SETS.join(', ')} — nothing rendered.\n`,
    )
    return
  }
  const buttons = flags.buttons || DEFAULT_BUTTON_SET

  // An unknown name throws here rather than falling back to the branch: a review
  // of the wrong spec looks exactly like a review of the right one.
  const spec = resolveSpecWithWorktree(dir, config, specArg)

  // THE SIDECAR PATHS, RESOLVED BEFORE THE WORKTREE CHECK — and that ordering
  // is the whole of this feature. `.spec-env/reviews/` lives in the PRIMARY
  // CHECKOUT, keyed by the spec's folder name; not one byte of it comes from
  // the worktree. `--out` moves the page and its sidecars together.
  const out = reviewOutPath(dir, spec.folder, flags.out)

  // The other half of a confirmation: a pass the operator says is not theirs.
  // Left in the store it is reported on every render until they stop reading the
  // line — which is how the real one gets waved away too.
  //
  // AHEAD OF THE WORKTREE CHECK, because a pass that needs disowning has almost
  // always outlived its spec. `review waiting` finds the stranded ones and tells
  // the reader to `--drop` them; refusing that on a missing worktree made the
  // hint impossible to follow for every pass it could find, and ten real passes
  // sat behind it. Disowning reads and writes this one file, so the tree it was
  // being refused for was never involved.
  //
  // IT DOES NOT RETURN when it succeeds. A spec that still HAS a worktree falls
  // through to the render exactly as before, so the page is rewritten without
  // the pass on it; the gate below is what turns a successful drop into an
  // ending, and only when there is no page left to write.
  //
  // WHAT WOULD FOOL THIS: a spec whose FOLDER was deleted rather than completed.
  // `resolveSpecWithWorktree` above needs a document to resolve a name, so such
  // a pass stays unreachable by name however this gate is ordered — only
  // `spec-env review waiting`, which scans the store directly, can see it.
  // Relaxing the worktree check does not cover that case and was never meant to:
  // the two absences are different, and only one of them is what the ten
  // stranded passes were behind.
  let dropped = null
  if (flags.drop) {
    const heldRead = readPending(out, spec.folder)
    if (heldRead.corrupt) {
      process.stdout.write(
        `spec-env review: ${reviewPendingPath(out)} is not readable JSON — ` +
          'move it aside rather than losing the passes it holds.\n',
      )
      return
    }
    // Same match and the SAME SILENCE as a claim. A drop that listed the codes
    // it could not find would hand a guesser exactly what the claim withholds.
    const result = claimPending(heldRead.pending, String(flags.drop).trim())
    if (!result.pass) {
      process.stdout.write(
        `spec-env review: no pending pass with that code` +
          `${result.count ? ` (${result.count} waiting)` : ''}\n`,
      )
      return
    }
    writePending(out, result.pending)
    // Nothing is merged, and the notes sidecar is not touched.
    dropped = { code: result.pass.code, remaining: result.count }
  }

  // `--docs` reviews the spec's OWN DOCUMENTS from the tree in hand, and so
  // never consults a worktree — a spec in `backlog/` has none, which is exactly
  // the case with no page today.
  let docs = null
  if (flags.docs) {
    docs = resolveSpecDocs(config, spec, invokedFrom)
    if (docs.error) {
      process.stdout.write(`spec-env review: ${docs.error}\n`)
      return
    }
  }

  // The worktree is what we read; without it there is nothing to say. This is an
  // absence that means something — `git worktree list` is the same source that
  // resolved the path — so it is safe to act on.
  //
  // It names `--docs` because for a spec that has landed or has not yet started,
  // provisioning a worktree is not what the reader wanted: they wanted to read
  // the spec.
  // A LIVE SPEC IS THE EXCEPTION, and it is not a loosening of this absence.
  // `live take` moves the branch into the primary checkout, so the work is
  // somewhere readable even when the worktree has gone — refusing here would
  // refuse a spec whose diff is right there. Every other missing worktree still
  // refuses exactly as before.
  const liveHere = (() => {
    try {
      const st = assertPrimaryOnMain(config, gitReader(dir))
      return st.onBase === false && st.branch === spec.branch
    } catch {
      return false
    }
  })()
  if (!docs && !liveHere && !fs.existsSync(spec.worktreePath)) {
    // A DROP THAT ALREADY HAPPENED IS AN ENDING, not a refusal. The work this
    // invocation asked for is done and written; there is simply no page left to
    // rewrite, which is a fact about the spec rather than a failure of the run.
    if (dropped) {
      // THE SAME SPELLING the render uses for the same event. A drop reported
      // one way here and another way there is two events as far as anyone
      // grepping their scrollback is concerned.
      process.stdout.write(
        `spec-env review: ${spec.folder}\n` +
          `  dropped: ${dropped.code} — merged nothing` +
          `${dropped.remaining ? ` (${dropped.remaining} still waiting)` : ''}\n` +
          '  no worktree, so nothing was rendered.\n',
      )
      return
    }

    // THE REFUSAL NAMES THE EXIT THAT WORKS. It used to say "run /spec-start to
    // provision it", which for a completed spec is advice to resurrect it in
    // order to throw a pass away — and that was the only advice a reader holding
    // a stranded pass ever got.
    //
    // A STRANDED PASS STAYS UNCLAIMABLE, deliberately. Once the branch has
    // merged and the worktree is gone a `commit` verdict has nowhere to land, so
    // honouring one would report work that did not happen. Disowning is the only
    // honest ending, so it is the only one offered.
    // WHICH MESSAGE depends on a POSITIVE SIGNAL — a pass actually sitting in
    // the store. That is not decoration: the two readers are in opposite
    // situations, and one sentence cannot serve both.
    //
    // No pass waiting is overwhelmingly the commonest case — a spec in
    // `backlog/` that nobody has started — and there `/spec-start` is exactly
    // the right advice, so that message is left byte-for-byte as it was.
    //
    // A pass waiting means the spec has almost certainly finished, and telling
    // that reader to provision a worktree is telling them to resurrect a
    // completed spec in order to throw a pass away. A corrupt store reads as
    // zero, so it takes the untouched message rather than inventing a count.
    const held = readPending(out, spec.folder)
    const count = held.corrupt ? 0 : (held.pending.passes || []).length
    if (!count) {
      process.stdout.write(
        `spec-env review: ${spec.folder} has no worktree at ${spec.worktreePath} — ` +
          'run /spec-start to provision it, or --docs to review the spec itself.\n',
      )
      return
    }
    process.stdout.write(
      `spec-env review: ${spec.folder} has no worktree at ${spec.worktreePath}.\n` +
        `  ${count} waiting — disown ${count === 1 ? 'it' : 'one'} with --drop <code>, ` +
        'or `spec-env review waiting` to list them.\n' +
        // WHY CLAIMING IS NOT OFFERED, said rather than left to be discovered.
        // A stranded pass is unclaimable by design: with no worktree a `commit`
        // verdict has nowhere to land, so honouring one would report work that
        // did not happen. Disowning is the only honest ending, so it is the
        // only one named.
        '  It cannot be claimed: with no worktree, a verdict has nowhere to land.\n' +
        "  --docs reviews the spec's own documents.\n",
    )
    return
  }

  // WHERE THE BRANCH ACTUALLY IS. `live take` detaches the worktree and checks
  // the branch out in the primary checkout, so while a spec is live the tree
  // holding its work — including anything uncommitted, since a fix made while
  // live is made there — is the primary checkout. Reading the worktree then
  // reports a clean tree and shows the reader nothing.
  //
  // WHAT WOULD FOOL THIS: it trusts the branch the primary checkout is on, so a
  // branch checked out there by hand with no receipt still reads as live. That
  // is the right answer — the work IS there — and it is the same authority
  // `assertPrimaryOnMain` and `liveStateFor` use.
  const primaryState = assertPrimaryOnMain(config, gitReader(dir))
  const live = liveStateFor(
    spec,
    liveContext(dir, config, spec, {
      onBase: primaryState.onBase,
      primaryBranch: primaryState.branch,
    }),
  )

  // Always a git ROOT, so every path the reader prints is root-relative and
  // every pathspec it is handed means the same thing (feat-subfolder-project).
  const readFrom = docs ? docs.tree : live.state === 'on' ? repoRootOf(dir, config) : spec.worktreePath
  const git = rawGitReader(readFrom)
  const trimmed = gitReader(readFrom)

  let mode = docs ? 'docs' : 'working'
  let ref = 'HEAD'
  let base = null

  // WHICH BASE THE BRANCH VIEW MEASURES FROM. A hotfix forks its worktree from a
  // release tag rather than the base branch, so the range that answers "what
  // does this spec change" starts at that tag — `spec.baseRef`, read from the
  // `> **Base version:**` header, and null for every other spec type.
  //
  // Measuring a hotfix from the base branch is wrong in two ways at once: the
  // header says `since main`, which is not where the work started, and when the
  // tag is not an ancestor of the base branch (a release line that never merged
  // back) the range widens to include commits the hotfix never touched.
  //
  // Lazy, so the common working-tree path pays nothing for it. PR mode prefers
  // the remote image of base via `preferRemoteBase` — one helper shared with
  // serve.js, so the two renders cannot disagree about a spec's range.
  const reviewBase = () =>
    spec.baseRef || preferRemoteBase(config, resolveBaseBranch(config, trimmed), trimmed)

  if (flags.branch) {
    base = reviewBase()
    const mergeBase = trimmed(['merge-base', base, 'HEAD'])
    // Cannot tell → do nothing. A missing merge-base means the branch and the
    // base share no history (a fresh repo, an unfetched base); diffing against
    // the base tip anyway would report every file in the project as changed.
    if (!mergeBase) {
      process.stdout.write(
        `spec-env review: no merge-base between ${base} and ${spec.branch} — ` +
          'cannot compute the branch range (fetch the base branch?).\n',
      )
      return
    }
    ref = mergeBase
    mode = 'branch'
  }

  const stored = readNotes(out, spec.folder)
  let notes = stored.notes
  let merged = null
  let sentVerdict = null
  let claimed = null
  let claimedPassId = null

  // `--claim-since <iso>` resolves to a code and then joins the ordinary claim
  // path below. THE ENGINE PICKS SO THE AGENT DOES NOT: an agent left to find
  // "the pass that just arrived" reads the store and chooses, and the rule that
  // it must not choose becomes a request. Here the window is the only input, and
  // an answer of anything but exactly one pass acts on nothing.
  let claimCode = flags.claim
  if (!claimCode && flags.claimSince) {
    const heldRead = readPending(out, spec.folder)
    if (heldRead.corrupt) {
      process.stdout.write(
        `spec-env review: ${reviewPendingPath(out)} is not readable JSON — ` +
          'move it aside rather than losing the passes it holds.\n',
      )
      return
    }
    const window = passesSince(heldRead.pending, flags.claimSince)
    if (!window.usable) {
      process.stdout.write(
        `spec-env review: --claim-since ${flags.claimSince} is not a timestamp — nothing claimed\n`,
      )
      return
    }
    if (window.codes.length === 0) {
      process.stdout.write(
        `spec-env review: no pass has arrived since ${flags.claimSince} — nothing claimed\n`,
      )
      return
    }
    if (window.codes.length > 1) {
      // Names the count, never the codes — the same silence a wrong `--claim`
      // keeps, for the same reason. The operator has them; the page prints them.
      process.stdout.write(
        `spec-env review: ${window.codes.length} passes arrived in that window — ` +
          'claim one by its code rather than guessing between them.\n',
      )
      return
    }
    claimCode = window.codes[0]
  }

  // ONE VERDICT PER INVOCATION, and this refuses rather than reconciles. The
  // three ways a verdict arrives can carry three different words, and there is
  // no honest rule for picking between them: acting on either would commit
  // somebody's work on the strength of a word they did not mean as the answer.
  // Refused BEFORE anything is looked up, so a rejected combination cannot also
  // spend a pending code or read a blob off disk.
  if (flags.verdict && (flags.claim || flags.claimSince || flags.notes)) {
    process.stdout.write(
      'spec-env review: --verdict carries one verdict and so does ' +
        `${flags.notes ? '--notes' : '--claim'} — send one, not both\n`,
    )
    return
  }

  // A VERDICT WITH NOTHING ATTACHED — the word a `file://` page hands over when
  // the pass it would otherwise build carries nothing but the conclusion. It
  // joins the same merge below rather than forking: `judgeVerdict` still
  // refuses a commit over open comments, the log still records it, and the gate
  // still clears. What it cannot carry is marks, and it does not pretend to —
  // `merged` stays null, because nothing was.
  if (flags.verdict) {
    const word = String(flags.verdict).trim()
    if (!VERDICTS.includes(word)) {
      // The engine's own vocabulary, named in full. A word refused without the
      // list is a typo the reader has to go looking for.
      process.stdout.write(
        `spec-env review: verdict "${word}" is not one of ${VERDICTS.join(', ')}\n`,
      )
      return
    }
    sentVerdict = word
  }

  // A CLAIM IS A DELIVERY MECHANISM, not a second kind of review. It lifts a
  // pass out of the holding area and hands it to exactly the same merge a
  // pasted blob goes through, so nothing downstream can tell — or behave
  // differently — by how the pass arrived.
  if (claimCode) {
    const heldRead = readPending(out, spec.folder)
    if (heldRead.corrupt) {
      // Same rule as the notes sidecar: a file we cannot parse is not "nothing
      // pending", and claiming against it must refuse rather than find nothing.
      process.stdout.write(
        `spec-env review: ${reviewPendingPath(out)} is not readable JSON — ` +
          'move it aside rather than losing the passes it holds.\n',
      )
      return
    }
    const result = claimPending(heldRead.pending, String(claimCode).trim())
    if (!result.pass) {
      // NO FALLBACK, EVER. Not "the only one", not "the most recent" — either
      // would let a pass nobody read out reach the review, which is the whole
      // thing the code exists to prevent. And it names nothing: listing the
      // pending codes would hand a guesser the answer.
      process.stdout.write(
        `spec-env review: no pending pass with that code` +
          `${result.count ? ` (${result.count} waiting)` : ''}\n`,
      )
      return
    }
    // Validated on the way in as well as on the way out. The blob has been
    // through a socket and sat on disk, so it is untrusted input twice over.
    let parsed
    try {
      parsed = validateNotesBlob(result.pass.blob, spec.folder)
    } catch (err) {
      process.stdout.write(`spec-env review: ${err.message}\n`)
      return
    }
    // A PASS FOR WORK THAT HAS MOVED ON IS NOT CLAIMED (feat-hub-relay-ready).
    // Its page named a phase and a commit; when the spec is past either, the
    // pass answers a question nobody is asking now. Refused BEFORE anything is
    // written, so it stays pending: the reader can still drop it, or answer the
    // page again. Every cannot-tell — no envelope, no armed gate, no worktree —
    // passes as before (`passStale`).
    {
      const gateRead = readGate(out, spec.folder)
      const g = gateRead.corrupt ? null : gateRead.gate
      const stale = passStale(parsed, {
        phase: g && g.armed === true ? phaseNumber(g.phase) : null,
        head: gitReader(spec.worktreePath)(['rev-parse', 'HEAD']),
      })
      if (stale) {
        process.stdout.write(
          `spec-env review: pass ${result.pass.code} not claimed — ${stale.why}.\n` +
            `  It stays pending. Re-render the page (skitterspec spec-env review ${spec.folder}) and answer it again,\n` +
            `  or disown it with: skitterspec spec-env review ${spec.folder} --drop ${result.pass.code}\n`,
        )
        return
      }
    }
    notes = mergeNotes(notes, parsed, new Date().toISOString())
    writeNotes(out, notes)
    // Spent by the claim, so the same code cannot be claimed twice.
    writePending(out, result.pending)
    sentVerdict = parsed.verdict
    claimed = {
      code: result.pass.code,
      at: result.pass.at || null,
      remaining: result.count,
      accepted: parsed.accepted.length,
      unaccepted: parsed.unaccepted.length,
      comments: parsed.comments.length,
      // THE INSTRUCTION THE PASS CARRIED, and the one field here that is not a
      // count. An action blob concludes nothing — it asks for something to be
      // done and hands the page straight back — so a claim that reported only
      // the counts was indistinguishable from a pass carrying no decision at
      // all, and `/spec-diff` §2b could never fire. That is what a pressed
      // `live-on` looked like: "0 accepts, 0 withdrawn, 0 comments".
      //
      // `null` rather than absent, deliberately. Every other optional key on
      // this payload is spread away so an existing consumer sees nothing new,
      // but `claimed` is itself conditional — anything reading it was written
      // after this shipped, and a present `null` is what separates "carried no
      // action" from "an engine too old to say".
      //
      // It is NOT a verdict and must never reach `sentVerdict`: `ACTIONS` is
      // disjoint from `VERDICTS` by construction, and the gate reads the
      // verdict. This is a field beside it, not a widening of it.
      action: parsed.action || null,
      // THE BUTTON SET OF THE PAGE THE PRESS CAME FROM (feat-steps-when-
      // reachable): a Commit on a `manual` page is the hand-off to the steps
      // (`/spec-diff` §2a). Read from the render record now, BEFORE this
      // claim re-renders the page and rewrites that record with its own set.
      // WHAT WOULD FOOL THIS: another CLI render of this spec between the
      // page and the press. That records a different set, and the skill then
      // stops at the commit, which is the harmless way to be wrong. Absent or
      // unreadable is null, and null is read as cannot-tell.
      buttons: readRenderRecord(out, spec.folder).buttons,
    }
    // Off the printed payload, so `--json` keeps its shape: the decision log
    // below is the only reader.
    claimedPassId = parsed.passId || null
    merged = { accepted: claimed.accepted, unaccepted: claimed.unaccepted, comments: claimed.comments }

    // THE ONE COMMIT THIS ACTION DEPENDS ON, permitted here because the press
    // is the positive signal. `live take` refuses a dirty worktree, so
    // `/spec-diff` §2b commits the phase first — and the gate this phase armed
    // would otherwise deny exactly that commit, which made the button
    // unachievable in the only state it is offered in.
    //
    // IT IS NOT A VERDICT AND CLEARS NOTHING. The gate stays armed, so
    // `/spec-next` still refuses the next phase; `grantPermit` is where the
    // three signals it needs are documented.
    //
    // Read from the SPEC'S WORKTREE rather than `readFrom`, which follows the
    // work to the primary checkout while a spec is live. The gate guards the
    // worktree, so that is the tree whose HEAD the permit is bound to — and a
    // spec that is already live has nothing to put live anyway.
    //
    // Best-effort throughout: an unreadable tree, an unwritable sidecar, a gate
    // we could not parse all grant nothing and say nothing. Being wrong that
    // way costs the refusal that already happens today; being wrong the other
    // way is a hole in the one thing here that refuses.
    if (claimed.action) {
      const wtGit = gitReader(spec.worktreePath)
      const status = wtGit(['status', '--porcelain'])
      const head = wtGit(['rev-parse', 'HEAD'])
      const gateRead = readGate(out, spec.folder)
      if (!gateRead.corrupt) {
        const granted = grantPermit(gateRead.gate, {
          at: new Date().toISOString(),
          action: claimed.action,
          head,
          dirty: status !== null && status.length > 0,
        })
        if (granted.granted) {
          try {
            writeGate(out, granted.gate)
          } catch {
            /* the refusal it would have lifted is the one that happens anyway */
          }
        }
      }
    }
  }


  if (flags.notes) {
    // Refuse rather than write over notes we could not read: an unreadable
    // sidecar is a whole review pass, and overwriting it is unrecoverable.
    if (stored.corrupt) {
      process.stdout.write(
        `spec-env review: ${reviewNotesPath(out)} is not readable JSON — ` +
          'move it aside and re-paste, rather than losing what it holds.\n',
      )
      return
    }
    let blob
    try {
      blob = JSON.parse(fs.readFileSync(path.resolve(flags.notes), 'utf8'))
    } catch (err) {
      process.stdout.write(`spec-env review: notes blob: not valid JSON (${err.message})\n`)
      return
    }
    let parsed
    try {
      parsed = validateNotesBlob(blob, spec.folder)
    } catch (err) {
      // Nothing has been written at this point, and nothing will be.
      process.stdout.write(`spec-env review: ${err.message}\n`)
      return
    }
    // MERGED BEFORE THE VERDICT IS JUDGED, and written either way. The notes
    // are good work even when the verdict that came with them is one we cannot
    // honour; dropping them would punish the mistake twice, and the reader
    // would have to re-read the diff to write them again.
    notes = mergeNotes(notes, parsed, new Date().toISOString())
    writeNotes(out, notes)
    sentVerdict = parsed.verdict
    merged = {
      accepted: parsed.accepted.length,
      unaccepted: parsed.unaccepted.length,
      comments: parsed.comments.length,
    }
  }

  let resolvedNow = null
  if (flags.resolve) {
    if (stored.corrupt) {
      process.stdout.write(
        `spec-env review: ${reviewNotesPath(out)} is not readable JSON — ` +
          'move it aside and re-paste, rather than losing what it holds.\n',
      )
      return
    }
    // Nothing recorded means every id would be unknown. Say that once, rather
    // than listing every id back as a mistake, and write no sidecar for it.
    if (!stored.present && !flags.notes) {
      process.stdout.write(
        `spec-env review: no notes recorded for ${spec.folder} — nothing to resolve.\n`,
      )
      return
    }
    let list
    try {
      list = validateResolutions(JSON.parse(fs.readFileSync(path.resolve(flags.resolve), 'utf8')))
    } catch (err) {
      process.stdout.write(`spec-env review: ${err.message}\n`)
      return
    }
    const result = applyResolutions(notes, list, new Date().toISOString())
    notes = result.notes
    writeNotes(out, notes)
    resolvedNow = { applied: result.applied, unknown: result.unknown }
  }

  // AFTER the merge and AFTER any resolutions, so the count the approval is
  // judged against is the one that is true now. A note raised and answered in
  // the same invocation is not an open note.
  //
  // Said nothing about when no verdict was sent: a blob without one behaves as
  // it always did, and gains no key in either output.
  let verdictReport = null
  if (sentVerdict) {
    const judged = judgeVerdict(sentVerdict, notes)
    if (judged.honoured) {
      // The log is appended only for a verdict that was ACTED ON. A refused
      // approval did not happen, and recording it as history would leave a
      // trail of decisions the repo never took.
      // THE CODE GOES IN THE LOG, and it is the only present thing that lets
      // the page conclude a pass was picked up. Without it `claimed` could only
      // be read off the code being gone from the holding area — which `--drop`,
      // a moved store and a mistyped folder all achieve without anyone claiming
      // anything. Null for a pasted blob, which carried no code to record.
      notes = appendDecision(notes, {
        verdict: judged.effective,
        at: new Date().toISOString(),
        code: claimed ? claimed.code : null,
        passId: claimedPassId,
      })
      writeNotes(out, notes)
    }
    verdictReport = {
      sent: judged.sent,
      effective: judged.effective,
      honoured: judged.honoured,
      reason: judged.reason,
      // `openCount` rather than the bare word: a dotted property of that name
      // is what the removed opener used, and `assets-spec-start-one-path`
      // guards the engine against it coming back under any spelling.
      openCount: judged.openCount,
      openFiles: judged.openFiles,
      // Named here so the skill that routes on the verdict does not have to
      // read the config itself — one answer, from the engine that owns it.
      commitWith: config.review.commitWith,
    }

    // A COMMITTING verdict is what the gate was waiting for, so it clears it —
    // and only it. `changes` leaves the gate armed deliberately: the work
    // happens, the page re-renders, and the next verdict is the exit. `discuss`
    // likewise, including a REFUSED commit, which did not happen and must not
    // clear an obligation on the strength of having been asked for.
    if (judged.honoured && COMMITTING.includes(judged.effective)) {
      const gateRead = readGate(out, spec.folder)
      if (!gateRead.corrupt) {
        const result = disarmGate(gateRead.gate, {
          at: new Date().toISOString(),
          by: 'verdict',
          reason: judged.effective,
        })
        if (result.logged) {
          writeGate(out, result.gate)
          verdictReport.gateCleared = true
        }
      }
      // A corrupt gate is left exactly as it is. It already reads as
      // cannot-tell everywhere, so it refuses nothing — there is no obligation
      // to clear, and writing over it would lose the log it holds.

      // THE REVIEW WAS ANSWERED, so the link that let a browser answer it is
      // spent (feat-review-link-pairs). Outside the gate's branch on purpose:
      // a project with `review.required: false` never arms, and its links
      // must end too. The next render mints a new one.
      revokeGrant(out)
    }
  }

  // What the last decision PRODUCED — written after the thing it asked for has
  // happened, which is why it is a separate invocation rather than part of the
  // verdict above. Nothing reads it back; it is history for the page to show.
  let outcomeSaid = null
  if (flags.outcome) {
    const result = annotateLastDecision(notes, flags.outcome)
    if (result.annotated) {
      notes = result.notes
      writeNotes(out, notes)
      outcomeSaid = flags.outcome
    } else {
      // Says so rather than inventing a decision to hang it on. An outcome with
      // no decision behind it is a record of something nobody chose.
      process.stdout.write('spec-env review: no decision to record an outcome against — ignored\n')
    }
  }

  // Information, never a prompt. Nothing counts these to decide anything and
  // nothing refuses over them — the same rule the marks have lived under since
  // `feat-review-round-trip`.
  //
  // DESCRIBED, not counted. The code is here so a skill can name it without
  // opening the store: an agent that still has to read `.pending.json` to find
  // a code will read it, and the rule against claiming unasked becomes a
  // request rather than a discipline.
  const waiting = describePending(readPending(out, spec.folder).pending)

  // Read AFTER the verdict half above, so a claim that just cleared the gate
  // renders as cleared rather than as still owing. Corrupt contributes nothing:
  // the page is a convenience and the gate is not what it is for.
  const gateNow = readGate(out, spec.folder)
  const gate = gateNow.corrupt ? null : gateNow.gate

  const now = new Date().toISOString()
  // The surfaces block, on a worktree view only: a `--docs` page belongs to a
  // spec with no branch to put live (decision 6), so it carries neither key and
  // renders exactly as it did before this existed.
  const surfaceArgs = docs ? {} : { live, tiers: pageTiers(config) }
  // The words beside the base when a gap pin chose it; asked only where a base
  // is shown, which is the branch range.
  const baseGap = () => gapNote(config, trimmed)
  // What a pass from this page is given against (feat-hub-relay-ready): the
  // phase this render names, else the one an armed gate waits on, and HEAD
  // only when the page reads the spec's own worktree.
  const envelope = pageEnvelope({
    readFrom,
    worktreePath: spec.worktreePath,
    headOf: () => trimmed(['rev-parse', 'HEAD']),
    phase: phaseNumber(flags.phase),
    gate,
  })
  let data = collectReview({
    spec,
    git,
    mode,
    ref,
    base,
    baseGap: base ? baseGap() : null,
    now,
    notes,
    gate,
    buttons,
    project: projectName(config),
    land: config.land && config.land.strategy,
    envelope,
    ...surfaceArgs,
    ...(docs ? { only: docs.owned, treePath: docs.tree } : {}),
  })

  // A CLEAN WORKING TREE IS NOT "NOTHING TO REVIEW". It is the state a phase
  // ends in: the page is rendered before the commit, the commit happens
  // immediately after, and from then on the working view is empty for the rest
  // of the spec's life. Falling back to the branch range is what keeps the page
  // answering after that commit.
  //
  // What could fool this: a *fresh* branch is clean too, and its branch range is
  // empty as well. That costs nothing, because the fallback is kept only when it
  // actually found something — so a spec with no work at all prints exactly what
  // it printed before any of this existed.
  //
  // An explicit `--branch` is never re-interpreted, and a non-empty working tree
  // is never swapped out from under the reader. The swap only ever replaces an
  // empty view, so no information is lost by it.
  //
  // `--docs` NEVER FALLS BACK. Its file set is this spec's documents and the
  // branch range is every file on the branch, so the swap would replace "the
  // spec you asked for" with "everything this branch changed" — and on the base
  // branch, where a backlog spec is read, that range is the whole of main. The
  // empty case is already refused above, so there is nothing here to rescue.
  let fellBack = false
  if (!docs && !flags.branch && data.totals.files === 0) {
    const fallbackBase = reviewBase()
    const mergeBase = trimmed(['merge-base', fallbackBase, 'HEAD'])
    // Cannot tell -> do nothing, exactly as the `--branch` path refuses. No
    // merge-base means base and HEAD share no history, and diffing against the
    // base tip would report every file in the project as changed.
    if (mergeBase) {
      const wider = collectReview({
        spec,
        git,
        mode: 'branch',
        ref: mergeBase,
        base: fallbackBase,
        baseGap: baseGap(),
        now,
        notes,
        gate,
        buttons,
        project: projectName(config),
        land: config.land && config.land.strategy,
        envelope,
        ...surfaceArgs,
        fellBack: true,
      })
      if (wider.totals.files > 0) {
        data = wider
        mode = 'branch'
        base = fallbackBase
        ref = mergeBase
        fellBack = true
      }
    }
  }

  // The written review is the model's half, and it arrives as JSON so no prose
  // ever has to round-trip through markup. Absent → the page renders without it.
  if (flags.review) {
    const raw = fs.readFileSync(path.resolve(flags.review), 'utf8')
    data.review = JSON.parse(raw)
  }

  // THE MACHINE HALF. It composes with the written review rather than replacing
  // it: a page can carry a person's read and a tool's findings at once, and
  // which is which is on every check as its `source`.
  //
  // `--docs` deliberately never runs them. A spec document is prose, not the
  // code these tools read, and spending a rate-limited review on one is waste.
  let reviewerOutcomes = null
  let reviewerGate = null
  if (flags.runReviewers && !docs && (config.review.reviewers || []).length) {
    const { checks, outcomes, gate: autoGate } = await cachedReviewerRun(config, {
      out,
      specFolder: spec.folder,
      files: data.files,
      worktree: spec.worktreePath,
      base: base || reviewBase(),
      scope: mode === 'branch' ? 'branch' : 'working',
      now,
      specDir: spec.path || null,
      phase: phaseNumber(flags.phase),
    })
    reviewerOutcomes = outcomes
    reviewerGate = autoGate || null
    // The written review's checks lead — a person's read is what the reader
    // came for — and the machine's follow, grouped by the reviewer that
    // produced them because `runReviewers` runs in sequence.
    data.review = {
      ...(data.review || {}),
      checks: [...((data.review && data.review.checks) || []), ...checks],
      reviewers: outcomes,
    }
  }

  // THE PHASE REPORT (feat-autonomous-run). The terminal block's rows, kept
  // per phase beside the notes so the served page — which re-renders from disk
  // — shows them too. Best-effort: a report that will not parse is said and
  // skipped, never a failed render.
  if (flags.report) {
    let parsed = null
    try {
      parsed = JSON.parse(fs.readFileSync(path.resolve(flags.report), 'utf8'))
    } catch (err) {
      process.stdout.write(`spec-env review: --report ${flags.report} is not readable JSON — page rendered without it\n`)
    }
    if (parsed !== null) {
      const valid = validateReport(parsed)
      const stored = readReport(out, spec.folder)
      if (!valid.ok) {
        process.stdout.write(`spec-env review: --report ignored — ${valid.reason}\n`)
      } else if (stored.corrupt) {
        process.stdout.write(`spec-env review: ${reviewReportPath(out)} is not readable JSON — move it aside; report not recorded\n`)
      } else {
        // The run's own live checks ride the phase's report, so the page and
        // the snapshot both show them. Absent when the phase recorded none.
        const selfRow = flags.phase ? require('./env/selfcheck.js').summaryFor(path.dirname(out), spec.folder, flags.phase) : null
        const rows = selfRow && !valid.rows.some((r) => r.field === 'Self-checks') ? validateReport([...valid.rows.flatMap((r) => [{ field: r.field, value: r.value }, ...r.more.map((v) => ({ field: '', value: v }))]), { field: 'Self-checks', value: selfRow }]).rows : valid.rows
        writeReport(out, recordReport(stored.report, { phase: flags.phase, title: valid.title, rows, at: now }))
      }
    }
  }

  writeReviewPage(out, renderReviewPage(data, { reviewHtml: pageHeadFor(out, spec.folder, buttons, spec.path) + renderReviewBlock(data.review) }))

  // THE KEPT PHASE PAGE. The same render, read-only, written where the next
  // phase's render will not reach it — so the run can be read phase by phase
  // after it has moved on. It needs a phase to be named, because a snapshot of
  // "whatever phase this is" is one nobody can find again.
  if (flags.snapshot) {
    const n = Number(flags.phase)
    if (!Number.isInteger(n) || n < 1) {
      process.stdout.write('spec-env review: --snapshot needs --phase <n> — no snapshot kept\n')
    } else {
      const snap = snapshotPath(out, n)
      fs.mkdirSync(path.dirname(snap), { recursive: true })
      fs.writeFileSync(snap, renderReviewPage({ ...data, buttons: 'snapshot' }, { reviewHtml: reportHtmlFor(out, spec.folder) + renderReviewBlock(data.review) }))
      if (!flags.json) process.stdout.write(`  snapshot: phase ${n} · ${snap}\n`)
    }
  }

  // RECORD WHAT THIS RENDER DECLARED, for the served copy to read back. The
  // daemon re-renders per request and is not the caller, so without this it can
  // only see what the work IS — enough for `authoring`, `nospec` and
  // `committing`, and blind to `midrun` and `refresh`, which say whether the run
  // had finished. `buttonsForView` takes only those two from here.
  //
  // Best-effort, like the reviewer cache: a record that could not be written
  // costs a served page its narrowing, which is the harmless direction, and it
  // must never fail a render.
  try {
    writeRenderRecord(out, { spec: spec.folder, buttons, at: now, ...(data.totals ? { totals: data.totals } : {}) })
  } catch {
    /* the page is the artefact; this is a note for the daemon */
  }


  // Resolved before the --json early return, so both outputs agree.
  const reader = resolveReader(config, process.env, process.platform)

  // A remote reader cannot open a path on this machine — that is the whole of
  // what detection established. Serving is how the engine answers it: a local
  // process, ended by one flag, leaving nothing behind. PUBLISHING is still
  // never automatic here; it leaves a page this tooling cannot remove, so it
  // stays an explicit ask no detection can stand in for.
  let served = null
  // What to say about the server, if anything. `current` and `unknown` say
  // nothing at all: the ordinary render must read exactly as it did before any
  // of this existed.
  let serverSaid = null
  // EVERY RENDER SERVES, because a `file://` page has no server to POST to and
  // so its verdict buttons have nowhere to go. The reader is not consulted here
  // any more — that gate is what handed a local machine a page it could read
  // and not answer.
  //
  // THE BIND STILL COMES FROM THE READER, and that is what makes this free of
  // new exposure: a remote reader binds every interface exactly as before, and
  // a local or unknown one binds loopback — `http://127.0.0.1` instead of
  // `file://`, which opens on the machine holding the page and, unlike
  // `file://`, can POST. Cannot-tell binds loopback, the harmless direction
  // (`.claude/rules/negative-checks.md` rule 4).
  // WHY THERE IS NO SERVED URL, when there is none. The `file://` line used to
  // mean "nobody asked for serving"; now that every render asks, it can only
  // mean the ask did not land — so the render says which: the operator turned
  // it off, or it failed and here is the reason.
  let noServeBecause = config.review.serve === 'never' ? 'review.serve is "never"' : null
  if (config.review.serve === 'always') {
    // THE BIND COMES FROM THE SETTING, not from a guess about the reader. That
    // guess was the last decision detection had, and it was wrong every time the
    // reader moved — a phone off the LAN, a local session reading a page whose
    // buttons cannot POST. `allowNetwork` is the project saying which surfaces
    // it permits, and the reader picks from what is listed.
    const host = config.review.allowNetwork ? '0.0.0.0' : '127.0.0.1'
    const up = await ensureReviewServer(dir, config, { host })
    // TRANSLATED, because `error` is a code for a caller and this line is read
    // by a person: `busy` alone does not say which port, and the port is the
    // whole of what they can act on. An unmapped code is passed through rather
    // than swallowed — a reason nobody anticipated still beats silence.
    if (up.error === 'busy') {
      noServeBecause = `port ${up.port} is already in use`
    } else if (up.error === 'unreadable') {
      noServeBecause = `a server is running (pid ${up.pid}) whose settings could not be read`
    } else if (up.error) {
      noServeBecause = String(up.error)
    }
    if (up.replaced === 'engine') {
      serverSaid = up.error
        ? // BOTH facts. A reader told only "could not start" cannot see why it
          // was trying, and "it is running an old engine and I could not replace
          // it" is the pair that explains the page they are about to open.
          `the server was running engine ${up.engineWas} and could not be replaced (${up.error}) — ` +
          `its pages are drawn by that engine`
        : `the server was running engine ${up.engineWas}; restarted on ${up.engineIs}`
    } else if (up.engine === 'newer') {
      // LOUD, because this render's own engine is the old one: its page is
      // served by a later engine than the one that wrote it.
      serverSaid = `the server runs engine ${up.engineWas}, newer than this one (${up.engineIs}) — kept it`
    }
    if (!up.error) {
      // The URLs come from the bind the server HAS, not the one asked for just
      // above — adoption can hand back a loopback server whatever was
      // requested. See `reviewServedUrls`.
      const urls = reviewServedUrls(up, offerableLanAddresses(), spec.folder)
      if (urls) {
        served = { ...urls, port: up.port, token: up.token, started: up.started }
      }
    }
  }

  // ONE STACK for both outputs, so `--json` and the text cannot disagree about
  // which tiers exist — or which one is hidden.
  // The network links carry this spec's pairing code (feat-review-link-pairs).
  // Only here, on what is printed: the page's own payload was built above.
  const directTiers = handedTiers(config, reviewTierStack({ served, fileUrl: reviewFileUrl(out), config, reader }), out, spec.folder)
  // THE HUB IS THE DOOR (feat-hub-is-the-door): the printed stack opens the
  // hub on this spec; `direct` keeps the review server's own tiers for tooling.
  const viaHub = await hubStackFor(dir, config, spec.folder, { served, directTiers, reader })
  const stackTiers = viaHub.tiers || directTiers

  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          spec: spec.folder,
          branch: spec.branch,
          // The tree the diff was read from — `spec.worktreePath` for every
          // mode but `docs`, where it would name a path that does not exist.
          worktree: readFrom,
          mode,
          base,
          fellBack,
          baseGap: data.baseGap,
          // The paths a committing verdict on this page must commit, so the
          // skill that routes on it never recomputes the set the reader saw.
          // Absent for every other mode, which keeps their output identical.
          // Project-relative: the pathspec `/commit` is handed runs from the
          // project folder.
          ...(docs ? { docs: { paths: docs.owned.map((p) => projectRelative(p, prefixOf(config))) } } : {}),
          out,
          reader: reader.reader,
          readerWhy: reader.why,
          served,
          // The same stack the text prints, so a skill reads the tiers rather
          // than parsing prose — and the two can never disagree, because both
          // come from `reviewTierStack`.
          tiers: stackTiers,
          // The review server's own tiers, whenever the hub's are printed.
          ...(viaHub.tiers ? { direct: directTiers } : {}),
          ...(viaHub.why ? { hub: viaHub.why } : {}),
          // Which served tiers one wait covers — the holding line's tiers, so a
          // banner never names a door the stack did not show.
          covers: waitCovers(stackTiers),
          // The same answer `live status --json` gives, from the same function,
          // so the page and the command cannot disagree. Always present, unlike
          // the tiers' optional keys: `unavailable` is a state a consumer needs
          // to see rather than an absence it has to interpret.
          live,
          // Absent when there IS a served URL, so a consumer that only ever
          // saw a served render sees no new key.
          ...(served ? {} : noServeBecause ? { notServed: noServeBecause } : {}),
          ...(serverSaid ? { server: serverSaid } : {}),
          fileUrl: reviewFileUrl(out),
          notesFile: reviewNotesPath(out),
          // Absent stays absent, exactly as it is in the page payload: the
          // committing set is what a caller that did not ask always got, so
          // reporting it would make every existing consumer see a new key.
          ...(data.buttons ? { buttons: data.buttons } : {}),
          reviewed: Boolean(data.review),
          // Absent unless reviewers actually ran, so a consumer that never
          // configured one sees no new key. An empty ARRAY would be a claim
          // that they ran and said nothing.
          ...(reviewerOutcomes ? { reviewers: reviewerOutcomes } : {}),
          // The auto gate's reading of this diff (feat-auto-review-gate):
          // `{ diffHash, blocking, ran, outcomes }`. Absent unless reviewers
          // ran, for the same reason as `reviewers`.
          ...(reviewerGate ? { gate: reviewerGate } : {}),
          totals: data.totals,
          notes: data.notes,
          merged,
          resolved: resolvedNow,
          ...(verdictReport ? { verdict: verdictReport } : {}),
          ...(outcomeSaid ? { outcome: outcomeSaid } : {}),
          ...(claimed ? { claimed } : {}),
          ...(dropped ? { dropped } : {}),
          ...(waiting.length ? { pending: waiting } : {}),
          files: data.files.map((f) => ({
            path: f.path,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
            whole: f.whole,
            noise: f.noise,
            hash: f.hash,
            accepted: f.accepted,
            acceptedAt: f.acceptedAt,
            comments: f.comments,
          })),
        },
        null,
        2,
      ) + '\n',
    )
    return
  }

  const t = data.totals
  const n = data.notes.totals
  const hasNotes = n.accepted + n.lapsed + n.unresolved + n.resolved > 0
  process.stdout.write(
    `spec-env review: ${spec.folder} (${
      fellBack ? `working tree clean — since ${base}` : mode === 'branch' ? `since ${base}` : 'uncommitted'
    })\n` +
      (data.baseGap ? `  base: ${base} — ${data.baseGap}\n` : '') +
      `  ${t.files} file${t.files === 1 ? '' : 's'}, +${t.additions} -${t.deletions}\n` +
      (merged
        ? `  merged: ${merged.accepted} accept${merged.accepted === 1 ? '' : 's'}, ` +
          `${merged.unaccepted} withdrawn, ${merged.comments} comment${merged.comments === 1 ? '' : 's'}\n`
        : '') +
      (resolvedNow
        ? `  resolved: ${resolvedNow.applied} comment${resolvedNow.applied === 1 ? '' : 's'}` +
          (resolvedNow.unknown.length
            ? ` (skipped ${resolvedNow.unknown.length} unknown id: ${resolvedNow.unknown.join(', ')})`
            : '') +
          '\n'
        : '') +
      // The verdict is said ONCE, on the line that already carries the review
      // state. An approve of a clean read has no counts to print, so the line
      // appears for a verdict too — but never for a blob that carried none.
      (hasNotes || verdictReport
        ? `  notes: ${n.accepted} accepted · ${n.lapsed} lapsed · ` +
          `${n.unresolved} open · ${n.resolved} resolved` +
          (verdictReport ? ` · ${verdictSaid(verdictReport)}` : '') +
          '\n'
        : '') +
      (claimed
        ? `  claimed: ${claimed.code} — ${claimed.accepted} accept${claimed.accepted === 1 ? '' : 's'}, ` +
          `${claimed.unaccepted} withdrawn, ${claimed.comments} comment${claimed.comments === 1 ? '' : 's'}` +
          // Last on the line rather than folded into the counts: a reader
          // scanning for what a press did finds the verb at the end of the one
          // line the claim prints, and a pass with no action reads exactly as it
          // did before this existed.
          (claimed.action ? ` · action: ${claimed.action}` : '') +
          '\n'
        : '') +
      (dropped ? `  dropped: ${dropped.code} — merged nothing\n` : '') +
      (waiting.length
        ? `  pending: ${waiting.length} waiting\n` +
          waiting
            .map(
              (p) =>
                `    ${p.code} · ${p.action || p.verdict || 'no verdict'} · ${pendingAge(p.at, now)}\n`,
            )
            .join('')
        : '') +
      (outcomeSaid ? `  outcome: ${outcomeSaid}\n` : '') +
      // Said only when it is true, so a review with no sidecar reads exactly as
      // it did before any of this existed.
      (stored.corrupt && !flags.notes
        ? `  notes: ${reviewNotesPath(out)} is not readable JSON — ignored, not overwritten\n`
        : '') +
      // Said only when there is something to say. `unknown` is the ordinary
      // state on a local machine, and announcing it would be noise about a
      // healthy session.
      (reader.reader === 'unknown'
        ? ''
        : `  reader: ${reader.reader}${reader.why ? ` (${reader.why})` : ''}\n`) +
      `  page: ${out}\n` +
      // THE STACK, in a fixed order, every tier named. The single `open:` line
      // it replaces asked the engine to pick which surface the reader could
      // use, and the engine cannot know — that guess failed three separate ways
      // in one day. Now every tier is listed, labelled, and either a URL or the
      // one command that turns it on.
      // Any runners-up print as `also:` lines inside their tier's own
      // rendering — `reviewTierLine` carries them.
      reviewStackText(stackTiers) +
      // WHICH TIERS THE WAIT COVERS, once, next to the stack. Every served door
      // is one room — the page POSTs to `location.pathname`, so each reaches
      // this server and this pending store.
      // Nothing at all for a `file://` page: there is no door to watch, and
      // the `not served:` line below says why.
      (waitCovers(stackTiers).length ? `  the wait covers ${waitCovers(stackTiers).join(' + ')}.\n` : '') +
      (viaHub.why ? `  hub:     ${viaHub.why}\n` : '') +
      // WHETHER IT IS ALSO RUNNING SOMEWHERE, which is the other way to judge a
      // change. `unavailable` prints nothing — see `liveStateLine`.
      (liveStateLine(live) ? `${liveStateLine(live)}\n` : '') +
      // The reason there is no served URL, when there is none. A `file://` link
      // with nothing said about it reads as the ordinary outcome, and it is not.
      (!served && noServeBecause ? `  not served: ${noServeBecause}\n` : '') +
      (served && served.started && !served.loopback
        ? '  serving: every provisioned spec, to anyone with a URL on your network.\n' +
          '  stop:  skitterspec spec-env review serve --stop\n'
        : '') +
      // One line, and only when something was actually done on the reader's
      // behalf. An action nobody asked for is reported, not hidden.
      (serverSaid ? `  ${serverSaid}\n` : '') +
      (t.files === 0 ? '  nothing to review — no changes found.\n' : ''),
  )
}

// Start/stop a spec's host dev servers on its reserved port block. Host dev
// servers (e.g. `pnpm dev`) need a block even on a worktree-only spec, so `up`
// allocates a slot if the spec has none (idempotent). The planner is pure
// (dev.js); the spawning/killing lives in supervise.js.
//
// `--plan` describes and touches nothing — no slot reserved, nothing spawned or
// killed — as it does on `up`, `bootstrap` and `hotfix land`. This verb once
// never received the flags, so `dev up --plan` started the very servers it was
// asked to describe (bug-dev-up-plan-starts-servers).
async function specEnvDev(dir, config, positional, flags = {}) {
  const action = positional[0]
  const specArg = positional[1]
  // The action must be named; the spec may be omitted (resolved from the registry).
  if (action !== 'up' && action !== 'down') {
    if (action) {
      process.stderr.write(`spec-env dev: unknown action "${action}" — one of up, down.\n`)
      process.exitCode = 1
    }
    process.stdout.write('Usage: skitterspec spec-env dev <up|down> [spec] [--plan]\n')
    return
  }
  const spec = resolveSpecWithWorktree(dir, config, specArg)
  if (!config.dev.length) {
    process.stdout.write(
      'spec-env dev: no dev processes configured — set "dev": [...] in env.config.json.\n',
    )
    return
  }

  const registry = readRegistry(dir, config)
  let slot
  if (action === 'up') {
    // Ensure a slot (idempotent) so the port block is reserved even worktree-only.
    // A plan computes the same slot and writes nothing.
    const alloc = allocateSlot(registry, spec.folder)
    slot = alloc.slot
    if (!flags.plan) writeRegistry(dir, config, alloc.registry)
  } else {
    // Teardown only needs the pid-file paths (keyed by folder, not slot), so the
    // slot value is immaterial — use the existing one, or 0 as a placeholder.
    slot = Object.prototype.hasOwnProperty.call(registry.slots, spec.folder)
      ? registry.slots[spec.folder]
      : 0
  }

  const plan = planDev(spec, slot, config)

  if (flags.plan) {
    // A live pid is the positive signal for "already running"; a missing or
    // stale pid file reads as would-start, which is what `up` would then do.
    const running = (proc) => {
      const pid = readPid(path.resolve(dir, proc.pidFile))
      return pid && isAlive(pid) ? pid : null
    }
    const out = [
      `spec-env dev ${action}: ${spec.folder}  slot ${slot}  (plan — nothing ${action === 'up' ? 'started' : 'stopped'})`,
    ]
    for (const proc of plan.procs) {
      const pid = running(proc)
      if (action === 'up') {
        out.push(
          pid
            ? `  ${proc.name}: port ${proc.port}  already running (pid ${pid})`
            : `  ${proc.name}: port ${proc.port}  would start: ${proc.command}`,
        )
      } else {
        out.push(`  ${proc.name}: ${pid ? `would stop pid ${pid}` : 'not running'}`)
      }
    }
    process.stdout.write(out.join('\n') + '\n')
    return
  }

  if (action === 'up') {
    const out = [`spec-env dev up: ${spec.folder}  slot ${slot}  (ports from ${plan.portOffset})`]
    for (const proc of plan.procs) {
      const res = startProcess(proc, { cwd: spec.projectPath, rootDir: dir })
      if (res.error) {
        out.push(`  ${proc.name}: port ${proc.port}  NOT STARTED — ${res.error}`)
        continue
      }
      let health = ''
      if (proc.health) {
        health = (await waitHealthy(proc.health)) ? '  health: ok' : '  health: TIMEOUT'
      }
      out.push(
        `  ${proc.name}: port ${proc.port}  pid ${res.pid}  ` +
          `${res.started ? 'started' : 'already running'}${health}`,
      )
    }
    out.push('')
    out.push(`  logs: ${stateDirLabel(config)}/logs/`)
    process.stdout.write(out.join('\n') + '\n')
  } else {
    const out = [`spec-env dev down: ${spec.folder}`]
    for (const proc of plan.procs) {
      const res = await stopProcess(proc, { rootDir: dir })
      out.push(`  ${proc.name}: ${res.stopped ? `stopped (pid ${res.pid})` : 'not running'}`)
    }
    process.stdout.write(out.join('\n') + '\n')
  }
}

// The `.spec-env`-style state dir label for user-facing messages.
function stateDirLabel(config) {
  return path.posix.dirname(config.registry) || '.spec-env'
}

/**
 * The engine script's mtime in ms, or null when it cannot be read.
 *
 * WHY MTIME AND NOT A CONTENT HASH: the dist is assembled from several files,
 * so a hash needs a manifest to stay honest, and this answers the only question
 * asked — is the code on disk newer than the process serving it? WHY NOT THE
 * PROCESS START TIME: `ps -o lstart=` is platform-specific and needs parsing,
 * while this is a number we write ourselves into a file we already write.
 *
 * Null is cannot-tell and adopts. See `staleServer`.
 */
function scriptMtimeOf(scriptPath) {
  try {
    return fs.statSync(scriptPath).mtimeMs
  } catch {
    return null
  }
}

/**
 * This repo's serve token, minted once and then read.
 *
 * STORED, NOT DERIVED, and the asymmetry with the port is the point. The port
 * is `PORT_BASE + hash(realpath(repo)) % PORT_SPAN` because a port is not a
 * secret and a stable one keeps a handed-out link working. The token is the
 * only guard on a non-loopback bind, and a repo path is guessable by anyone on
 * the machine — so deriving it the same way would buy stability with the single
 * property it exists for. It keeps all 48 random bits; only its lifetime moved.
 *
 * WHAT WOULD FOOL THIS: a token file someone has emptied or truncated. A short
 * or non-hex value is treated as absent and replaced, because a malformed token
 * cannot guard anything — and the alternative, refusing to serve, would take
 * the page away over a file nobody reads.
 */
function repoToken(dir, config) {
  const file = path.resolve(dir, `${stateDirLabel(config)}/review-token`)
  try {
    const found = String(fs.readFileSync(file, 'utf8')).trim()
    if (/^[0-9a-f]{12}$/.test(found)) return found
  } catch {
    // Absent is the ordinary first-run state, not a problem.
  }
  const minted = mintToken()
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, minted + '\n')
  } catch {
    // UNWRITEABLE IS NOT FATAL. The server can still serve on this token for
    // as long as it lives; what is lost is only the survival across a restart,
    // which is exactly where this started. Taking the page away instead would
    // be a worse answer to a read-only `.spec-env`.
  }
  return minted
}

// Where a checkout keeps its copy of the daemon, relative to its root: this
// monorepo developing itself, and a project that installed the package. Naming
// the distribution here is a path, not provider machinery — `init.js` and
// `PROVIDER_COMMANDS` above already know package names by name.
//
// EVERY DISTRIBUTION, not only the base. A project installs exactly one, and a
// superset missing here fell through to `__dirname` — the RUNNING copy — so a
// worktree's engine saw the primary's server as executing a different script,
// called it stale and stopped it (bug-review-serve-spawn-sh).
const DAEMON_LOCATIONS = [
  ...['skitterspec', 'skitterspec-linear', 'skitterspec-jira', 'skitterspec-github', 'skitterspec-azure-boards'].map(
    (pkg) => path.join('node_modules', '@skitterbyte', pkg, 'src', 'env', 'serve.js'),
  ),
  path.join('packages', 'common', 'src', 'env', 'serve.js'),
]

/**
 * The `serve.js` the daemon should actually execute.
 *
 * NOT `__dirname` — that is the module directory of whichever copy of the CLI
 * is running, and running one from a worktree pinned the daemon to that
 * worktree's tree (its `review.js` then resolves the page template into the
 * worktree's `assets/`). Teardown removed the worktree, the daemon carried on
 * answering on its port, and every render failed with ENOENT for every spec.
 *
 * `root` is the primary checkout, which every spec-env command has already
 * resolved. A copy found there outlives every worktree, which is the whole
 * point. Three states, and the third is the common one — a global install or
 * `npx` has no copy under the checkout at all — so it falls back to the running
 * module rather than refusing to serve. Being wrong there costs exactly what
 * happens today; refusing would cost a feature.
 */
function daemonScript(root) {
  if (root) {
    for (const rel of DAEMON_LOCATIONS) {
      const candidate = path.join(root, rel)
      if (fs.existsSync(candidate)) return candidate
    }
  }
  return path.join(__dirname, 'env', 'serve.js')
}

/**
 * Is a running server's recorded script still on disk?
 *
 * A POSITIVE SIGNAL, and the one adoption was missing: a live pid and a
 * readable settings file were treated as proof the server works, and neither
 * can see that the code the process is executing has been deleted.
 *
 * WHAT WOULD FOOL THIS: a settings file written before `script` was recorded
 * has no key to check. That absence is not evidence — it describes every
 * healthy server started by an older build — so it adopts as before. The
 * destructive reading would kill a working server over a key it never had
 * (`.claude/rules/negative-checks.md` rule 4).
 */
function serverScriptOk(settings) {
  const script = settings && settings.script
  if (!script) return true
  return fs.existsSync(script)
}

// The supervised review-server process descriptor. Same shape as the proxy's:
// a tiny detached node process reading its settings from a file, so a restart is
// a rewrite of that file rather than an argv change.
function serveProcFor(config, settingsFileAbs, { root = null } = {}) {
  const sdir = stateDirLabel(config)
  return {
    name: 'review-serve',
    // `argv` is what runs — node itself, no shell. It used to go through
    // `sh -c`, and a Windows session without Git's bin on PATH has no `sh`
    // (bug-review-serve-spawn-sh). `command` is the same thing for a person.
    argv: [process.execPath, daemonScript(root), settingsFileAbs],
    command: `node ${shellPath(daemonScript(root))} ${shellPath(settingsFileAbs)}`,
    script: daemonScript(root),
    env: {},
    logFile: `${sdir}/logs/review-serve.log`,
    pidFile: `${sdir}/pids/review-serve.pid`,
  }
}

// Interface names that mean "a network the reader's phone is not on". On the
// machine this was written for, `bridge100`/`bridge101` are Parallels and `en0`
// is the wifi the phone shares — so the real address is neither first nor last
// in `networkInterfaces()` order, and order alone is a coin toss.
//
// WHAT WOULD FOOL THIS: it reads interface NAMES, so a VPN on a renamed adapter,
// an unusual driver, or a platform that names things differently all rank wrong.
// That is exactly why the runners-up are printed rather than discarded — a bad
// guess costs a glance, not a dead end.
const VIRTUAL_IFACE = /^(bridge|vmnet|vnic|vboxnet|docker|utun|tap|tun|veth|ppp|awdl|llw)/i
const PHYSICAL_IFACE = /^(en|eth|wl)\d/i

// Within a tier, the range a phone most plausibly shares. Only ever a
// tie-break: a corporate LAN is legitimately 10/8, so this must never outrank
// the interface name.
function rangeRank(address) {
  if (/^192\.168\./.test(address)) return 0
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 1
  if (/^10\./.test(address)) return 2
  return 3
}

/**
 * Order this machine's non-loopback IPv4 addresses, best candidate first.
 *
 * PURE — takes the interface map as an argument rather than reading
 * `os.networkInterfaces()`, so a test states the machine it describes instead of
 * depending on the one it runs on. Same discipline as `detectReader` and its
 * environment, and for the same reason.
 */
function rankLanAddresses(nets) {
  const out = []
  for (const name of Object.keys(nets || {})) {
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue
      const tier = PHYSICAL_IFACE.test(name) ? 0 : VIRTUAL_IFACE.test(name) ? 2 : 1
      out.push({ address: net.address, iface: name, tier })
    }
  }
  // Stable sort, so an unrankable set keeps discovery order rather than
  // shuffling between runs.
  return out
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => a.tier - b.tier || rangeRank(a.address) - rangeRank(b.address) || a.i - b.i)
    .map(({ address, iface }) => ({ address, iface }))
}

// Every non-loopback IPv4 address of this machine, best candidate first, for
// printing a URL a phone on the same network can actually open.
function lanAddresses(nets = require('node:os').networkInterfaces()) {
  return rankLanAddresses(nets).map((e) => e.address)
}

/**
 * The addresses worth OFFERING as alternatives — physical and unknown
 * interfaces, never virtual ones.
 *
 * The ranking already puts virtuals last, so the best guess was right; what was
 * wrong was listing them at all. A render offered `10.211.55.2` and
 * `10.37.129.2` — both Parallels adapters — as alternatives to a working link,
 * and no phone can route to either. An alternative that cannot work is worse
 * than no alternative: it reads as something to try when the first one fails.
 *
 * WHAT WOULD FOOL THIS: an interface named outside both patterns is `unknown`
 * and therefore KEPT, because a machine with unusual naming is more likely to
 * have a real address than a fake one — being wrong that way offers one dud,
 * where the opposite hides the only address that works.
 */
function offerableLanAddresses(nets = require('node:os').networkInterfaces()) {
  const ranked = rankLanAddresses(nets)
  // A tailnet address IS reachable from a phone off the LAN, but macOS puts it
  // on `utunN`, which the virtual filter drops. It is appended after every
  // other offerable address so the wifi one stays the best guess at home.
  const tailnet = ranked.filter((e) => VIRTUAL_IFACE.test(e.iface) && isTailnetAddress(e.address))
  return ranked
    .filter((e) => !VIRTUAL_IFACE.test(e.iface))
    .concat(tailnet)
    .map((e) => e.address)
}

/**
 * Bring the review server up, or adopt the one already running.
 *
 * Shared by `serve` (which prints its own report) and by `review` on a remote
 * reader (which needs a URL, not a report). Only the STARTING is shared — how
 * each one talks about the result is its own business — so the two can never
 * drift on how a server comes up.
 *
 * Reuse is deliberate and load-bearing: restarting mints a fresh token, which
 * would silently kill a URL the operator already has open on their phone. Only
 * an explicit `serve` invocation (`restart`) is allowed to do that.
 *
 * Returns `{ port, token, loopback, pid, started }`, or `{ error }` — never
 * throws, because every caller's fallback is to carry on without a server.
 */
/**
 * The stack a review prints, through the hub (feat-hub-is-the-door).
 *
 * `{ tiers }` when the hub answered, `{ why }` when it could not (the caller
 * prints the review server's stack with a `hub:` line), and `{}` when the hub
 * is not asked at all: a page that is not served (the hub can only frame a
 * served page), `review.viaHub: false`, or a test run.
 *
 * A TEST RUN NEVER REACHES THE OPERATOR'S HUB. Under `node --test`
 * (`NODE_TEST_CONTEXT`) the hub is asked only when the test sets
 * `SKITTERSPEC_HUB_LINKS=1`, with `SKITTERSPEC_HUB_DIR` naming a hub of its
 * own; otherwise a suite of renders would start, or print, the real one.
 */
async function hubStackFor(dir, config, spec, { served, directTiers, reader, env = process.env, hub = null, path: pagePath = null, start = true } = {}) {
  if (!served) return {}
  if (config && config.review && config.review.viaHub === false) return {}
  if (env.NODE_TEST_CONTEXT && env.SKITTERSPEC_HUB_LINKS !== '1') return {}
  const link = require('./hub/link.js')
  const deps = hub || upDeps().hub
  const r = await link.hubLinks({
    project: link.hubProjectKey({ config, dir: primaryAnchor(dir, gitReader(dir)).dir }),
    spec,
    path: pagePath,
    start,
    hub: { running: () => deps.status().running, start: deps.start, tiers: deps.tiers },
  })
  if (r.fallback) return { why: `${r.why} — these links open the review server` }
  // The same rule `reviewTierStack` keeps: a reader on another machine is not
  // shown this machine's loopback, when a network door can take its place.
  const hidLocal = directTiers.find((t) => t.tier === 'local' && t.hidden)
  const tiers = r.tiers.map((t) => {
    if (t.tier !== 'local' || !hidLocal) return t
    const network = r.tiers.find((x) => x.tier === 'network')
    return network && network.url ? { ...t, hidden: true, reason: hidLocal.reason } : t
  })
  return { tiers, started: r.started }
}

/**
 * The running hub's own tiers, or null when it is not running or cannot be
 * asked. Starts nothing. Under `node --test` it answers null unless the test
 * opts in, as `hubStackFor` does.
 */
async function hubTiersIfRunning(config, { env = process.env, hub = null } = {}) {
  if (config && config.review && config.review.viaHub === false) return null
  if (env.NODE_TEST_CONTEXT && env.SKITTERSPEC_HUB_LINKS !== '1') return null
  try {
    const deps = hub || upDeps().hub
    if (!deps.status().running) return null
    const tiers = await deps.tiers()
    return Array.isArray(tiers) && tiers.length ? tiers : null
  } catch {
    return null
  }
}

/** A member's hub link, as `memberPageLink` picks: network, else loopback. */
function hubMemberLink(hubRaw, project, spec) {
  const tiers = require('./hub/link.js').hubSpecTiers(hubRaw, { project, spec })
  const by = (n) => tiers.find((t) => t.tier === n && t.url)
  return (by('network') || by('local') || {}).url || null
}

/**
 * The controls `skitterspec up | down | restart` composes (feat-one-command-up),
 * each one an existing verb's own code: `hub start|stop|status --json`,
 * `ensureReviewServer`, and the review server's pidfile and settings.
 */
function upDeps() {
  const hub = require('./hub/command.js')
  const hubDeps = (out) => ({
    out,
    addresses: offerableLanAddresses(),
    isTailnet: isTailnetAddress,
    resolveNames: () => require('./hub/names.js').machineNames({ addresses: offerableLanAddresses(), isTailnet: isTailnetAddress }),
    resolveServe: (settings) => require('./hub/tailnet.js').serveStatus(settings.tailnetPort),
  })
  const runHub = async (args) => {
    let text = ''
    const code = await hub.hubCommand(args, hubDeps({ write: (s) => { text += s; return true } }))
    let json = null
    try {
      json = JSON.parse(text)
    } catch {}
    return { code, text: text.trim(), json }
  }
  // Read synchronously from the hub's own files, so `up` can decide before acting.
  const hubStatus = () => {
    const stateDir = require('./hub/server.js').hubStateDir()
    const pid = readPid(path.join(stateDir, 'hub.pid'))
    const running = pid && isAlive(pid) ? pid : null
    const engine = running ? require('./hub/server.js').hubEngineLine(stateDir, running) : null
    return { running: Boolean(running), pid: running, engine }
  }
  const projectOf = (dir) => {
    try {
      const { config } = loadEnvConfig(dir)
      return { dir, config, name: projectName(config) || path.basename(dir) }
    } catch {
      return null
    }
  }
  const reviewBits = (p) => {
    const sdir = stateDirLabel(p.config)
    const settingsFile = path.resolve(p.dir, `${sdir}/review-serve.json`)
    return { settingsFile, proc: serveProcFor(p.config, settingsFile, { root: p.dir }) }
  }
  const urlsOf = (up) => {
    const addrs = offerableLanAddresses()
    const lan = addrs.find((a) => !isTailnetAddress(a)) || null
    const tail = addrs.find((a) => isTailnetAddress(a)) || null
    return {
      local: serveUrl('127.0.0.1', up),
      network: !up.loopback && lan ? serveUrl(lan, up) : null,
      tailnet: !up.loopback && tail ? serveUrl(tail, up) : null,
    }
  }
  return {
    here: () => {
      const dir = primaryAnchor(process.cwd(), gitReader(process.cwd())).dir
      return fs.existsSync(path.join(dir, 'specs', '.core', 'env.config.json')) ? projectOf(dir) : null
    },
    projects: () => require('./projects.js').list().filter((d) => fs.existsSync(path.join(d, 'specs', '.core', 'env.config.json'))).map(projectOf).filter(Boolean),
    hub: {
      status: () => {
        const s = hubStatus()
        return { ...s, tiers: [] }
      },
      start: async () => {
        const r = await runHub(['start', '--json'])
        if (r.code !== 0 || !r.json) return { ok: false, why: r.text.replace(/^skitterspec hub:\s*/, '') || 'the hub did not start' }
        return { ok: true, pid: r.json.pid, tiers: r.json.tiers || [] }
      },
      tiers: async () => {
        const r = await runHub(['status', '--json'])
        return (r.json && r.json.tiers) || []
      },
      stop: async () => {
        const before = hubStatus()
        await runHub(['stop'])
        return { stopped: before.running, pid: before.pid }
      },
    },
    review: {
      status: (p) => {
        const { settingsFile, proc } = reviewBits(p)
        const pid = readPid(path.resolve(p.dir, proc.pidFile))
        const running = pid && isAlive(pid) ? pid : null
        let settings = {}
        try {
          settings = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'))
        } catch {}
        const engine = running ? require('./engine-line.js').engineLine({ script: settings.script, current: proc.script, root: settings.engineRoot || null, version: settings.engine || null }) : null
        return { running: Boolean(running), pid: running, engine }
      },
      start: async (p, { restart = false } = {}) => {
        const host = p.config.review.allowNetwork ? '0.0.0.0' : '127.0.0.1'
        const up = await ensureReviewServer(p.dir, p.config, { host, restart })
        if (up.error) {
          const why = up.error === 'busy' ? `port ${up.port} is already in use` : up.error === 'unreadable' ? `a server is running (pid ${up.pid}) whose settings could not be read` : String(up.error)
          return { ok: false, why }
        }
        return { ok: true, pid: up.pid, started: Boolean(up.started), urls: urlsOf(up) }
      },
      stop: async (p) => {
        const { proc } = reviewBits(p)
        const pid = readPid(path.resolve(p.dir, proc.pidFile))
        const running = pid && isAlive(pid) ? pid : null
        if (running) await stopProcess(proc, { rootDir: p.dir })
        return { stopped: Boolean(running), pid: running }
      },
    },
    relay: () => {
      const stateDir = require('./hub/server.js').hubStateDir()
      const read = require('./hub/relay-config.js').readRelayConfig(stateDir)
      if (!read.config || !read.config.url) return { configured: false }
      const st = require('./hub/relay-client.js').readRelayStatus(stateDir).status || {}
      return {
        configured: true,
        url: read.config.url,
        state: st.state || null,
        lastPushAt: st.lastPushAt || null,
        lastError: st.lastError || null,
        // Where the RUNNING hub got it, from its own status; this shell's
        // environment is not the daemon's.
        secretFrom: st.secretFrom || (st.state === 'off' ? 'none' : null),
        publicUrl: read.config.publicUrl || null,
      }
    },
  }
}

async function ensureReviewServer(dir, config, { host = '127.0.0.1', port, restart = false } = {}) {
  const sdir = stateDirLabel(config)
  const abs = (rel) => path.resolve(dir, rel)
  const settingsFile = `${sdir}/review-serve.json`
  const proc = serveProcFor(config, abs(settingsFile), { root: dir })

  // A POSITIVE SIGNAL, not an absence: a pidfile on disk proves nothing (a
  // crashed process leaves one behind), so `isAlive` is what decides.
  const pid = readPid(abs(proc.pidFile))
  const running = pid && isAlive(pid) ? pid : null

  let replaced = false
  // What the replaced server was running, and the URL it was answering on.
  // Both survive into the result so the caller can say what happened, and the
  // token survives into the NEW server so the operator's link keeps working.
  let engineWas = null
  let reuseToken = null
  if (running && !restart) {
    let settings = null
    try {
      settings = JSON.parse(fs.readFileSync(abs(settingsFile), 'utf-8'))
    } catch {}
    if (settings && settings.port) {
      if (serverScriptOk(settings)) {
        const now = engineVersionFor(proc.script)
        const verdict = staleServer(settings.engine, now, settings.scriptMtime, scriptMtimeOf(proc.script))
        if (verdict !== 'stale') {
          const lb = settings.host === '127.0.0.1' || settings.host === 'localhost'
          return {
            port: settings.port,
            // How the RUNNING server's port was chosen, as it recorded it. A
            // server from before this was written has no answer; `null` says so
            // rather than recomputing one, because a recomputed answer could
            // disagree with the port actually being served.
            portSource: settings.portSource || null,
            token: settings.token || null,
            loopback: lb,
            pid: running,
            started: false,
            // `current` needs no comment and `unknown` claims nothing — a server
            // from before the version was recorded is healthy, not suspect.
            // `newer` is adopted too, and the render says so: replacing it would
            // put an older engine behind every spec's page.
            engine: verdict,
            engineWas: settings.engine || null,
            engineIs: now,
          }
        }
        // STALE: alive, addressable, its script still on disk — and drawing
        // every page with an engine that has been replaced underneath it. This
        // is invisible to every other check here, because each render IS
        // current: the counts move, the timestamp moves, the diff is right.
        // Only the renderer is old. Replace it rather than serve yesterday's
        // output under today's timestamp.
        replaced = 'engine'
        engineWas = settings.engine || null
        // KEEP THE URL. The operator is usually holding the old link on a phone,
        // and a token minted here would kill it silently — the very thing the
        // adoption path exists to avoid. Reused only when the bind is unchanged;
        // a loopback restart has no token to carry and needs none.
        reuseToken = settings.token || null
      } else {
        // Alive, addressable, and executing code that has been deleted — the
        // worktree it was started from is gone. It answers on the port and fails
        // on every page, so adopting it is worse than replacing it.
        replaced = 'script'
      }
    } else {
      // Running, but its settings are unreadable — we cannot address it, and
      // killing a server we cannot describe is worse than declining to use it.
      return { error: 'unreadable', pid: running }
    }
  }

  // `--port` wins, then an explicit `review.servePort` number, then the
  // derivation. `source` is recorded in the settings file below so `--status`
  // can say WHY this port, rather than leaving the operator to read config.js.
  const resolved = resolveServePort(config, dir, port)
  const usePort = resolved.port
  const loopback = host === '127.0.0.1' || host === 'localhost'
  // The token is the ONLY guard on a non-loopback bind, so it is minted with the
  // bind rather than offered as an option to forget. It is read from the repo's
  // own store, so it OUTLIVES THIS PROCESS: the port beside it is a pure
  // function of the repo path and stable across a restart by design, and a URL
  // whose two halves disagree about that is a URL that dies for no reason the
  // reader can see. Six were handed out for one repo in a single session.
  //
  // `reuseToken` still wins where a server is being replaced on the same bind —
  // now redundant rather than wrong, and left alone as its own guarantee.
  //
  // EVERY BIND CARRIES IT, loopback included, and on loopback it guards nothing:
  // a server reachable only from this machine needs no credential. It is there
  // so the URL has ONE SHAPE. The bind comes from reader detection, and that
  // detection flipped `unknown` → `remote` inside a single session — so a
  // token-only-on-network rule meant the same repo's address gained and lost a
  // path segment underneath whoever was holding it.
  const token = reuseToken || repoToken(dir, config)

  if (running) await stopProcess(proc, { rootDir: dir })

  // ASK ABOUT BOTH ADDRESSES, because a loopback bind and a wildcard bind
  // COEXIST under BSD semantics and neither probe sees the other:
  //
  //   - probing 127.0.0.1 for a 0.0.0.0 bind succeeds while a wildcard squatter
  //     holds the port — the substitution that let a leaked daemon sit on 7777
  //     while every render claimed to have started a server
  //   - probing 0.0.0.0 alone succeeds while something holds 127.0.0.1, which
  //     would leave a server answering on the LAN and not on `localhost` — the
  //     `local:` URL this CLI prints would be dead
  //
  // A port either half-taken is not usable, so both are asked and either
  // refuses. Deduped, so a loopback bind asks once.
  //
  // ASKED ONE AT A TIME, and that is load-bearing rather than tidy. The probe
  // binds, so two probes of one port contend with each other — and the BSD
  // coexistence this comment relies on is exactly what Linux does NOT do, where
  // a wildcard and a loopback bind of one port are mutually exclusive. Asked
  // concurrently the pair therefore reported a free port as busy, and the review
  // server refused to start on every Linux machine while macOS stayed green.
  // `portsInUseOn` owns the ordering; see its comment for the verification.
  const busy = await portsInUseOn(usePort, [host, '127.0.0.1'])
  if (busy.length)
    return { error: 'busy', port: usePort, portSource: resolved.source, replaced, engineWas }

  fs.mkdirSync(path.dirname(abs(settingsFile)), { recursive: true })
  fs.writeFileSync(
    abs(settingsFile),
    // `script` is recorded so adoption has something to check. Without it the
    // only evidence a server is healthy is that its process exists. `engine` is
    // the second half of the same idea: the script can still be on disk and be a
    // DIFFERENT VERSION of itself, which is invisible to every other check here
    // — the process is alive, the file exists, and every page it renders is
    // drawn by code that was replaced underneath it.
    JSON.stringify(
      {
        dir,
        port: usePort,
        portSource: resolved.source,
        host,
        token,
        script: proc.script,
        engine: engineVersionFor(proc.script),
        // Where that engine lives, so a status read after its folder is
        // deleted can still say which copy it was (feat-one-command-up).
        engineRoot: require('./engine-line.js').engineOf(proc.script).root,
        // Recorded so the NEXT adoption can tell a rebuild from a restart. A
        // version alone cannot: the dist is rebuilt at the same version all day.
        scriptMtime: scriptMtimeOf(proc.script),
      },
      null,
      2,
    ) + '\n',
  )
  const res = startProcess(proc, { cwd: dir, rootDir: dir })
  // Nothing was spawned, so there is nothing to wait for — and the reason is
  // the only thing worth handing back.
  if (res.error) return { error: `could not start the server (${res.error})`, port: usePort, replaced, engineWas }
  const up = await waitListening([usePort], { host: loopback ? host : '127.0.0.1' })
  // A PORT ANSWERING IS NOT PROOF THAT OUR PROCESS IS ANSWERING IT. `waitListening`
  // connects, and anything already bound satisfies a connect — so on its own it
  // reports success for a daemon that died on EADDRINUSE seconds earlier. The
  // process we spawned still being alive is the specific evidence; the port
  // answering is merely consistent with it.
  if (!up || !isAlive(res.pid)) {
    // The stale context rides out on the failure too. A caller that only learns
    // "could not start" cannot say WHY it was trying, and "your server is running
    // an old engine and I could not replace it" is two facts the reader needs.
    return { error: up ? 'died' : 'silent', port: usePort, pid: res.pid, replaced, engineWas }
  }

  return {
    port: usePort,
    token,
    loopback,
    pid: res.pid,
    started: true,
    replaced,
    engineWas,
    engineIs: engineVersionFor(proc.script),
  }
}

/**
 * `spec-env review serve` — stand up the local diff server.
 *
 * Three actions on one verb: start (the default), `--stop`, `--status`. The
 * pidfile is the single source of truth for all three, so `--status` cannot
 * claim a server that died and `--stop` cannot kill something it did not start.
 */
async function specEnvReviewServe(dir, config, flags) {
  const sdir = stateDirLabel(config)
  const abs = (rel) => path.resolve(dir, rel)
  const settingsFile = `${sdir}/review-serve.json`
  const proc = serveProcFor(config, abs(settingsFile), { root: dir })

  // A POSITIVE SIGNAL, not an absence: a pidfile on disk proves nothing (a
  // crashed process leaves one behind), so `isAlive` is what decides. Three
  // states — running, not running, and a stale file, which reads as not running
  // and is overwritten rather than reported as an error.
  const pid = readPid(abs(proc.pidFile))
  const running = pid && isAlive(pid) ? pid : null

  // ROTATION IS THE ONLY WAY TO CHANGE A TOKEN, and it says what it costs.
  // Every other path reads the stored one; a silent mint is the whole bug this
  // replaced, so the one place that mints deliberately announces it.
  if (flags.rotateToken) {
    const file = abs(`${sdir}/review-token`)
    const minted = mintToken()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, minted + '\n')
    process.stdout.write(
      'spec-env review serve: token rotated.\n' +
        '  EVERY LINK ALREADY HANDED OUT IS NOW DEAD — re-render and send the new one.\n' +
        (running
          ? `  the running server (pid ${running}) still answers on the old token; ` +
            '--stop it, then render again.\n'
          : ''),
    )
    return
  }

  if (flags.status) {
    if (!running) {
      process.stdout.write('spec-env review serve: not running.\n')
      return
    }
    let settings = {}
    try {
      settings = JSON.parse(fs.readFileSync(abs(settingsFile), 'utf-8'))
    } catch {}
    // Three states, and only one of them is worth a line. `current` is the
    // ordinary answer and needs no comment; `unknown` is a server from before
    // this was recorded, which is healthy and must not be accused of anything.
    const verdict = staleServer(settings.engine, engineVersionFor(proc.script))
    // The port AND how it was chosen, so "why is this on 7742?" is answered by
    // the tool. A server started before `portSource` was recorded has no answer
    // — the line then carries the port alone rather than a guess, because an
    // absence is not evidence of any particular source.
    const reason = servePortReason(settings.portSource)
    process.stdout.write(
      `spec-env review serve: running (pid ${running})\n` +
        (settings.port
          ? `  port:  ${settings.port}${reason ? ` (${reason})` : ''}\n`
          : '') +
        (settings.port ? `  local: ${serveUrl('127.0.0.1', settings)}\n` : '') +
        (() => {
          // Which copy of skitterspec it runs, and whether that copy still
          // exists (feat-one-command-up): a server left running from a
          // deleted worktree answers on its port and fails every page.
          const line = require('./engine-line.js').engineLine({ script: settings.script, current: proc.script, root: settings.engineRoot || null, version: settings.engine || null })
          return line.text ? `  engine: ${line.text}\n` : settings.engine ? `  engine: ${settings.engine}\n` : ''
        })() +
        (verdict === 'stale'
          ? `  the engine moved under it — this one is ${engineVersionFor(proc.script)}\n`
          : verdict === 'newer'
            ? `  newer than this engine (${engineVersionFor(proc.script)}) — kept, not downgraded\n`
            : ''),
    )
    return
  }

  if (flags.stop) {
    if (!running) {
      process.stdout.write('spec-env review serve: not running — nothing to stop.\n')
      return
    }
    await stopProcess(proc, { rootDir: dir })
    process.stdout.write(`spec-env review serve: stopped (pid ${running}).\n`)
    return
  }

  // Read what the running server is bound to BEFORE replacing it, so a restart
  // without `--host` keeps that bind instead of silently narrowing to loopback.
  let currentSettings = null
  try {
    currentSettings = running ? JSON.parse(fs.readFileSync(abs(settingsFile), 'utf-8')) : null
  } catch {}

  const started = await ensureReviewServer(dir, config, {
    host: restartHost(flags.host, currentSettings),
    port: flags.port,
    restart: true,
  })

  if (started.error === 'busy') {
    // NAME `servePort`, not only `--port`. `--port` moves this run aside and
    // leaves every link already handed out pointing at the busy port — which is
    // the bug this refusal used to send people straight into. Pinning
    // `review.servePort` is the durable fix: it is what the next link is built
    // from, so the move happens once and the links follow it.
    process.stdout.write(
      `spec-env review serve: port ${started.port} is already in use — ` +
        (started.portSource === 'derived'
          ? 'two repos derived the same port. '
          : '') +
        'pin a free one in specs/.core/env.config.json ("review": { "servePort": <n> }) ' +
        'so the links follow, or --stop if this is an older server.\n' +
        '  --port <n> moves this run only, and leaves existing links on the busy port.\n',
    )
    return
  }
  if (started.error === 'silent') {
    process.stdout.write(
      `spec-env review serve: started (pid ${started.pid}) but port ${started.port} never came up — ` +
        `see ${proc.logFile}\n`,
    )
    return
  }

  if (started.error) {
    process.stdout.write(`spec-env review serve: ${started.error} — see ${proc.logFile}\n`)
    return
  }

  const { port, token, loopback } = started
  const res = { pid: started.pid }

  const specs = servableSpecs(dir, config, gitReader(dir))
  process.stdout.write(
    `spec-env review serve: serving ${specs.length} spec${specs.length === 1 ? '' : 's'} ` +
      `(pid ${res.pid})\n` +
      `  local: ${serveUrl('127.0.0.1', { port, token })}\n` +
      (loopback
        ? ''
        : lanAddresses()
            .map((a) => `  lan:   ${serveUrl(a, { port, token })}\n`)
            .join('') +
          '  anyone with the lan URL can read every spec\'s diff while this runs.\n') +
      '  stop:  skitterspec spec-env review serve --stop\n',
  )
}

/**
 * The URLs to print for a served page — derived from the bind the server
 * ACTUALLY has, never from the one the caller asked for.
 *
 * `specEnvReview` requests `0.0.0.0` on a remote reader, but
 * `ensureReviewServer` adopts a server that is already running rather than
 * restarting it — deliberately, since a restart mints a fresh token and kills
 * the URL already open on someone's phone. So the server in hand may be
 * loopback-bound whatever was asked for, and printing `lanAddresses()` anyway
 * produced a URL that could not be opened, with nothing saying why.
 *
 * Loopback does not go widened silently. Restarting to satisfy the printout
 * would break the open URL to fix a description, so it prints the address that
 * works and names the command that widens it.
 */
function reviewServedUrls(up, addrs, folder) {
  const page = (host) => `${serveUrl(host, up)}${encodeURIComponent(folder)}`
  // ALWAYS AVAILABLE WHEN SERVED. A server bound to 0.0.0.0 answers on loopback
  // too, so `local` is a real tier in both binds — it is not an alternative to
  // the network URL, it is the same page from the machine holding it.
  const loopbackUrl = page('127.0.0.1')
  if (up.loopback) {
    return {
      loopbackUrl,
      url: page('127.0.0.1'),
      // No runners-up: every other address on this machine is one the server
      // is not listening on.
      alternates: [],
      loopback: true,
      widen: 'skitterspec spec-env review serve --host 0.0.0.0',
    }
  }
  // Best candidate first, with the rest kept: the ranking reads interface names
  // and can be wrong, so the alternates are offered rather than thrown away. No
  // address at all means nothing to offer, and the `file://` fallback is the
  // honest answer.
  if (!addrs.length) return { loopbackUrl, url: null, alternates: [], loopback: false, widen: null }
  return {
    loopbackUrl,
    url: page(addrs[0]),
    alternates: addrs.slice(1).map(page),
    loopback: false,
    widen: null,
  }
}

/**
 * The host a `--restart` should bind to.
 *
 * An explicit `--host` wins. Otherwise KEEP WHAT THE RUNNING SERVER HAD: a
 * restart defaulting back to `127.0.0.1` narrowed the bind silently, which is
 * how a `--host 0.0.0.0` server became unreachable without anyone touching a
 * flag.
 *
 * WHAT WOULD FOOL THIS: nothing running, or a settings file with no `host`.
 * Both read as loopback — the narrow branch — because widening a bind by
 * inference is the one direction that must never happen by accident
 * (`.claude/rules/negative-checks.md` rule 4).
 */
function restartHost(flagHost, settings) {
  if (flagHost) return flagHost
  return (settings && settings.host) || '127.0.0.1'
}

function serveUrl(hostname, { port, token }) {
  return `http://${hostname}:${port}/${token ? token + '/' : ''}`
}

// `spec-env connect` is retired (feat-drop-spec-connect): `/spec-live` is the
// one way to try a spec on the canonical ports, and a spec's own dev servers
// are reachable on their own ports through `spec-env dev up`. The verb stays as
// a one-line pointer, exit 0, so a script or habit that still types it is told
// where to go rather than handed an unknown-verb error.
function specEnvConnect(specArg) {
  const spec = specArg && specArg !== 'off' ? specArg : '<spec>'
  process.stdout.write(
    'spec-env connect: retired — use `/spec-live` to try a spec on your usual ports, ' +
      `or \`skitterspec spec-env dev up ${spec}\` for its own dev ports.\n`,
  )
}

// Dispatch `skitterspec spec-env <sub> [args] [--dir path]`. No-ops with a clear
// message when the feature isn't enabled (no specs/.core/env.config.json).
// Is the project's configured compose file actually on disk?
//
// Read from the PRIMARY CHECKOUT rather than the worktree, and that is forced
// rather than chosen: a fresh provision plans before `git worktree add` runs, so
// the worktree does not exist yet to be looked in. A compose file is committed
// at the repo root in every layout this supports, so the two answers agree
// wherever both could be read.
//
// Any failure to look is `undefined` — cannot-tell, which callers route to the
// branch that does not escalate — never `false`.
// Run a mutating git command; return { ok, err } (stderr captured, not swallowed).
function runGit(cwd, args) {
  try {
    execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, err: '' }
  } catch (error) {
    const err = (error.stderr && error.stderr.toString().trim()) || error.message
    return { ok: false, err }
  }
}

// Live overlay: test a spec on the already-running instance by checking its
// branch out in the primary checkout, so the running dev server hot-reloads the
// feature. The branch that's checked out IS the lock (assertPrimaryOnMain); the
// receipt is advisory metadata. `status` is read-only; `take` performs the switch
// (release/abort land in a later phase).
async function specEnvLive(dir, config, positional, flags) {
  // Both verbs exist to route around the work living somewhere other than the
  // checkout you are in — a proxy to a second stack, or a temporary branch swap.
  // Checkout mode closes that gap permanently, so there is nothing to route.
  if (config.mode === 'checkout') {
    process.stdout.write(
      'spec-env live: not applicable in checkout mode — the spec branch is already ' +
        'checked out here. `mode: checkout` is the permanent form of what live overlay ' +
        'does temporarily.\\n',
    )
    return
  }
  const { action, specArg, note } = liveGrammar(dir, config, positional)
  switch (action) {
    case 'status':
      // Only the bare form sets a note, and only for the one ambiguity the
      // report cannot describe. It prints ABOVE the report, not instead of it:
      // you asked a question and should still get the answer.
      if (note) process.stdout.write(note)
      specEnvLiveStatus(dir, config, specArg, flags)
      break
    case 'take':
      await specEnvLiveTake(dir, config, specArg, flags)
      break
    case 'release':
      await specEnvLiveRelease(dir, config, specArg)
      break
    case 'abort':
      await specEnvLiveAbort(dir, config)
      break
    case 'restore':
      specEnvLiveRestore(dir, config)
      break
    case 'snapshot':
      specEnvLiveSnapshot(dir, config, specArg)
      break
    default:
      process.stdout.write(
        'Usage: skitterspec spec-env live <spec>|off|<take|release|abort|status> [spec]\n' +
          '       live take <spec> --allow-migrations   (live.refusedReach: "live-confirm" only)\n' +
          '       live take <spec> --offered            spend the migrations bypass offer\n' +
          '       live take <spec> --snapshot           (live.refusedReach: "snapshot" only)\n' +
          '       live restore                          retry a restore that failed on release\n' +
          '       live snapshot [spec]                  snapshot the database of the live spec (refusedReach "snapshot")\n',
      )
  }
}

const LIVE_VERBS = new Set(['status', 'take', 'release', 'abort', 'restore', 'snapshot'])

// The two front doors every doc names — `/spec-live <spec>` and `/spec-live off`
// — translated to verbs. They live here rather than in the command because
// `.claude/commands/spec-live.md` relays `$ARGUMENTS` untranslated (it is a
// pre-executed script, with no model turn to rewrite them); the skill this
// replaced did the translation itself, which is how these forms came to be
// documented but unimplemented. `connect` needs no equivalent — its argument was
// always spec-shaped.
//
// VERB PRECEDENCE IS DELIBERATE, and so is the order below: the four verbs and
// the base branch are matched BEFORE the spec-name fallback, so a spec folder
// that happens to be called `status` cannot silently branch-switch the primary
// checkout. Such a spec is still reachable — as `live take status`. `off`
// releases whatever the base branch is called; naming
// the base branch itself still works. The literal `main` was dropped with no
// alias (feat-pr-mode-verbs): it named a branch most rc-flow repos lack.
function liveGrammar(dir, config, positional) {
  const [first, second] = positional
  if (!first) return bareLive(dir, config)
  if (LIVE_VERBS.has(first)) return { action: first, specArg: second }
  if (first === 'off' || first === resolveBaseBranch(config, gitReader(dir))) {
    return { action: 'release', specArg: undefined }
  }
  return { action: 'take', specArg: first }
}

/**
 * `/spec-live` with nothing after it: take the spec you are on, when there is
 * exactly one answer and the workbench is free — otherwise print the status
 * report.
 *
 * TWO POSITIVE SIGNALS, both required, and neither is an absence: a spec must
 * RESOLVE (not "no error"), and the primary checkout must be demonstrably on
 * base with no receipt (not "no evidence it is busy"). Every other state —
 * several worktrees, none, a spec already live, a hand-switched branch — is
 * *cannot tell*, and cannot-tell prints the report. That is the whole safety
 * argument for letting a bare command switch a branch at all: the one case it
 * acts on is the case with a single possible meaning.
 *
 * It decides WHICH VERB, never whether the verb is allowed. `specEnvLiveTake`
 * keeps every refusal it already had — dirty tree, hotfix, stateful spec,
 * migrations, a held instance — through `planTake`. Re-checking any of them here
 * would be a second copy free to drift from the first.
 */
function bareLive(dir, config) {
  // The workbench must be FREE, not merely un-refused — and it is asked FIRST,
  // before which spec is even a question. A held instance refuses every bare
  // take no matter what resolves, so the ambiguity note below would ask the
  // reader to name a spec that naming cannot help — an ask that buries the
  // report's own `in-flight:` line, which is the real answer. The report names
  // the branch, the in-flight spec and the receipt, so it already says why
  // nothing was taken, and a note here would only contradict it.
  const primary = assertPrimaryOnMain(config, gitReader(dir))
  const receipt = readReceipt(dir, config)
  if (!primary.onBase || (receipt && receipt.spec)) {
    return { action: 'status', specArg: undefined }
  }

  // The last-live record is a hint for READING which spec you mean, never for a
  // bare command that switches a branch on it — that stays one possible meaning.
  const choice = provisionedSpecChoice(dir, config, process.cwd(), { lastLive: false })
  if (!choice.folder) {
    // Several worktrees is the only cannot-tell the status report does not
    // explain — it reports on the repo, not on what you might have meant. With
    // none provisioned the report's own `in-flight:` line already says it.
    const note = choice.candidates.length
      ? `spec-env live: ${choice.candidates.length} specs have worktrees — name the one you mean:\n` +
        choice.candidates.map((f, i) => `  ${i + 1}. ${f}`).join('\n') +
        '\n'
      : undefined
    return { action: 'status', specArg: undefined, note }
  }

  // Resolved here rather than passed as `undefined`, so the verb acts on the
  // spec this function actually decided about.
  return { action: 'take', specArg: choice.folder }
}

// What `live take` rebases onto. Under PR landing the base branch moves only
// when the host merges, so local base is as stale as the last pull: fetch and
// rebase onto `<remote>/<base>`, which is also what the landing rebase targets.
// The take already rewrites the branch on every run, and the PR push is
// `--force-with-lease`, so this puts nothing new at risk. Trunk landing keeps
// local base — there the base branch is local work.
//
// WHAT WOULD FOOL THIS: a failed fetch (offline, no such remote, no such branch
// there) says nothing about whether the remote base moved. That is cannot-tell,
// so it falls back to local base and says so — never a refusal.
function liveRebaseTarget(dir, config, base) {
  if (config.land.strategy !== 'pr') return { onto: base, note: null }
  const remote = baseRemote(config)
  const onto = `${remote}/${base}`
  const fetched = runGit(dir, ['fetch', remote, base]).ok
  if (fetched && gitReader(dir)(['rev-parse', '--verify', '--quiet', `refs/remotes/${onto}`])) {
    return { onto, note: null }
  }
  return {
    onto: base,
    note: `could not fetch ${onto} — rebased onto local ${base}, which may be behind the remote`,
  }
}

// Take the running instance: rebase the spec's branch onto base, free it from its
// worktree, and check it out in the primary checkout so the dev server reloads it.
// A TAKE THAT DID NOT HAPPEN SAYS SO FIRST. Every outcome used to open
// `spec-env live take: …`, so a one-line refusal read like the success line,
// and an operator (ereqs, 2026-11-24) went to test a feature that was never
// switched in. The marker leads, the consequence follows, the reason after.
function notLive(folder, why) {
  return (
    `✖ NOT LIVE — spec-env live take refused ${folder}; nothing switched, ` +
    `the running instance is unchanged.\n\n  ${why}\n`
  )
}

async function specEnvLiveTake(dir, config, specArg, flags = {}) {
  const spec = resolveSpecWithWorktree(dir, config, specArg)

  // Probe the primary checkout's git state (IO stays here; the planner is pure).
  const primaryGit = gitReader(dir)
  const primary = assertPrimaryOnMain(config, primaryGit)
  const base = resolveBaseBranch(config, primaryGit)
  const status = primaryGit(['status', '--porcelain'])
  const clean = status !== null && status.length === 0
  const worktreeExists = fs.existsSync(spec.worktreePath)
  // The tree the rebase actually runs in. Unreadable → treated as dirty: being
  // wrong that way costs a message, the other way moves work we could not see.
  const wtStatus = worktreeExists ? gitReader(spec.worktreePath)(['status', '--porcelain']) : ''
  const worktreeClean = wtStatus !== null && wtStatus.length === 0
  const baseMainCommit = primaryGit(['rev-parse', 'HEAD'])
  const { onto, note: rebaseNote } = liveRebaseTarget(dir, config, base)

  // Diff onto...branch to spot migration / dependency changes (best-effort) —
  // against the target the rebase will replay over, so both read the same commits.
  // `changedFiles` keeps the difference the two checks above can ignore: a
  // diff git would not answer is null (unknown), which runs `afterSwitch`'s
  // conditional entries rather than skipping them.
  const changed = primaryGit(['diff', '--name-only', `${onto}...${spec.branch}`])
  const files = changed ? changed.split('\n').filter(Boolean) : []
  const changedFiles = changed === null ? null : files
  const depsHit = depsChanged(files, config.setupTriggers)

  // Verify-only: probe the declared canonical (frontPort) ports of the HOT dev
  // entries. None declared → no health gate (serverUp = null); the switch
  // proceeds with a warning. A `reload: "restart"` entry is never probed: an
  // IDE-hosted app that is not running is the normal state, not a refusal.
  const hotDev = config.dev.filter((d) => d.reload !== 'restart')
  const restartApps = config.dev.filter((d) => d.reload === 'restart').map((d) => d.name)
  const canonicalPorts = hotDev.map((d) => d.frontPort).filter((p) => typeof p === 'number')
  let serverUp = null
  if (canonicalPorts.length) {
    const up = await portsAnswering(canonicalPorts, config.live.host)
    serverUp = up.length === canonicalPorts.length
  }

  // The migrations bypass is offered once per branch HEAD (`--offered` spends
  // it) — new commits are new work, so they may be asked about again.
  const branchHead = worktreeExists ? gitReader(spec.worktreePath)(['rev-parse', 'HEAD']) : null
  const bypassLedger = readBypass(dir, config)
  if (flags.offered) {
    writeBypass(dir, config, recordBypass(bypassLedger, spec.folder, { kind: 'offered', head: branchHead }))
    process.stdout.write(
      `spec-env live take: the migrations bypass for ${spec.folder} is spent at ` +
        `${branchHead ? branchHead.slice(0, 7) : 'an unknown HEAD'} — nothing was taken live.\n`,
    )
    return
  }
  if (config.live.refusedReachInvalid) {
    process.stdout.write(
      `spec-env live take: live.refusedReach "${config.live.refusedReachInvalid}" is not one of ` +
        'worktree · pr · live-confirm · snapshot — read as unset.\n',
    )
  }
  if (config.live.refusedReachUnusable) {
    process.stdout.write(`spec-env live take: live.${config.live.refusedReachUnusable}.\n`)
  }
  const hitMigrations = migrationsHit(files, config.live.migrations)
  const heldSince = new Date().toISOString()

  const plan = planTake(spec, config, {
    primary,
    primaryPath: dir,
    inFlight: (readReceipt(dir, config) || {}).spec || null,
    clean,
    worktreeClean,
    worktreeExists,
    base,
    baseMainCommit,
    rebaseOnto: onto,
    rebaseNote,
    serverUp,
    canonicalPorts,
    restartApps,
    migrationsHit: hitMigrations,
    allowMigrations: flags.allowMigrations === true,
    migrationsOfferSpent: bypassOffered(bypassLedger, spec.folder, branchHead),
    depsChanged: depsHit,
    changedFiles,
    snapshot: flags.snapshot === true,
    snapshotPath: snapshotPathFor(dir, config, spec.folder, heldSince),
    holder: primaryGit(['config', 'user.name']) || 'unknown',
    heldSince,
  })

  if (plan.blocked) {
    // A MACHINE-READABLE REFUSAL, so a caller reads the offer rather than
    // parsing the sentence. `take` had no `--json` at all, and a skill
    // scraping `blocked — …` prose for a command to run is exactly the kind of
    // second implementation that drifts out of step with the first.
    if (flags.json) {
      process.stdout.write(
        JSON.stringify(
          {
            spec: spec.folder,
            blocked: true,
            reason: plan.reason,
            // Absent stays absent — most refusals have no way out to declare.
            ...(plan.offer ? { offer: plan.offer } : {}),
          },
          null,
          2,
        ) + '\n',
      )
      return
    }
    // THE OFFER IS NAMED IN THE TEXT TOO, not only in `--json`. A reader in a
    // plain terminal is the one person a picker cannot reach, and they are
    // entitled to the same way out — so the refusal prints what it would have
    // offered rather than making a harness the only route to it.
    process.stdout.write(
      notLive(spec.folder, `blocked — ${plan.reason}.`) +
        (plan.offer ? `  ${plan.offer.label}: ${plan.offer.command}\n` : ''),
    )
    return
  }

  // The snapshot comes BEFORE any git command (a dev server that migrates on
  // reload would otherwise migrate first). A failed one switches nothing. A
  // git failure after it also switches nothing, so the snapshot it made is no
  // longer anyone's and is removed — the database it copied was never changed.
  const dropSnapshot = () => {
    if (plan.snapshot) fs.rmSync(plan.snapshot.path, { recursive: true, force: true })
  }
  if (plan.snapshot) {
    const snap = runSnapshot(plan.snapshot, dir)
    if (!snap.ok) {
      dropSnapshot()
      process.stdout.write(
        notLive(
          spec.folder,
          `the snapshot command failed (${snap.status}) — nothing switched:\n` +
            snap.tail.map((l) => `    ${l}`).join('\n'),
        ),
      )
      return
    }
  }

  // Execute the switch. Rebase first; on conflict, abort and bail (state untouched).
  const reb = runGit(spec.worktreePath, ['rebase', onto])
  if (!reb.ok) {
    dropSnapshot()
    // A rebase fails two ways and they need different answers. It can REFUSE TO
    // START (unstaged changes, a missing base) — nothing to abort, nothing to
    // resolve — or start and CONFLICT. Calling both "hit conflicts" sent people
    // hunting a conflict that did not exist, and `--abort` on a rebase that
    // never began discarded git's own explanation of what was actually wrong.
    const started = runGit(spec.worktreePath, ['rebase', '--show-current-patch']).ok
    if (started) runGit(spec.worktreePath, ['rebase', '--abort'])
    process.stdout.write(
      notLive(
        spec.folder,
        started
          ? `rebase of ${spec.branch} onto ${onto} hit conflicts — ` +
              `resolve them in ${spec.worktreePath}, then retry.`
          : `rebase of ${spec.branch} onto ${onto} could not start — ` +
              `git said:\n    ${reb.err.split('\n').join('\n    ')}`,
      ),
    )
    return
  }
  const det = runGit(spec.worktreePath, ['switch', '--detach'])
  if (!det.ok) {
    dropSnapshot()
    process.stdout.write(notLive(spec.folder, `could not detach the worktree — ${det.err}`))
    return
  }
  const co = runGit(dir, ['checkout', spec.branch])
  if (!co.ok) {
    // Roll the detach back so the worktree keeps its branch.
    runGit(spec.worktreePath, ['switch', spec.branch])
    dropSnapshot()
    process.stdout.write(
      notLive(spec.folder, `could not check out ${spec.branch} in the primary checkout — ${co.err}`),
    )
    return
  }
  // The HEAD the primary checkout now stands on: "migrations changed since
  // take" is measured from here, so edits made live are told apart from the
  // branch's own migrations, which the take already judged.
  const headAtTake = primaryGit(['rev-parse', 'HEAD'])
  const receipt = writeReceipt(dir, config, { ...plan.receipt, ...(headAtTake ? { headAtTake } : {}) })
  // The record a bypass owes: who took a migrations branch live, at which HEAD.
  if (hitMigrations && flags.allowMigrations === true && config.live.refusedReach === 'live-confirm') {
    writeBypass(dir, config, recordBypass(bypassLedger, spec.folder, {
      kind: 'allowed', head: branchHead, at: plan.receipt.heldSince, by: plan.receipt.holder,
    }))
  }
  // Another spec is now the one on this checkout; the last release no longer is.
  const last = readLastLive(dir, config)
  if (last && last.spec !== spec.folder) clearLastLive(dir, config)

  const out = [`spec-env live take: ${spec.folder} is live on the primary checkout`]
  out.push('')
  out.push(`  primary:   now on ${receipt.branch} (was ${base} @ ${receipt.baseMainCommit.slice(0, 7)})`)
  out.push(`  worktree:  ${spec.worktreePath} (detached — branch handed to the primary checkout)`)
  // Where the work goes from here, so a session that typed `/spec-live`
  // learns it without asking: edits in the detached worktree reach nothing.
  out.push(`  build in:  ${dir} (edits hot-reload; commits advance ${receipt.branch})`)
  if (onto !== base) out.push(`  rebased:   onto ${onto} (PR landing — the remote base)`)
  if (receipt.snapshot) out.push(`  snapshot:  ${receipt.snapshot.path} (restored on release)`)
  // After the receipt, so a failed command leaves a switch that `release` and
  // `status` both know about — the switch stands either way.
  out.push(...runAfterSwitch(plan.afterSwitch).lines)
  for (const w of plan.warnings) out.push(`  ! ${w}`)
  out.push('')
  out.push('  Test at your canonical URL; release with: /spec-live off')
  process.stdout.write(out.join('\n') + '\n')
}

// Release the running instance: hand the primary checkout back to base and
// re-isolate the spec's branch into its worktree. With no spec arg, the live spec
// is read from the receipt (this is what `/spec-live off` runs).
async function specEnvLiveRelease(dir, config, specArg) {
  const receipt = readReceipt(dir, config)
  const target = specArg || (receipt && receipt.spec)
  if (!target) {
    const primaryGit = gitReader(dir)
    const primary = assertPrimaryOnMain(config, primaryGit)
    process.stdout.write(
      primary.onBase
        ? `spec-env live release: nothing is live — the primary checkout is on ${primary.baseBranch}.\n`
        : `spec-env live release: no receipt, but the primary checkout is on ${primary.branch} — ` +
            'use `spec-env live abort` to recover.\n',
    )
    return
  }

  const spec = resolveSpecWithWorktree(dir, config, target)
  const primaryGit = gitReader(dir)
  const primary = assertPrimaryOnMain(config, primaryGit)
  const base = resolveBaseBranch(config, primaryGit)
  const status = primaryGit(['status', '--porcelain'])
  const clean = status !== null && status.length === 0
  const worktreeExists = fs.existsSync(spec.worktreePath)
  // The files take brought in, read before the checkout moves HEAD: the switch
  // back reverts the same set. null when git would not say — unknown, not empty.
  const changed = primaryGit(['diff', '--name-only', `${base}...${spec.branch}`])
  const changedFiles = changed === null ? null : changed.split('\n').filter(Boolean)

  const plan = planRelease(spec, config, {
    primary,
    primaryPath: dir,
    base,
    // Only THIS spec's receipt can owe this release a restore.
    receipt: receipt && receipt.spec === spec.folder ? receipt : null,
    clean,
    worktreeExists,
    restartApps: config.dev.filter((d) => d.reload === 'restart').map((d) => d.name),
    changedFiles,
  })

  if (plan.noop) {
    process.stdout.write(`spec-env live release: ${plan.reason}.\n`)
    return
  }
  if (plan.blocked) {
    process.stdout.write(`spec-env live release: blocked — ${plan.reason}.\n`)
    return
  }

  const co = runGit(dir, ['checkout', base])
  if (!co.ok) {
    process.stdout.write(`spec-env live release: could not check out ${base} — ${co.err}\n`)
    return
  }
  if (worktreeExists) runGit(spec.worktreePath, ['switch', spec.branch])
  // The receipt clears either way: the switch stands. A restore still owed is
  // carried by its own record (`live-restore.json`) from here.
  clearReceipt(dir, config)
  // After the checkout, before `afterSwitch` — base's own commands run
  // against the database base expects.
  const restored = plan.restore ? restoreSnapshot(dir, config, plan.restore, dir) : { lines: [] }
  // Remembered so a bare resolve from here still names this spec — the session
  // is now standing in the primary checkout, which says nothing on its own.
  writeLastLive(dir, config, { spec: spec.folder, worktree: spec.projectPath })

  process.stdout.write(
    `spec-env live release: ${spec.folder} released — primary back on ${base}, ` +
      `${spec.branch} re-isolated to its worktree.\n` +
      // The project folder, not the worktree root: it is what `/spec-next
      // --worktree` checks against `resolve`'s own `worktree:` line.
      `  worktree:  ${spec.projectPath}\n` +
      `  next:      /spec-next --worktree ${shellPath(spec.projectPath)}\n` +
      restored.lines.map((l) => `${l}\n`).join('') +
      runAfterSwitch(plan.afterSwitch).lines.map((l) => `${l}\n`).join('') +
      plan.warnings.map((w) => `  ! ${w}\n`).join(''),
  )
}

// Crash recovery: force the primary checkout back to base from the receipt and
// re-isolate, without discarding uncommitted work (it refuses on a dirty tree).
async function specEnvLiveAbort(dir, config) {
  const receipt = readReceipt(dir, config)
  const primaryGit = gitReader(dir)
  const primary = assertPrimaryOnMain(config, primaryGit)
  const base = resolveBaseBranch(config, primaryGit)
  const status = primaryGit(['status', '--porcelain'])
  const clean = status !== null && status.length === 0

  // Resolve the worktree from the receipt (best-effort — may be gone/unresolvable).
  let worktreePath = null
  if (receipt) {
    try {
      worktreePath = resolveSpecWithWorktree(dir, config, receipt.spec).worktreePath
    } catch {
      worktreePath = null
    }
  }
  const worktreeExists = worktreePath !== null && fs.existsSync(worktreePath)

  const plan = planAbort(config, {
    receipt,
    primary,
    primaryPath: dir,
    base,
    clean,
    worktreeExists,
    worktreePath,
  })

  if (plan.noop) {
    process.stdout.write(`spec-env live abort: ${plan.reason}.\n`)
    return
  }
  if (plan.blocked) {
    process.stdout.write(`spec-env live abort: blocked — ${plan.reason}.\n`)
    return
  }

  if (!primary.onBase) {
    const co = runGit(dir, ['checkout', base])
    if (!co.ok) {
      process.stdout.write(`spec-env live abort: could not check out ${base} — ${co.err}\n`)
      return
    }
  }
  if (worktreeExists) runGit(worktreePath, ['switch', plan.branch])
  clearReceipt(dir, config)
  const restored = plan.restore ? restoreSnapshot(dir, config, plan.restore, dir) : { lines: [] }

  process.stdout.write(
    `spec-env live abort: recovered — primary back on ${base}` +
      (worktreeExists ? `, ${plan.branch} re-isolated to its worktree` : '') +
      '.\n' +
      restored.lines.map((l) => `${l}\n`).join(''),
  )
}

// Retry a restore that failed on a hand-back. A no-op with nothing pending. An
// unreadable record names no snapshot to restore, so it is reported and kept —
// never guessed at, and never deleted.
function specEnvLiveRestore(dir, config) {
  const pending = readPendingRestore(dir, config)
  if (!pending) {
    process.stdout.write('spec-env live restore: nothing to restore — no restore is pending.\n')
    return
  }
  if (pending.unreadable) {
    process.stdout.write(
      `spec-env live restore: blocked — .spec-env/live-restore.json is unreadable (${pending.error}); ` +
        'restore by hand from .spec-env/snapshots/, then delete the record.\n',
    )
    return
  }
  const step = { command: config.live.restore || null, path: pending.path, spec: pending.spec || null }
  const res = restoreSnapshot(dir, config, step, dir)
  process.stdout.write(
    `spec-env live restore: ${res.ok ? 'restored' : 'still pending'}` +
      (pending.spec ? ` — ${pending.spec}` : '') +
      '\n' +
      res.lines.map((l) => `${l}\n`).join(''),
  )
}

/**
 * Migration files changed in the primary checkout since the take, or null.
 *
 * Measured against the receipt's `headAtTake` with the working tree included,
 * so an uncommitted migration written while live counts as soon as it is on
 * disk (`git diff <sha>` compares the tree, not HEAD), plus untracked files.
 *
 * WHAT WOULD FOOL THIS: a receipt from before `headAtTake` existed, or a git
 * that will not answer, gives null — cannot tell, which prints nothing. A
 * migration the dev server already applied and someone then reverted reads as
 * unchanged; the database still carries it. That is the snapshot's job, not
 * this line's.
 */
function liveMigrationsChanged(dir, config, receipt) {
  if (!receipt || !receipt.headAtTake) return null
  const git = gitReader(repoRootOf(dir, config))
  const diff = git(['diff', '--name-only', receipt.headAtTake])
  const untracked = git(['ls-files', '--others', '--exclude-standard'])
  if (diff === null || untracked === null) return null
  const changed = [...diff.split('\n'), ...untracked.split('\n')].filter(Boolean)
  return migrationsSinceTake(receipt, changed, config.live && config.live.migrations)
}

/**
 * `live snapshot [spec]` — snapshot the database of the spec that is live,
 * after the take, so a migration written while live can still be undone on
 * release (feat-live-edits-follow decision 3).
 *
 * It runs BEFORE the migration is written: a skill calls it on the first
 * migration file it is about to write while live, under
 * `live.refusedReach: "snapshot"`. A take that already snapshotted owns the
 * restore, so this is then a no-op rather than a second, later copy that would
 * restore a database already carrying the branch's own migrations.
 */
function specEnvLiveSnapshot(dir, config, specArg) {
  const say = (line) => process.stdout.write(`spec-env live snapshot: ${line}\n`)
  const receipt = readReceipt(dir, config)
  const { onBase, branch } = assertPrimaryOnMain(config, gitReader(dir))
  if (!receipt || !receipt.spec || onBase || branch !== receipt.branch) {
    say('blocked — nothing is live, so there is no database to snapshot for it.')
    return
  }
  if (specArg && path.basename(specArg) !== receipt.spec) {
    say(`blocked — ${receipt.spec} is live, not ${path.basename(specArg)}.`)
    return
  }
  const live = config.live || {}
  if (live.refusedReach !== 'snapshot' || !live.snapshot || !live.restore) {
    say(
      'blocked — this project does not snapshot (it needs `live.refusedReach: "snapshot"` ' +
        'with both `live.snapshot` and `live.restore` set).',
    )
    return
  }
  if (receipt.snapshot && receipt.snapshot.path) {
    say(`already held — ${receipt.snapshot.path} (restored on release). Nothing to do.`)
    return
  }
  const at = new Date().toISOString()
  const step = { command: live.snapshot, path: snapshotPathFor(dir, config, receipt.spec, at) }
  const snap = runSnapshot(step, dir)
  if (!snap.ok) {
    fs.rmSync(step.path, { recursive: true, force: true })
    say(`the snapshot command failed (${snap.status}) — nothing recorded:\n` + snap.tail.map((l) => `    ${l}`).join('\n'))
    return
  }
  writeReceipt(dir, config, { ...receipt, snapshot: { path: step.path, at } })
  say(`${receipt.spec} — ${step.path} (restored on release; data written while live is lost)`)
}

function specEnvLiveStatus(dir, config, specArg, flags) {
  const { onBase, branch, baseBranch } = assertPrimaryOnMain(config, gitReader(dir))
  const json = Boolean(flags && flags.json)

  // Per-spec query (`live status <spec>`): a clear yes/no verdict /spec-start and
  // skill branches on to decide whether to skip worktree provisioning and work in
  // the primary checkout. The stable `live:      yes|no` line is the machine seam.
  if (specArg) {
    const spec = resolveSpecWithWorktree(dir, config, specArg)
    const live = !onBase && branch === spec.branch
    // `--json` answers with the SAME function the review render uses, so a page
    // and this command can never disagree about whether a spec is live. The
    // text form above is left exactly as it was: `/spec-start` reads its
    // `live:      yes|no` line, and a flag must not move a seam.
    if (json) {
      process.stdout.write(
        JSON.stringify(
          {
            spec: spec.folder,
            branch: spec.branch,
            primary: branch || null,
            base: baseBranch,
            live: liveStateFor(spec, liveContext(dir, config, spec, { onBase, primaryBranch: branch })),
          },
          null,
          2,
        ) + '\n',
      )
      return
    }
    process.stdout.write(
      `spec-env live status: ${spec.folder}\n` +
        `  spec:      ${spec.folder}  (branch ${spec.branch})\n` +
        `  primary:   ${branch || '(detached)'}\n` +
        `  live:      ${
          live
            ? `yes — ${spec.folder} holds the primary checkout; work there`
            : `no — primary is on ${branch || '(detached)'}`
        }\n`,
    )
    return
  }

  const receipt = readReceipt(dir, config)
  const pendingRestore = readPendingRestore(dir, config)
  const restoreWarning = pendingRestoreWarning(pendingRestore)
  const state = onBase
    ? 'on base — free'
    : `feature in control — not on ${baseBranch}`

  // `in-flight:` is a MACHINE SEAM, like the per-spec `live:` line above, and
  // `/spec-next` reads it to decide which spec it is allowed to build. It answers
  // in three states rather than two, because "cannot tell" is real here: a branch
  // switched by hand carries no receipt, so the spec is unknown even though the
  // checkout is plainly busy. Reporting that as `none` would invite building the
  // wrong spec; reporting the branch says what is true and lets the caller stop.
  const inFlight = onBase
    ? 'none — the workbench is free'
    : receipt && receipt.spec
      ? `${receipt.spec}  (branch ${branch || '(detached)'})`
      : `unknown  (branch ${branch || '(detached)'} — no receipt; switched by hand?)`
  const migrationsChanged = !onBase && receipt && receipt.branch === branch ? liveMigrationsChanged(dir, config, receipt) : null

  if (json) {
    process.stdout.write(
      JSON.stringify(
        {
          primary: branch || null,
          base: baseBranch,
          onBase,
          // The three-state answer the text's `in-flight:` line carries, kept
          // as three states here too: a branch switched by hand leaves no
          // receipt, so the spec is `null` while the checkout is plainly busy.
          inFlight: onBase ? null : receipt && receipt.spec ? String(receipt.spec) : null,
          receipt: receipt || null,
          // Absent stays absent: null (cannot tell) and none changed add no key.
          ...(migrationsChanged && migrationsChanged.length ? { migrationsSinceTake: migrationsChanged } : {}),
          // Absent stays absent: a project that never snapshots sees no key.
          ...(pendingRestore ? { pendingRestore } : {}),
        },
        null,
        2,
      ) + '\n',
    )
    return
  }

  process.stdout.write(
    'spec-env live:\n' +
      `  primary:   ${branch || '(detached)'}  (${state})\n` +
      `  in-flight: ${inFlight}\n` +
      `  receipt:   ${summarizeReceipt(receipt)}\n` +
      (migrationsChanged && migrationsChanged.length
        ? `  ! migrations changed since take: ${migrationsChanged.join(', ')} — they are live on the shared database\n`
        : '') +
      (restoreWarning ? `  ! ${restoreWarning}\n` : ''),
  )
}

/**
 * The `ctx` `liveStateFor` wants, probed from this repo.
 *
 * ONE BUILDER, so every caller passes the same shaped answer — the review
 * render and `live status --json` both come through here, which is what makes
 * "the page and the command agree" a property of the code rather than a habit.
 *
 * `onBase`/`primaryBranch` are the caller's, because it has usually already
 * asked `assertPrimaryOnMain` and asking twice can straddle a branch switch.
 *
 * An unreadable receipt is caught and dropped: it costs the holder's NAME and
 * never the state, which the branch answers (`liveStateFor`).
 */
function liveContext(dir, config, spec, { onBase, primaryBranch }) {
  let receipt = null
  try {
    receipt = readReceipt(dir, config)
  } catch {
    receipt = null
  }
  const front = (config.dev || []).map((d) => d.frontPort).filter((p) => typeof p === 'number')[0]
  // Only for the spec the receipt names, on the branch it names: another
  // spec's edits are not this one's migrations, and the git call is skipped
  // for every render of a spec that is not live.
  const migrations =
    receipt && spec && receipt.spec === spec.folder && onBase === false && primaryBranch === receipt.branch
      ? liveMigrationsChanged(dir, config, receipt)
      : null
  return {
    isolated: true,
    onBase,
    primaryBranch,
    receipt,
    migrations,
    worktreeExists: Boolean(spec && spec.worktreePath && fs.existsSync(spec.worktreePath)),
    // Null where the project configured no canonical port — there is no URL to
    // name, and inventing one would send the reader to a closed port.
    url: front ? `http://${(config.live && config.live.host) || 'localhost'}:${front}` : null,
  }
}

async function specEnv(rest) {
  const [sub, ...args] = rest
  let dir = process.cwd()
  const positional = []
  const flags = {
    force: false,
    also: [],
    branch: false,
    out: null,
    review: null,
    runReviewers: false,
    reviewers: false,
    notes: null,
    resolve: null,
    outcome: null,
    claim: null,
    offered: false,
    heartbeat: null,
    reshowEvery: null,
    drop: null,
    buttons: null,
    json: false,
  }
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dir') dir = path.resolve(args[++i])
    // Accepted and ignored: they steered the Docker volumes that per-spec
    // stacks no longer create, and a script still passing one should not have
    // it read as a spec name (feat-drop-docker-stacks).
    else if (args[i] === '--keep-volumes') continue
    else if (args[i] === '--older-than') i++
    else if (args[i] === '--force') flags.force = true
    else if (args[i] === '--also') flags.also.push(args[++i])
    else if (args[i] === '--branch') flags.branch = true
    else if (args[i] === '--stop') flags.stop = true
    else if (args[i] === '--rotate-token') flags.rotateToken = true
    else if (args[i] === '--off') flags.off = true
    else if (args[i] === '--status') flags.status = true
    else if (args[i] === '--port') flags.port = args[++i]
    else if (args[i] === '--host') flags.host = args[++i]
    else if (args[i] === '--buttons') flags.buttons = args[++i]
    else if (args[i] === '--out') flags.out = args[++i]
    else if (args[i] === '--review') flags.review = args[++i]
    else if (args[i] === '--run-reviewers') flags.runReviewers = true
    else if (args[i] === '--reviewers') flags.reviewers = true
    else if (args[i] === '--notes') flags.notes = args[++i]
    else if (args[i] === '--verdict') flags.verdict = args[++i]
    // `--set` keeps an EMPTY STRING rather than coercing it away: empty means
    // toggle. `??` so a missing value
    // at the end of argv is still the empty form rather than `undefined`, which
    // would read as the flag never having been passed.
    else if (args[i] === '--set') flags.set = args[++i] ?? ''
    else if (args[i] === '--resolve') flags.resolve = args[++i]
    else if (args[i] === '--outcome') flags.outcome = args[++i]
    else if (args[i] === '--claim') flags.claim = args[++i]
    else if (args[i] === '--claim-since') flags.claimSince = args[++i]
    else if (args[i] === '--file') flags.file = args[++i] ?? ''
    else if (args[i] === '--option') flags.option = args[++i] ?? ''
    else if (args[i] === '--all') flags.allAnswers = true
    else if (args[i] === '--text') flags.text = args[++i] ?? ''
    else if (args[i] === '--reply') flags.reply = args[++i] ?? ''
    else if (args[i] === '--changed') flags.changed = true
    else if (args[i] === '--heartbeat') flags.heartbeat = args[++i]
    else if (args[i] === '--reshow-every') flags.reshowEvery = args[++i]
    else if (args[i] === '--since') flags.since = args[++i]
    else if (args[i] === '--timeout') flags.timeout = args[++i]
    else if (args[i] === '--judge') flags.judge = args[++i]
    else if (args[i] === '--why') flags.why = args[++i]
    else if (args[i] === '--drop') flags.drop = args[++i]
    else if (args[i] === '--json') flags.json = true
    else if (args[i] === '--check') flags.check = true
    else if (args[i] === '--for-command') flags.forCommand = args[++i]
    else if (args[i] === '--offered') flags.offered = true
    else if (args[i] === '--allow-migrations') flags.allowMigrations = true
    else if (args[i] === '--phase') flags.phase = args[++i]
    else if (args[i] === '--script') flags.script = args[++i]
    else if (args[i] === '--lint') flags.lint = true
    else if (args[i] === '--steps-open') flags.stepsOpen = true
    else if (args[i] === '--claude') flags.claude = args[++i]
    else if (args[i] === '--host-state') flags.hostState = args[++i]
    else if (args[i] === '--rerun') flags.rerun = true
    else if (args[i] === '--results') flags.results = args[++i] ?? ''
    else if (args[i] === '--apply') flags.applySteps = true
    else if (args[i] === '--on') flags.on = args[++i] ?? ''
    else if (args[i] === '--in') flags.in = args[++i] ?? ''
    else if (args[i] === '--record-primary') flags.recordPrimary = true
    else if (args[i] === '--docs') flags.docs = true
    else if (args[i] === '--plan') flags.plan = true
    else if (args[i] === '--push') flags.push = true
    else if (args[i] === '--draft') flags.draft = true
    else if (args[i] === '--strategy') flags.strategy = args[++i]
    else if (args[i] === '--from') flags.from = args[++i]
    else if (args[i] === '--product') flags.product = args[++i]
    else if (args[i] === '--session') flags.session = args[++i]
    else if (args[i] === '--current') flags.current = args[++i]
    else if (args[i] === '--prompt') flags.prompt = args[++i]
    else if (args[i] === '--cleared') flags.cleared = true
    else if (args[i] === '--state-dir') flags.stateDir = args[++i]
    else if (args[i] === '--tab') flags.tab = args[++i] ?? ''
    else if (args[i] === '--path') flags.path = args[++i]
    else if (args[i] === '--cwd') flags.cwd = args[++i]
    else if (args[i] === '--command') flags.command = args[++i] ?? ''
    else if (args[i] === '--assert-primary-clean') flags.assertPrimaryClean = true
    else if (args[i] === '--use-fallback') flags.useFallback = true
    else if (args[i] === '--unpin') flags.unpin = true
    else if (args[i] === '--reopen') flags.reopen = true
    else if (args[i] === '--auto') flags.auto = true
    else if (args[i] === '--supervised') flags.supervised = true
    else if (args[i] === '--always') flags.always = true
    else if (args[i] === '--via') flags.via = args[++i]
    else if (args[i] === '--then') flags.then = args[++i] ?? ''
    else if (args[i] === '--commit') flags.commit = args[++i]
    else if (args[i] === '--snapshot') flags.snapshot = true
    else if (args[i] === '--final') flags.final = true
    else if (args[i] === '--reason') flags.reason = args[++i]
    else if (args[i] === '--kind') flags.kind = args[++i]
    else if (args[i] === '--rounds') flags.rounds = args[++i]
    else if (args[i] === '--report') flags.report = args[++i]
    else if (args[i] === '--with') flags.with = args[++i] ?? ''
    else if (args[i] === '--unset') flags.unset = true
    else positional.push(args[i])
  }
  dir = path.resolve(dir)
  // Where the caller actually is, kept before the re-anchor below. `stage` and
  // `review --docs` want it: every other subcommand asks about the repo, while
  // those two ask about the tree in front of you, and the two differ inside a
  // worktree.
  const invokedFrom = dir
  // Anchor on the project folder in the primary checkout so every subcommand
  // resolves {repo}, worktree paths, and the registry identically whether run
  // from main or a worktree — and from a project that sits in a subfolder of
  // its repo (env/project.js).
  const anchor = primaryAnchor(dir, gitReader(dir))
  dir = anchor.dir

  const { config, present, unknown, deprecated, badReviewers, local } = loadEnvConfig(dir)
  attachProject(config, anchor)
  // `title` is asked by a hook on every prompt, so "not configured" is an
  // answer in its own shape and never a paragraph of advice.
  if (sub === 'title' && flags.tab !== undefined) {
    sayTab(config, present, flags, dir, invokedFrom)
    return
  }
  if (!present && sub === 'title') {
    sayTitle(null, flags)
    return
  }
  if (!present) {
    process.stdout.write(
      'spec-env: isolation not enabled (no specs/.core/env.config.json).\n' +
        'Opt in by copying specs/.core/env.config.json.example → env.config.json.\n',
    )
    return
  }

  // A key the loader does not read is dropped — it always was, and still is.
  // What changed is that it is no longer dropped in SILENCE: a mis-typed
  // `review.required` leaves the gate on and a mis-typed
  // `teardown.deleteRemoteBranch` reverts to prompt, and the only signal either
  // gave was that nothing happened.
  //
  // Every spec-env subcommand passes through here, which is why it sits at this
  // one point rather than in a reporting verb someone might never run. It is
  // ADVISORY: it writes lines and changes no exit status, because a forward-compat
  // key and a typo are indistinguishable from here and only one of them is a
  // mistake (.claude/rules/negative-checks.md rule 4).
  //
  // STDERR, deliberately: `--json` subcommands write their payload to stdout, and
  // an advisory line on stdout would make it unparseable.
  for (const key of unknown || []) {
    const renamed = RENAMED_KEYS[key]
    process.stderr.write(
      `spec-env: ${ENV_CONFIG_LABEL} — unknown key "${key}" is ignored` +
        (renamed ? `; it was renamed "${renamed}".\n` : '.\n'),
    )
  }
  // A retired feature's key, which is tidying rather than a typo: said once,
  // on the same advisory terms as above.
  for (const d of deprecated || []) {
    process.stderr.write(`spec-env: ${ENV_CONFIG_LABEL} — "${d.key}": ${d.note}.\n`)
  }

  // The same advisory, for the one place the check above structurally cannot
  // reach: `review.reviewers` is an array, and `collectUnknownKeys` deliberately
  // does not walk into one. Dropping an entry silently is worse than dropping a
  // key silently — the page then shows no line for that reviewer at all, which
  // reads as "not configured" rather than "configured wrong".
  for (const bad of badReviewers || []) {
    process.stderr.write(
      `spec-env: ${ENV_CONFIG_LABEL} — review.reviewers[${bad.index}] ${bad.reason}; it is ignored.\n`,
    )
  }
  // The machine-local overlay's own advisories, naming its file so nobody
  // goes looking for the problem in the committed config.
  if (local) {
    for (const note of local.notes) process.stderr.write(`spec-env: .spec-env/env.config.local.json ${note}.\n`)
    for (const bad of local.bad) {
      process.stderr.write(`spec-env: .spec-env/env.config.local.json — review.reviewers[${bad.index}] ${bad.reason}; it is ignored.\n`)
    }
  }

  // A `use` NAMING AN ADAPTER THIS BUILD DOES NOT HAVE, said here rather than
  // waiting for the run to report it. The config module deliberately does not
  // know the registry — shape is its business and the adapter list is the
  // runner's — so the check lives at the one place that can see both.
  //
  // It is advisory like the two above: an older engine reading a config written
  // for a newer one is a forward-compat gap, not a mistake, and the run reports
  // it again as that reviewer's own outcome either way.
  for (const r of config.review.reviewers || []) {
    if (r.use && !Object.prototype.hasOwnProperty.call(BUNDLED_ADAPTERS, r.use)) {
      process.stderr.write(
        `spec-env: ${ENV_CONFIG_LABEL} — review.reviewers "${r.use}" is not a bundled adapter ` +
          `(have: ${Object.keys(BUNDLED_ADAPTERS).join(', ') || 'none'}); it will not run.\n`,
      )
    }
  }

  // A gap pin a match has retired is deleted here, the one point every
  // subcommand passes, so it cannot outlive the gap even when nobody runs
  // `spec-env base`. Only asked when a pin exists, so the common path pays
  // nothing. The resolver already ignores it; this just tidies the file.
  if (config.gapPin && describeBaseBranch(config, gitReader(dir)).stalePin) {
    clearBasePin(dir, config)
    flags.pinRetired = true
  }

  try {
    await specEnvDispatch(sub, dir, config, positional, flags, present, invokedFrom)
  } catch (error) {
    if (!(error instanceof BaseUnresolvedError)) throw error
    baseRefusal(sub, error, flags)
  }
}

// A base that will not resolve, said with the way out where the engine has one
// (`.claude/rules/offered-unblocks.md`): the refusal first, then the offer.
// stdout and exit 1, so a skill reads it whether or not it asked for --json.
function baseRefusal(sub, error, flags) {
  process.exitCode = 1
  if (flags.json) {
    const out = { blocked: true, reason: error.refused }
    if (error.offer) out.offer = error.offer
    process.stdout.write(JSON.stringify(out, null, 2) + '\n')
    return
  }
  const lines = [`spec-env ${sub}: ${error.refused}`]
  if (error.offer) lines.push(`  offer: ${error.offer.label} — ${error.offer.command}`)
  process.stdout.write(lines.join('\n') + '\n')
}

async function specEnvDispatch(sub, dir, config, positional, flags, present, invokedFrom) {
  switch (sub) {
    case 'up':
      specEnvUp(dir, config, positional[0], flags)
      break
    case 'bootstrap':
      specEnvBootstrap(dir, config, positional[0], flags)
      break
    case 'nospec':
      specEnvNospec(dir, config, positional[0], flags)
      break
    case 'main':
      specEnvMain(dir, config, positional, flags, present, invokedFrom)
      break
    case 'project':
      specEnvProject(dir, config, positional, flags)
      break
    case 'down':
      specEnvDown(dir, config, positional[0], flags)
      break
    case 'prune':
      specEnvPrune(dir, config)
      break
    case 'dev':
      await specEnvDev(dir, config, positional, flags)
      break
    case 'connect':
      specEnvConnect(positional[0])
      break
    case 'integrate':
      specEnvIntegrate(dir, config, positional[0], flags)
      break
    case 'disposition':
      await specEnvDisposition(dir, config, positional[0], flags)
      break
    case 'handoff':
      specEnvHandoff(dir, config, positional[0], flags)
      break
    case 'hotfix':
      specEnvHotfix(dir, config, positional, flags)
      break
    case 'status':
      specEnvStatus(dir, config)
      break
    case 'resolve':
      specEnvResolve(dir, config, positional[0], flags)
      break
    case 'title':
      specEnvTitle(dir, config, flags, invokedFrom)
      break
    case 'resume':
      specEnvResume(dir, config, positional[0], flags)
      break
    case 'wait':
      specEnvWait(dir, config, positional, flags)
      break
    case 'run':
      specEnvRun(dir, config, positional, flags)
      break
    case 'base':
      specEnvBase(dir, config, flags)
      break
    case 'stage':
      specEnvStage(dir, config, positional[0], flags, invokedFrom)
      break
    case 'checks':
      specEnvChecks(dir, config, positional[0], flags)
      break
    case 'sandbox': {
      // A host of its own for live drills (feat-run-self-checks): started
      // from the code running this command, never the operator's host.
      const sandbox = require('./env/sandbox.js')
      const root = repoRootOf(dir, config)
      process.exitCode = await sandbox.sandboxCommand(positional[0], {
        spec: positional[1],
        stateRoot: path.join(root, stateDirLabel(config)),
        project: root,
        target: positional[2] || null,
        verb: positional[3] || null,
        claude: typeof flags.claude === 'string' ? flags.claude : null,
        json: Boolean(flags.json),
        io: sandbox.realIo({ project: root, engine: process.argv[1], config }),
      })
      break
    }
    case 'selfcheck':
      specEnvSelfcheck(dir, config, positional[0], flags)
      break
    case 'manual':
      specEnvManual(dir, config, positional[0], flags)
      break
    case 'steps':
      await specEnvSteps(dir, config, positional, flags)
      break
    case 'ask':
      await specEnvAsk(dir, config, positional, flags)
      break
    case 'needs':
      specEnvNeeds(dir, config, positional[0], flags)
      break
    case 'turn':
      await specEnvTurn(dir, config, positional, flags)
      break
    case 'review':
      // `serve` is the one review sub-action rather than a verb of its own: it
      // answers the same question ("show me this diff") from the same engine,
      // and a sibling verb would have to re-derive every bit of that.
      if (positional[0] === 'serve') {
        await specEnvReviewServe(dir, config, flags)
        break
      }
      // The gate verbs sit here for the same reason `serve` does: they answer
      // about the page this command renders, keyed to the same path, and a
      // sibling verb would have to re-derive every bit of that.
      if (positional[0] === 'arm') {
        specEnvReviewArm(dir, config, positional[1], flags)
        break
      }
      if (positional[0] === 'waiting') {
        specEnvReviewWaiting(dir, config, flags)
        break
      }
      if (positional[0] === 'wait') {
        await specEnvReviewWait(dir, config, positional[1], flags)
        break
      }
      if (positional[0] === 'gate') {
        specEnvReviewGate(dir, config, positional[1], flags, invokedFrom)
        break
      }
      if (positional[0] === 'allow') {
        specEnvReviewAllow(dir, config, positional[1], positional[2], flags)
        break
      }
      if (positional[0] === 'skip') {
        // `skip [<spec>] "<why>"`. The spec is usually resolvable from where you
        // are standing, which is why it stays optional — but not always, and
        // `splitSkipArgs` carries why that mattered enough to change.
        specEnvReviewSkip(dir, config, positional.slice(1), flags)
        break
      }
      await specEnvReview(dir, config, positional[0], flags, invokedFrom)
      break
    case 'live':
      await specEnvLive(dir, config, positional, flags)
      break
    case 'ide':
      await specEnvIde(dir, config, positional[0], flags)
      break
    case 'code':
      specEnvCode(dir, config, positional[0], flags, invokedFrom)
      break
    default:
      // AN UNKNOWN VERB IS A FAILURE, said on stderr with a non-zero exit. It
      // used to print this usage and exit 0, so a mistyped verb in a script
      // or a self-check (`Expect: exit 0`) read as a pass. Bare `spec-env`
      // and `spec-env help` asked for the usage, and still exit 0.
      if (sub && sub !== 'help' && !sub.startsWith('-')) {
        process.stderr.write(`spec-env: unknown verb "${sub}"\n`)
        process.exitCode = 1
      }
      process.stdout.write(
        `Usage: skitterspec spec-env <${SPEC_ENV_VERBS.join('|')}> [spec] [--force] [--also <tag>] [--branch] [--out <file>] [--review <json>] [--report <json>] [--run-reviewers] [--notes <json>] [--verdict <word>] [--resolve <json>] [--outcome <text>] [--claim <code>] [--drop <code>] [--buttons <set>] [--json] [--record-primary] [--assert-primary-clean]\n` +
        '  review serve [--port <n>] [--host <addr>] [--stop] [--status]  serve every diff locally\n' +
        '  review serve --rotate-token    mint a new URL token; every handed-out link dies\n' +
        '  review allow network [--off]  permit the network and tailnet tiers\n' +
        '                                   (network: env.config.json; remote: this spec only)\n' +
          '  review arm [spec] [--phase <n>]        a phase ended — its diff now owes a verdict\n' +
          '  review gate [spec] [--check] [--json]  is one owed? --check exits non-zero if so\n' +
          '       [--for-command <cmdline>]         ...but only when that command is a git commit\n' +
          '  review skip [spec] "<reason>"          move on without one, on the record\n' +
          '  review gate [spec] --offered           record that the bypass was offered (spends it)\n' +
          '  review wait [spec] --heartbeat <secs>  proof-of-life cadence on stderr; 0 disables\n' +
          '  review wait [spec] --reshow-every <n>  print the stack again every nth re-arm (5); 0 disables\n' +
          '  review wait [spec] --since <iso>       block until a verdict arrives ([--timeout <s>])\n' +
          '  review waiting [--json]                every pass waiting, across every spec\n' +
          '  review [spec] --claim-since <iso>      claim the one pass that arrived since <iso>\n' +
          '  review [spec] --verdict <word>         send just a verdict, with nothing marked\n' +
          '  review [spec] --buttons midrun         the page offers Continue, not a commit\n' +
          '  [spec] is optional everywhere: omit it and the worktree you are standing\n' +
          '  in is used, else the sole provisioned spec (several -> it lists them).\n' +
          '  A bare `live` takes that spec when the workbench is free, and prints the\n' +
          '  status report when it cannot tell. `live status` still reports on the\n' +
          '  whole repo. `live off` (or your base branch) hands the instance back.\n',
      )
  }
}

async function run(argv) {
  if (argv.includes('--help') || argv.includes('-h') || argv.length === 0) {
    process.stdout.write(HELP)
    return
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    process.stdout.write(`${versionLine(pkg.version, readBuildStamp())}\n`)
    return
  }

  const [cmd, ...rest] = argv

  // Remember this project for the hub (feat-hub-followups phase 4), so a
  // project Claude Code never ran in still shows. Silent, and never fatal.
  if (cmd === 'init' || cmd === 'update' || cmd === 'spec-env' || cmd === 'host') {
    try {
      require('./projects.js').record(primaryAnchor(process.cwd(), gitReader(process.cwd())).dir)
    } catch {
      // a project the registry cannot record is still a project
    }
  }

  if (cmd === 'gating') {
    const [sub, ...gArgs] = rest
    const gDir = process.cwd()
    if (sub === 'check') gatingCheck(gDir, gArgs)
    else process.stdout.write('Usage: skitterspec gating check [spec] [--all] [--json]\n')
    return
  }

  if (cmd === 'spec-env') {
    await specEnv(rest)
    return
  }

  if (cmd === 'status') {
    await inFlightStatus(rest)
    return
  }

  if (cmd === 'project') {
    projectCommand(rest)
    return
  }

  if (cmd === 'tada') {
    await tadaCommand(rest)
    return
  }

  if (cmd === 'todo') {
    await todoCommand(rest)
    return
  }

  if (cmd === 'hub') {
    // The hub belongs to the machine, not to a project, so nothing here reads
    // the checkout: only the addresses the review server already ranks.
    process.exitCode = await require('./hub/command.js').hubCommand(rest, {
      addresses: offerableLanAddresses(),
      isTailnet: isTailnetAddress,
      resolveNames: () => require('./hub/names.js').machineNames({ addresses: offerableLanAddresses(), isTailnet: isTailnetAddress }),
      resolveServe: (settings) => require('./hub/tailnet.js').serveStatus(settings.tailnetPort),
    })
    return
  }

  // THE RELAY ON THIS MACHINE (feat-one-command-up): its secret, stored once
  // by a person (set and clear are person-only; the secret guard refuses them
  // to Claude), and in phase 4 a local relay.
  if (cmd === 'relay') {
    if (rest[0] === 'secret') {
      const { readRelayConfig } = require('./hub/relay-config.js')
      const read = readRelayConfig(require('./hub/server.js').hubStateDir())
      process.exitCode = await require('./relay-secret.js').relaySecretCommand(rest[1] || null, { secretEnv: (read.config && read.config.secretEnv) || 'SKITTERSPEC_RELAY_SECRET' })
      return
    }
    if (rest[0] === 'up' || rest[0] === 'down') {
      const stateDir = require('./hub/server.js').hubStateDir()
      const { readRelayConfig, writeRelayKey } = require('./hub/relay-config.js')
      const read = readRelayConfig(stateDir)
      const secretEnv = (read.config && read.config.secretEnv) || 'SKITTERSPEC_RELAY_SECRET'
      const say = (s) => process.stdout.write(s)
      const writeKey = (k, v) => writeRelayKey(stateDir, k, v)
      const tailscale = require('./hub/tailnet.js').findCli()
      const rc = require('./relaycmd.js')
      if (rest[0] === 'up' && !rest.includes('--local')) {
        process.stdout.write('skitterspec relay up: only --local is supported: it runs a relay on this machine. For one hosted elsewhere, set relay.url with /spec-settings.\n')
        process.exitCode = 1
        return
      }
      process.exitCode =
        rest[0] === 'up'
          ? await rc.relayUpLocal({ say, stateDir, tailscale, writeKey, resolveSecret: () => require('./relay-secret.js').resolveSecret(secretEnv) })
          : await rc.relayDown({ say, tailscale, writeKey })
      return
    }
    process.stdout.write('Usage: skitterspec relay <secret <set|clear|status> | up --local | down>\n')
    process.exitCode = rest[0] ? 1 : 0
    return
  }

  // ONE COMMAND (feat-one-command-up): the hub, review servers and relay,
  // up or restarted together, every address printed. Claude may run these.
  if (cmd === 'up' || cmd === 'down' || cmd === 'restart') {
    const { parseUpArgs, runUp, formatUp } = require('./up.js')
    const parsed = parseUpArgs(rest)
    if (parsed.error) {
      process.stderr.write(`skitterspec ${cmd}: ${parsed.error}\nUsage: skitterspec <up|down|restart> [--all] [--hub] [--json] [--no-qr]\n`)
      process.exitCode = 1
      return
    }
    const { code, result } = await runUp(cmd, parsed.flags, upDeps())
    if (parsed.flags.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    else {
      const qrOf = parsed.flags.qr ? (link) => { const { encode, toTerminal } = require('./hub/qr.js'); return toTerminal(encode(link)) } : null
      process.stdout.write(formatUp(result, { qr: qrOf }))
    }
    process.exitCode = code
    return
  }

  if (cmd === 'host') {
    // Hosted sessions for THIS project (feat-hub-hosted-agents): the person's
    // own claude CLI, one session per spec, driven by a per-project daemon.
    const hostDir = primaryAnchor(process.cwd(), gitReader(process.cwd())).dir
    const { config } = loadEnvConfig(hostDir)
    process.exitCode = await require('./host/command.js').hostCommand(rest, { project: hostDir, config, addresses: offerableLanAddresses(), isTailnet: isTailnetAddress })
    return
  }

  if (cmd === 'canary') {
    // A real end-to-end run in a scratch project (feat-run-canary). The
    // engine installed there is this one, by its resolved entry.
    let engine = process.argv[1]
    try {
      engine = fs.realpathSync(engine)
    } catch {}
    const { hubStateDir } = require('./hub/server.js')
    process.exitCode = await require('./canary.js').canaryCommand(rest, { engine, hubDir: hubStateDir(), version: pkg.version })
    return
  }

  if (cmd === 'idea') {
    process.exitCode = await require('./ideacmd.js').ideaCommand(rest)
    return
  }

  if (cmd === 'agent') {
    // A session naming the spec it works (feat-agent-liveness). The project is
    // the primary checkout, so a worktree and its checkout bind as one.
    const project = primaryAnchor(process.cwd(), gitReader(process.cwd())).dir
    const { hubStateDir } = require('./hub/server.js')
    // The name a session goes by (feat-agent-names-at-start): handed out by
    // the same rule the title hook uses, only where agent mode is on.
    // `--dir` is the session's own folder, as `spec-env title --dir` takes:
    // agent mode is read from that tree's config, which in a spec's worktree
    // is the worktree's, not the primary checkout's.
    const nameFor = (session, dir = null) => {
      const at = dir ? path.resolve(dir) : project
      const { config } = loadEnvConfig(at)
      return config && config.session && config.session.title === 'agent' ? agentForTitle(at, config, { session }) : null
    }
    // The spec of the worktree this was run from, for a wait no binding names
    // (bug-agent-wait-docs-page). Read only when asked, and a cannot-tell is
    // no spec, never a guess.
    const hereSpec = () => {
      try {
        const { config } = loadEnvConfig(project)
        const r = provisionedSpecChoice(project, config, process.cwd(), { lastLive: false })
        return r && r.via === 'here' ? r.folder : null
      } catch {
        return null
      }
    }
    process.exitCode = await require('./agentcmd.js').agentCommand(rest, { project, stateDir: hubStateDir(), nameFor, hereSpec })
    return
  }

  if (cmd === 'report-issue') {
    process.exitCode = await require('./report-issue.js').reportIssueCommand(rest)
    return
  }

  if (cmd === 'spec') {
    const [sub, ...sArgs] = rest
    if (sub === 'move') process.exitCode = require('./specmove.js').specMoveCommand(sArgs)
    else process.stdout.write('Usage: skitterspec spec move <name> --product <key> [--json] [--dir <path>]\n')
    return
  }

  if (cmd === 'commands') {
    process.exitCode = require('./commandsref.js').commandsCommand(rest)
    return
  }

  if (cmd === 'settings') {
    process.exitCode = require('./settings/command.js').settingsCommand(rest)
    return
  }

  if (cmd === 'products') {
    const { opts: pOpts } = parse(rest)
    process.exitCode = require('./products.js').productsCommand(path.resolve(pOpts.dir || process.cwd()), { json: Boolean(pOpts.json) })
    return
  }

  // HOW MUCH THE WORKFLOW STILL NEEDS A PERSON (feat-run-evals): scored from
  // this project's own session transcripts. Read-only.
  if (cmd === 'eval') {
    process.exitCode = await require('./eval/command.js').evalCommand(rest)
    return
  }

  if (cmd === 'epic') {
    const [sub, ...eArgs] = rest
    if (sub === 'status') await epicStatusCommand(eArgs)
    else if (sub === 'check') epicCheckCommand(eArgs)
    else if (sub === 'bypass') epicBypassCommand(eArgs)
    else process.stdout.write('Usage: skitterspec epic <status <epic> | check <spec> | bypass <spec>> [--phase N] [--json] [--dir <path>]\n')
    return
  }

  const { opts, positional } = parse(rest)
  const dir = path.resolve(opts.dir || positional[0] || process.cwd())

  switch (cmd) {
    case 'init': {
      const interactive = Boolean(process.stdin.isTTY) && !opts.yes

      // Already set up? Route to resync / reset / leave instead of a silent
      // create-missing (safer-init). A fresh repo falls straight through.
      if (isExistingSetup(dir)) {
        let action
        if (opts.reset) {
          if (!opts.yes) {
            process.stdout.write('init: --reset overwrites managed files — re-run with --yes. Left unchanged.\n')
            break
          }
          action = 'reset'
        } else if (opts.resync) action = 'resync'
        else if (opts.force) action = 'resync' // --force resyncs, clobbering customized
        else if (interactive) {
          const { promptExistingSetup } = require('./prompts.js')
          action = await promptExistingSetup()
        } else action = 'create-missing' // non-interactive default: add missing, never clobber

        if (action === 'leave') {
          process.stdout.write('init: existing setup left unchanged.\n')
          break
        }
        if (action === 'reset') {
          reset(dir, { claudeMd: opts.claudeMd })
          break
        }
        if (action === 'resync') {
          resync(dir, { claudeMd: opts.claudeMd, force: opts.force, diff: opts.diff, local: opts.local })
          break
        }
        // action === 'create-missing' → fall through to a normal (skip-existing) init.
      }

      // Fresh repo (or create-missing): isolation defaults OFF; a flag or an
      // interactive "yes" opts in. Only prompt for isolation on a fresh repo.
      let isolation = opts.isolation === true
      let workspaceMode = 'worktree'
      let gating = opts.gating === true
      if (interactive && !isExistingSetup(dir)) {
        const { promptSetup } = require('./prompts.js')
        const answers = await promptSetup({ isolationSeed: isolation, gatingSeed: gating })
        isolation = answers.isolation
        workspaceMode = answers.mode
        gating = answers.gating
      }
      await init({
        dir,
        force: opts.force,
        claudeMd: opts.claudeMd,
        mode: 'init',
        isolation,
        workspaceMode,
        gating,
        project: opts.project,
        local: opts.local,
      })
      break
    }
    case 'update':
      // `update` is a resync — refresh managed files, keep customized ones
      // (--force to overwrite). Leaves specs/ and live .core config alone.
      // `--check` reports what it WOULD change and writes nothing.
      if (opts.all) {
        process.exitCode = updateAll()
        break
      }
      if (opts.check) {
        checkSync(dir, { claudeMd: opts.claudeMd })
        break
      }
      resync(dir, { claudeMd: opts.claudeMd, force: opts.force, diff: opts.diff, local: opts.local })
      await cleanupReleaseTooling(dir, opts)
      break
    case 'uninstall': {
      // What is in flight is read here, where the spec machinery lives, and
      // handed to the engine: every provisioned worktree (specless ones too)
      // and a live overlay holding the primary checkout. A read that throws is
      // cannot-tell, and the engine refuses on it rather than deleting.
      const inFlight = []
      let cannotTell = null
      try {
        // Anchored as spec-env anchors, so a project in a subfolder of its
        // repo, or a run from inside a worktree, reads the same registry.
        const anchor = primaryAnchor(dir, gitReader(dir))
        const { config } = loadEnvConfig(anchor.dir)
        attachProject(config, anchor)
        for (const w of provisionedSpecChoice(anchor.dir, config, anchor.dir, { lastLive: false }).worktrees) {
          inFlight.push({ spec: w.spec, where: `(worktree ${w.worktree})` })
        }
        const receipt = readReceipt(anchor.dir, config)
        if (receipt && receipt.spec) inFlight.push({ spec: String(receipt.spec), where: '(live in the primary checkout)' })
      } catch (error) {
        cannotTell = error.message
      }
      process.exitCode = uninstall(dir, { yes: opts.yes, inFlight, cannotTell })
      break
    }
    case 'disable':
      process.exitCode = disable(dir)
      break
    case 'enable':
      process.exitCode = await enable(dir)
      break
    default:
      throw new Error(unknownCommand(cmd))
  }
}

module.exports = {
  hubStackFor,
  hubTiersIfRunning,
  hubMemberLink,
  epicPageTiers,
  reshowStack,
  readBuildStamp,
  versionLine,
  SPEC_ENV_VERBS,
  run,
  parse,
  HELP,
  PROVIDER_COMMANDS,
  unknownCommand,
  rankLanAddresses,
  offerableLanAddresses,
  tailnetLabel,
  reviewTierStack,
  serveProcFor,
  serverScriptOk,
  daemonScript,
  ensureReviewServer,
  reviewServedUrls,
  memberPageLink,
  restartHost,
}
