'use strict'

/**
 * Config loader for the one-way Linear sync feature (`/spec-status`, `/spec-push`
 * and the Linear-aware paths of `/spec` and `/spec-next`).
 *
 * Reads `specs/.core/linear.config.json` from the project root and normalises it
 * over frozen defaults. The feature is strictly opt-in: when the file is absent
 * the loader never throws — it returns the defaults with `present:false`, which
 * every caller treats as "Linear sync unused".
 *
 * Mirrors the shape/idiom of `src/env/config.js` (frozen defaults, merge known
 * keys only, forward-compatible on unknown keys). Zero-dependency. The one place
 * it is stricter: a `sync.fieldOwnership` value outside `both|pull|push|none` is
 * a hard error — the engine's whole safety model rests on those enums.
 *
 * Shape (see assets/core/linear.config.md for field docs):
 *   {
 *     linear:   { teamKey, teamId, projectId },
 *     intake:   { label, bugLabels, hotfixLabels, preserveOriginal },
 *     mapping:  { specFolder, phases, tasks },
 *     states:   { backlog, "in-progress", complete, cancelled },
 *     release:  { ignorePaths },
 *     snapshot: { overviewFile },
 *     branch:   { pattern },
 *     sync: {
 *       baseDir, backupDir,
 *       fieldOwnership: { <field>: "both" | "pull" | "push" | "none" },
 *       localOnlySections: string[]
 *     }
 *   }
 */

const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const { dialect } = require('./dialect.js')
const kitConfig = require('@skitterbyte/skitterspec-provider-kit/src/config.js')
const { parseProducts, productPlacement } = require('@skitterbyte/skitterspec-provider-kit/src/placement.js')

const CONFIG_FILE = join('specs', '.core', 'linear.config.json')

// `none` is how a repo DECLINES a field the defaults own. It has to be a
// value rather than an omitted key, because an omitted key cannot override a
// default that is present — and `mergeFieldOwnership` merges per key onto the
// defaults, so there is no way to subtract one. Every reader asks `ownsField`
// rather than testing for the key, which is what keeps the two indistinguishable
// downstream: a declined field and an unlisted one both leave the projection
// without that key at all.
const OWNERSHIP = Object.freeze(['both', 'pull', 'push', 'none'])

// How a phase's task list is projected into its sub-issue description.
//   checklist — mirror the tasks as a read-only markdown checklist (default)
//   none      — sub-issue description is the phase's `**Goal:**` line alone
// Tasks are never read back either way; the repo stays the source of truth and a
// box ticked in the tracker is overwritten by the next push.
const TASK_MAPPINGS = Object.freeze(['checklist', 'none'])

// When a phase becomes a sub-issue.
//   subissue — always, from the spec's first push (default)
//   deferred — only once the work starts: a spec sitting in `backlog` (or
//              `cancelled` without ever having started) projects the issue
//              alone, so adopting sync on a long backlog costs one call per
//              spec instead of one per spec PLUS one per phase. A phase that
//              already carries an id keeps projecting either way — one-way sync
//              has no delete, so withholding a LINKED sub-issue would freeze it
//              in the tracker rather than remove it.
//   inline   — never: each phase becomes a SECTION of the spec issue's own
//              description instead, and the `## Phases` index stays as its table
//              of contents. For work nobody will pick up phase by phase — 250
//              finished specs are 250 issues worth reading and 669 sub-issues
//              worth nobody's attention. Keeps an already-linked phase's
//              sub-issue for the same reason `deferred` does.
//
// `mapping.phases` takes one of these as a scalar (one mode for the whole repo)
// OR a map keyed by lifecycle bucket — `{ "backlog": "subissue", "complete":
// "deferred" }` — because a repo can want assignable sub-issues for work in
// flight and something else entirely for work that finished long ago. A bucket
// the map omits gets DEFAULT_PHASE_MODE, so a partial map adds an exception
// rather than silently suppressing phases everywhere it is silent.
const PHASE_MAPPINGS = Object.freeze(['subissue', 'deferred', 'inline', 'none'])
const DEFAULT_PHASE_MODE = 'subissue'

// How `spec-sync apply` reaches Linear. `api` talks to the GraphQL API directly;
// `mcp` prints the plan for the skill to apply over MCP, as it always has.
const TRANSPORTS = Object.freeze(['api', 'mcp'])

// The environment variable a Linear personal API key is read from, unless
// `auth.keyEnv` names another. The config names the VARIABLE, never the key —
// nothing secret is ever written to the repo.
const DEFAULT_KEY_ENV = 'LINEAR_API_KEY'

// Repo-relative path prefixes whose commits are BOOKKEEPING, not shipped work.
//
// A spec's `chore(spec): complete <name>` commit carries the same `Refs:`
// trailer as the code it describes, but lands AFTER the tag that shipped that
// code — so without this the ticket appears in two consecutive release ranges:
// once for its code, once for its paperwork. Measured on one consumer, 14 of the
// 22 ref-carrying commits in 300 were spec bookkeeping, so this is the dominant
// case rather than an edge one.
//
// PATHS, not commit subjects. `chore(spec):` is a convention a mislabelled
// commit escapes; what a commit changed is a fact. A commit touching an ignored
// path AND a source file still counts — it shipped code.
//
// An explicit `[]` is the opt-out, and a project that keeps its paperwork
// elsewhere names its own directories here.
const DEFAULT_RELEASE_IGNORE_PATHS = Object.freeze(['specs/'])

const DEFAULT_CONFIG = Object.freeze({
  // `projectId` is the project picker's DEFAULT, not a mandate: `/spec` and the
  // first `/spec-push` offer the team's projects and pre-select this one; empty
  // means "None (team only)" is pre-selected. It is passed on the issue-create
  // call only and never stored in the spec or the snapshot, so a PM re-homing the
  // issue in Linear is invisible to sync. (The old `initiativeId` grouped
  // Projects, which no longer exist.)
  linear: Object.freeze({
    teamKey: '',
    teamId: '',
    projectId: '',
    // One label per SPEC KIND (`feature`/`bug`/`hotfix`/`chore`, from the spec
    // folder's prefix), applied at mint when set — `{ "chore": "Chore" }`
    // keeps tooling work filterable out of release views. The label must
    // already exist on the team; a missing one is a one-line note, never a
    // failed push. Empty means no kind label, as before.
    labelsByKind: Object.freeze({}),
    severityLabels: Object.freeze({}),
  }),
  // Issue intake (`/spec <ISSUE-REF>`, `/spec --from-issue`). `label` is the
  // inbox filter — issues carrying it are what the web app files; `bugLabels`
  // route an issue to `/spec-bug` instead of `/spec`, and `hotfixLabels` route it
  // to `/spec-hotfix` — a bug that has to be patched on the released version, not
  // fixed on main. All empty = no inbox to browse (a bare issue ref still works)
  // and no routing. `hotfixLabels` wins over `bugLabels` on an issue carrying
  // both: production is the more specific destination, and the cost of getting it
  // wrong is asymmetric — a fix that lands only on main never reaches prod.
  // `preserveOriginal` is the other half of intake, and it is about what
  // adoption COSTS rather than where it routes. Adopting an existing issue
  // replaces the reporter's description with the generated spec, so
  // `spec-sync preserve` first posts that description as a comment — the one
  // surface on the issue that sync never touches.
  //
  // ON BY DEFAULT, and `false` is how a project declines. Opt-in was rejected
  // for the reason `sync.fieldOwnership.assignee` records below: a repo that
  // never added the line would look identical to one that did not want the
  // feature, and the only signal would be noticing a lost report weeks later.
  // Being wrong in this direction costs a comment nobody needed; the other
  // direction costs someone their words.
  intake: Object.freeze({ label: '', ideaLabel: 'idea', bugLabels: Object.freeze([]), hotfixLabels: Object.freeze([]), preserveOriginal: true }),
  // A spec is a Linear ISSUE; each phase is a SUB-ISSUE of it; tasks are not
  // synced (they live only in the repo phase files).
  // A spec is an ISSUE; each phase a SUB-ISSUE of it. `tasks` selects how the
  // phase's checkboxes reach that sub-issue's description — see TASK_MAPPINGS.
  // `description`: what the ticket body carries — `spec` (the whole overview)
  // or `summary` (a delimited block beside the team's own text). `spec` is the
  // default so a config written before the key pushes what it always pushed.
  mapping: Object.freeze({ specFolder: 'issue', phases: DEFAULT_PHASE_MODE, tasks: 'checklist', description: 'spec' }),
  // The summary block's delimiters (provisional until chore-delimiter-spike-providers measures this tracker).
  summary: Object.freeze({ delimiter: 'heading' }),
  // Linear ISSUE workflow-state names — the spec issue's state (from the folder
  // bucket) and each sub-issue's state (from the phase emoji) both map through
  // this one table. They must match the workspace's issue states exactly;
  // `validateStates` checks them at push/status time.
  states: Object.freeze({
    backlog: 'Backlog',
    'in-progress': 'In Progress',
    complete: 'Done',
    cancelled: 'Canceled',
  }),
  snapshot: Object.freeze({ overviewFile: '00-overview.md' }),
  // The frontmatter FIELD VOCABULARY this provider stamps into spec files. The
  // engine reads and writes stamps by these names and hardcodes none of them
  // (sync-core `src/fields.js`); the two `legacy*` keys are what the pre-9.0
  // model wrote, and exist so `detectLegacyMirror` can still recognise a
  // stranded mirror. Not user-configurable: the names are this provider's
  // contract with every spec it ever stamped.
  fields: Object.freeze({
    identifier: 'linear_identifier',
    url: 'linear_url',
    issueId: 'linear_issue_id',
    assigneeId: 'linear_assignee_id',
    assigneeName: 'linear_assignee_name',
    legacyIdentifier: 'linear_project_id',
    legacyIssueId: 'linear_milestone_id',
  }),
  // `ignorePaths` (see DEFAULT_RELEASE_IGNORE_PATHS) is what `released` treats
  // as bookkeeping rather than shipped work.
  release: Object.freeze({ ignorePaths: DEFAULT_RELEASE_IGNORE_PATHS }),
  branch: Object.freeze({ pattern: '{type}/{slug}' }),
  // `keyEnv` names the env var holding the personal API key. It is a NAME, not a
  // key: putting the secret itself here would commit it.
  auth: Object.freeze({ keyEnv: DEFAULT_KEY_ENV }),
  // `transport` is the default for `spec-sync apply --via`. Empty means "decide
  // at run time": use the API when a key is present, MCP when it isn't.
  apply: Object.freeze({ transport: '' }),
  sync: Object.freeze({
    baseDir: 'specs/.core/linear-base',
    backupDir: 'specs/.core/linear-backups',
    // The repo owns the spec's CONTENT and pushes it one way (repo → Linear) —
    // the issue `description` and its `subIssues` (one per phase, name + goal +
    // state). Priority, labels, cycles and comments are Linear-native triage —
    // deliberately NOT in the set, so the PM's triage is never touched.
    //
    // Linear owns the spec's STATUS and ASSIGNEE (`pull`). The board is where a
    // team assigns and moves work, so a repo copy is one somebody has to keep in
    // step by hand. Under `pull` the state is sent only as a transition the repo
    // made (a spec changing bucket — see `compare.js` `issueChanges`), the
    // assignee is never projected, and `spec-sync assign` writes Linear directly.
    // Set either back to `"push"` for the repo-owned behaviour, or `"none"` to
    // leave it alone entirely.
    //
    // WHAT MAKES `pull` SAFE ON UPGRADE: a pulled field asserts nothing, so the
    // flip can only make pushes send LESS. A state is never re-sent from an old
    // snapshot (cannot-tell routes to silence), and an assignee hash recorded
    // under `push` is never compared again — so nothing is cleared on the board.
    fieldOwnership: Object.freeze({
      description: 'push',
      subIssues: 'push',
      workflowState: 'pull',
      assignee: 'pull',
    }),
    localOnlySections: Object.freeze(['State log', 'Changelog', 'Open questions']),
    // Fields that are keyed collections (arrays of objects with a stable id),
    // compared/merged per item rather than as one opaque value. Map field name →
    // the item's id property. Empty by default — a workspace opts a field in
    // (e.g. { subIssues: "ref" }) once the body round-trip is wired.
    keyedFields: Object.freeze({}),
  }),
})

// The frontmatter field `spec-sync apply` stamps a spec's issue identifier into.
// Named once, because three things have to agree on it: the stamp itself, the
// snapshot filename derived from it, and the `branch.identifierField` below that
// tells the base engine where to read it back from.
const IDENTIFIER_FIELD = 'linear_identifier'

/**
 * The per-spec-isolation keys THIS PROVIDER needs a project to declare, merged
 * into the superset's shipped `env.config.json.example` by `build-dist`.
 *
 * WHY IT LIVES HERE. `env.config.json` belongs to the base engine, which is
 * tracker-free by design and must keep shipping these two empty — a base that
 * named Linear's snapshot would point every install at a directory nothing
 * writes. The superset is the component that WRITES that snapshot, and it is
 * therefore the only one that can declare it.
 *
 * WHAT GOES WRONG WITHOUT IT. `spec-env stage` splits a dirty tree by exact
 * membership, so an undeclared `linear-base/<ID>.base.json` is FOREIGN — to the
 * very `/spec-complete` skill that asserts it is declared and commits it by
 * name. The snapshot is then left uncommitted and `spec-env integrate` refuses
 * to land the branch over it, which is the failure that assertion exists to
 * prevent.
 *
 * BOTH KEYS OR NEITHER, and this is the half that hides. `expandCompanion`
 * (`common/src/env/classify.js`) expands `{identifier}` only when
 * `branch.identifierField` names a frontmatter field to read it from, so a
 * config carrying `companionPaths` alone expands to nothing, matches nothing,
 * and looks applied while changing no behaviour.
 *
 * SETTING `identifierField` DOES NOT CHANGE BRANCH NAMES. `branchFor`
 * (`common/src/env/resolve.js`) consults it only when `branch.pattern` contains
 * `{identifier}`, and the shipped pattern is `{type}/{slug}`.
 *
 * The pattern is DERIVED from `sync.baseDir` rather than typed out beside it: a
 * second copy of that path would stay valid while owning nothing the day the
 * snapshot directory moved.
 */
const ENV_CONFIG_DEFAULTS = Object.freeze({
  branch: Object.freeze({ identifierField: IDENTIFIER_FIELD }),
  spec: Object.freeze({
    companionPaths: Object.freeze([`${DEFAULT_CONFIG.sync.baseDir}/{identifier}.base.json`]),
  }),
})

// The lifecycle buckets a per-bucket `mapping.phases` map may key on. Derived
// from `states` rather than restated: both maps key on the spec's folder bucket,
// so they cannot drift apart.
const LIFECYCLE_BUCKETS = Object.freeze(Object.keys(DEFAULT_CONFIG.states))

// A fresh, deeply-mutable copy of the defaults to merge onto.
function defaults() {
  return {
    linear: { ...DEFAULT_CONFIG.linear, labelsByKind: { ...DEFAULT_CONFIG.linear.labelsByKind }, severityLabels: { ...DEFAULT_CONFIG.linear.severityLabels } },
    intake: {
      label: DEFAULT_CONFIG.intake.label,
      ideaLabel: DEFAULT_CONFIG.intake.ideaLabel,
      bugLabels: [...DEFAULT_CONFIG.intake.bugLabels],
      hotfixLabels: [...DEFAULT_CONFIG.intake.hotfixLabels],
      preserveOriginal: DEFAULT_CONFIG.intake.preserveOriginal,
    },
    mapping: { ...DEFAULT_CONFIG.mapping },
    summary: { ...DEFAULT_CONFIG.summary },
    states: { ...DEFAULT_CONFIG.states },
    statesByKind: {},
    stateAliases: {},
    snapshot: { ...DEFAULT_CONFIG.snapshot },
    fields: { ...DEFAULT_CONFIG.fields },
    release: {
      ignorePaths: [...DEFAULT_CONFIG.release.ignorePaths],
    },
    branch: { ...DEFAULT_CONFIG.branch },
    auth: { ...DEFAULT_CONFIG.auth },
    apply: { ...DEFAULT_CONFIG.apply },
    sync: {
      baseDir: DEFAULT_CONFIG.sync.baseDir,
      backupDir: DEFAULT_CONFIG.sync.backupDir,
      fieldOwnership: { ...DEFAULT_CONFIG.sync.fieldOwnership },
      localOnlySections: [...DEFAULT_CONFIG.sync.localOnlySections],
      keyedFields: { ...DEFAULT_CONFIG.sync.keyedFields },
    },
  }
}

// The merge machinery is the kit's, bound to this provider's file name and
// vocabularies; `mergeConfig` below is the part that is Linear's — which keys
// exist and how they nest.
const { isObject, stringList, assign } = kitConfig
const { mergeStates, mergeStateOverrides, mergeFieldOwnership, mergePhaseMapping, mergeReleaseIgnorePaths, mergeKeyedFields, mergeDescription } =
  kitConfig.makeMergeHelpers({
    configFile: CONFIG_FILE,
    ownership: OWNERSHIP,
    lifecycleBuckets: LIFECYCLE_BUCKETS,
    phaseMappings: PHASE_MAPPINGS,
  })

/**
 * Merge a parsed config over the defaults. Only known keys are copied (unknown
 * keys ignored for forward-compat). Nested objects are merged field-by-field.
 */
function mergeConfig(base, parsed) {
  if (!isObject(parsed)) return base

  if (isObject(parsed.linear)) {
    assign(base.linear, parsed.linear, 'teamKey', 'string?')
    assign(base.linear, parsed.linear, 'teamId', 'string?')
    assign(base.linear, parsed.linear, 'projectId', 'string?')
    // Per-product placement (feat-product-specs-dirs): the Linear project a
    // product's issues are filed in. Read only when present.
    if (isObject(parsed.linear.products)) {
      base.linear.products = parseProducts(parsed.linear.products, { required: 'projectId' })
    }
    if (isObject(parsed.linear.labelsByKind)) {
      // Only the kinds a spec folder can actually be — an unknown key is
      // dropped, matching the other providers' by-kind validation.
      const byKind = {}
      for (const kind of ['feature', 'bug', 'hotfix', 'chore', 'issue', 'incident', 'epic']) {
        const value = parsed.linear.labelsByKind[kind]
        if (typeof value === 'string' && value.trim()) byKind[kind] = value.trim()
      }
      base.linear.labelsByKind = byKind
    }
    if (isObject(parsed.linear.severityLabels)) {
      // Keyed by the Severity header's leading digit ("2 - High" → "2").
      const bySeverity = {}
      for (const digit of ['1', '2', '3', '4']) {
        const value = parsed.linear.severityLabels[digit]
        if (typeof value === 'string' && value.trim()) bySeverity[digit] = value.trim()
      }
      base.linear.severityLabels = bySeverity
    }
  }

  if (isObject(parsed.intake)) {
    assign(base.intake, parsed.intake, 'label', 'string?')
    assign(base.intake, parsed.intake, 'ideaLabel', 'string?')
    if (Array.isArray(parsed.intake.bugLabels)) {
      base.intake.bugLabels = stringList(parsed.intake.bugLabels)
    }
    if (Array.isArray(parsed.intake.hotfixLabels)) {
      base.intake.hotfixLabels = stringList(parsed.intake.hotfixLabels)
    }
    // `'boolean'`, so only a real `false` turns this off. A string, a null or a
    // typo leaves the default standing rather than reading as a decline.
    assign(base.intake, parsed.intake, 'preserveOriginal', 'boolean')
  }

  if (isObject(parsed.mapping)) {
    assign(base.mapping, parsed.mapping, 'specFolder', 'string')
    assign(base.mapping, parsed.mapping, 'tasks', 'string')
    // Loud on a typo, like fieldOwnership above. Quietly falling back would make
    // a misspelt value look like a deliberate `none` — the same silent
    // degradation the phase-status lint exists to stamp out.
    if (!TASK_MAPPINGS.includes(base.mapping.tasks)) {
      throw new Error(
        `Invalid ${CONFIG_FILE}: mapping.tasks = ${JSON.stringify(base.mapping.tasks)} ` +
          `(expected one of ${TASK_MAPPINGS.join('|')})`,
      )
    }
    mergePhaseMapping(base.mapping, parsed.mapping)
  }
  mergeDescription(base, parsed)

  mergeStates(base, parsed)
  mergeStateOverrides(base, parsed, 'statesByKind')

  if (isObject(parsed.snapshot)) {
    assign(base.snapshot, parsed.snapshot, 'overviewFile', 'string')
  }

  if (isObject(parsed.release)) {
    mergeReleaseIgnorePaths(base.release, parsed.release)
  }

  if (isObject(parsed.branch)) {
    assign(base.branch, parsed.branch, 'pattern', 'string')
  }

  if (isObject(parsed.auth)) {
    assign(base.auth, parsed.auth, 'keyEnv', 'string')
  }

  if (isObject(parsed.apply)) {
    assign(base.apply, parsed.apply, 'transport', 'string?')
    // Loud on a typo, like the mapping enums: a misspelt transport must not
    // quietly fall back to MCP and look like a deliberate choice.
    if (base.apply.transport && !TRANSPORTS.includes(base.apply.transport)) {
      throw new Error(
        `Invalid ${CONFIG_FILE}: apply.transport = ${JSON.stringify(base.apply.transport)} ` +
          `(expected one of ${TRANSPORTS.join('|')})`,
      )
    }
  }

  if (isObject(parsed.sync)) {
    assign(base.sync, parsed.sync, 'baseDir', 'string')
    assign(base.sync, parsed.sync, 'backupDir', 'string')
    mergeFieldOwnership(base.sync.fieldOwnership, parsed.sync.fieldOwnership)
    mergeKeyedFields(base.sync.keyedFields, parsed.sync.keyedFields)
    if (Array.isArray(parsed.sync.localOnlySections)) {
      base.sync.localOnlySections = stringList(parsed.sync.localOnlySections)
    }
  }

  return base
}

/**
 * Load and normalise `specs/.core/linear.config.json` from `dir` (default cwd).
 * Returns `{ config, present }`:
 *   - missing file → `{ config: defaults, present: false }` (opt-out; never throws)
 *   - present      → `{ config: merged,   present: true }`
 * Malformed JSON or a bad `fieldOwnership` enum → throws a clear Error.
 */
// Attach the parts of the provider contract that are code, not JSON: the
// markdown dialect (sync-core calls its hooks wherever it used to hardcode
// Linear's quirks) and the `provider` block retarget reads (which config file
// records the team key, and under which JSON field). Runs on BOTH loader paths
// so an absent config still carries them.
function withRuntime(config) {
  config.dialect = dialect
  config.provider = {
    teamKey: (config.linear && config.linear.teamKey) || '',
    configFile: CONFIG_FILE,
    teamKeyJsonField: 'teamKey',
  }
  // Where a spec's issues are filed: its product's Linear project
  // (`linear.products.<key>.projectId`). undefined without linear.products.
  config.remote = {
    placement(snapshotDir) {
      return productPlacement({ products: config.linear && config.linear.products, field: 'projectId', snapshotDir, config, where: `${CONFIG_FILE} linear.products` })
    },
  }
  return config
}

function loadLinearConfig(dir = process.cwd()) {
  const base = defaults()
  const file = join(dir, CONFIG_FILE)

  let raw
  try {
    raw = readFileSync(file, 'utf-8')
  } catch (error) {
    if (error.code === 'ENOENT') return { config: withRuntime(base), present: false }
    throw error
  }

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`Invalid ${CONFIG_FILE}: ${error.message}`)
  }

  return { config: withRuntime(mergeConfig(base, parsed)), present: true }
}

/**
 * The path prefixes whose commits are bookkeeping, always an array.
 *
 * A config object that predates the field gets the DEFAULT — the list
 * `loadLinearConfig` would have produced — rather than an empty one, so an older
 * object cannot quietly turn the filter off. An explicit `[]` survives
 * `Array.isArray` and is honoured as the opt-out.
 */
function releaseIgnorePaths(config) {
  const paths = config && config.release && config.release.ignorePaths
  return Array.isArray(paths) ? paths : [...DEFAULT_RELEASE_IGNORE_PATHS]
}

module.exports = {
  loadLinearConfig,
  releaseIgnorePaths,
  mergeConfig,
  defaults,
  DEFAULT_CONFIG,
  CONFIG_FILE,
  OWNERSHIP,
  TASK_MAPPINGS,
  PHASE_MAPPINGS,
  LIFECYCLE_BUCKETS,
  TRANSPORTS,
  DEFAULT_KEY_ENV,
  DEFAULT_RELEASE_IGNORE_PATHS,
  ENV_CONFIG_DEFAULTS,
  IDENTIFIER_FIELD,
}
