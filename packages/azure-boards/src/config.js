'use strict'

/**
 * `specs/.core/azure-boards.config.json` — the committed, shareable half of
 * this provider's setup. It holds ids, names and env-var NAMES; never a
 * credential (those live in the user-level store — `credentials.js`).
 *
 * The merge/validation machinery is the kit's (`provider-kit/src/config.js`);
 * this module owns what is Azure's: the defaults, the file name, and the
 * vocabularies. Work item types and states are PROCESS-DEFINED (Basic:
 * Issue/Task; Agile: User Story/Task; custom anything), which is why both are
 * config rather than constants — the adapter validates the names against the
 * project's own process at run time.
 */

const { readFileSync } = require('node:fs')
const { join, basename } = require('node:path')

const kitConfig = require('@skitterbyte/skitterspec-provider-kit/src/config.js')
const { effectiveStates, specHeaders } = require('@skitterbyte/skitterspec-sync-core')
const { folderProduct } = require('@skitterbyte/skitterspec-common/src/products.js')
const { dialect, htmlToText, looksLikeHtml } = require('./dialect.js')

const CONFIG_FILE = 'specs/.core/azure-boards.config.json'

const OWNERSHIP = Object.freeze(['both', 'pull', 'push', 'none'])
const TASK_MAPPINGS = Object.freeze(['checklist', 'none'])
const PHASE_MAPPINGS = Object.freeze(['subissue', 'deferred', 'inline', 'none'])
const TRANSPORTS = Object.freeze(['api', 'mcp'])
const DEFAULT_TOKEN_ENV = 'AZURE_DEVOPS_EXT_PAT'
const DEFAULT_PHASE_MODE = 'subissue'

const DEFAULT_CONFIG = Object.freeze({
  // `orgUrl` is the organization (https://dev.azure.com/<org>); it also keys
  // the credentials-store entry, so one store serves every checkout.
  // `project` is where spec work items land. `workItemType`/`childType` name
  // the types this project's process uses for a spec and its phases; the
  // defaults are the Basic template's, and any process overrides them here.
  // `areaPath` is optional — empty means the project default. `products` maps
  // a spec's `> **Product:**` key to the area path its items are filed in
  // (`{ "tendering": { "areaPath": "LSC\\Tendering" } }`); with any product
  // set, `areaPath` is where a spec without the header goes.
  azure: Object.freeze({
    orgUrl: '',
    project: '',
    workItemType: 'Issue',
    childType: 'Task',
    areaPath: '',
    // The field `list --next` orders the backlog by. StackRank is the rank
    // the Basic, Agile and CMMI backlogs drag-order; a Scrum process ranks by
    // `Microsoft.VSTS.Common.BacklogPriority` instead.
    backlogOrderField: 'Microsoft.VSTS.Common.StackRank',
    // The mint type per SPEC KIND (`feature`/`bug`/`hotfix`/`chore`, from the
    // spec folder's prefix), falling back to `workItemType`. In Agile, Scrum
    // and CMMI a bug is a work item TYPE, so `/spec-bug` minting a User Story
    // files it in the wrong backlog; `{ "bug": "Bug", "hotfix": "Bug" }` is
    // the usual shape there. `chore` wants a custom inherited type (create
    // `Chore` and its states in the process first); unmapped it falls back to
    // `workItemType`. Empty means one type for everything, as before.
    workItemTypeByKind: Object.freeze({}),
    // The field a TYPE's body is written to and read from, keyed by work item
    // type name — `{ "Bug": "Microsoft.VSTS.TCM.ReproSteps" }` is the shape
    // Agile/Scrum/CMMI want, because their Bug form does not show
    // System.Description at all. Unmapped types keep System.Description. The
    // mapping is symmetric (create, update, read-back, edited-hash compare):
    // a write-only mapping would make `/spec-status` report every Bug as
    // edited. Empty means System.Description everywhere, as before.
    bodyFieldByType: Object.freeze({}),
    products: Object.freeze({}),
  }),
  // A spec is a WORK ITEM; each phase a CHILD work item under a hierarchy
  // link. `tasks` selects how the phase's checkboxes reach that child's
  // description (markdown checkboxes render natively — still a read-only
  // mirror).
  // `description`: what the ticket body carries — `spec` (the whole overview)
  // or `summary` (a delimited block beside the team's own text). `spec` is the
  // default so a config written before the key pushes what it always pushed.
  mapping: Object.freeze({ specFolder: 'issue', phases: DEFAULT_PHASE_MODE, tasks: 'checklist', description: 'spec' }),
  // The summary block's delimiters (provisional until chore-delimiter-spike-providers measures this tracker).
  summary: Object.freeze({ delimiter: 'heading' }),
  // Boards STATE names — the spec item's state (from the folder bucket) and
  // each child's state (from the phase emoji) both map through this table.
  // They must match the process's states exactly; the adapter validates at
  // push/status time and an unknown name is a named refusal listing what the
  // type actually has. `cancelled` defaults to Done because the Basic process
  // carries no Cancelled state — a process that has one overrides this.
  states: Object.freeze({
    backlog: 'To Do',
    'in-progress': 'Doing',
    complete: 'Done',
    cancelled: 'Done',
  }),
  // Intake routes an adopted work item by its work item TYPE and its TAGS
  // (Boards has tags, not labels): `tag` is the inbox filter, the type and tag
  // lists route to /spec-bug and /spec-hotfix, and hotfix wins over bug.
  // `bugTypes` defaults to Agile/Scrum/CMMI's literal `Bug` type because there
  // a bug IS a type — an explicit empty list opts type routing out. Empty tag
  // lists route nothing, as before.
  intake: Object.freeze({
    tag: '',
    // The tag that marks a work item as an idea (`/spec-idea`).
    ideaTag: 'idea',
    bugTags: Object.freeze(['bug']),
    hotfixTags: Object.freeze([]),
    bugTypes: Object.freeze(['Bug']),
    hotfixTypes: Object.freeze([]),
  }),
  snapshot: Object.freeze({ overviewFile: '00-overview.md' }),
  // The frontmatter FIELD VOCABULARY this provider stamps into spec files
  // (sync-core `src/fields.js`). No legacy keys: this provider has no pre-9.0
  // era, so legacy-mirror detection reports nothing by construction.
  fields: Object.freeze({
    identifier: 'azure_identifier',
    url: 'azure_url',
    issueId: 'azure_item_id',
    assigneeId: 'azure_assignee_id',
    assigneeName: 'azure_assignee_name',
  }),
  // `refs.foreignPatterns` names ref shapes that are KNOWN HISTORY rather than
  // unreferenced commits — an ereqs repo migrating off Linear lists its old
  // team key here (e.g. "ERQ-\\d+") so `released` classifies rather than
  // accuses.
  refs: Object.freeze({ foreignPatterns: Object.freeze([]) }),
  release: Object.freeze({
    ignorePaths: Object.freeze(['specs/', 'CHANGELOG.md', 'RELEASES.md']),
  }),
  branch: Object.freeze({ pattern: '{type}/{slug}' }),
  // An env-var NAME, not a value — the official CLI's, so a machine already
  // set up for `az boards` needs nothing new.
  auth: Object.freeze({ tokenEnv: DEFAULT_TOKEN_ENV }),
  apply: Object.freeze({ transport: '' }),
  sync: Object.freeze({
    baseDir: 'specs/.core/azure-base',
    backupDir: 'specs/.core/azure-backups',
    // The repo owns the spec's CONTENT (`push`); the tracker owns its STATUS and
    // ASSIGNEE (`pull`) — the board is where a team assigns and moves work, so a
    // repo copy is one somebody has to keep in step by hand. Under `pull` the
    // state is sent only as a transition the repo made (a bucket move), and the
    // assignee not at all. Set either back to `"push"` for the repo-owned behaviour.
    fieldOwnership: Object.freeze({
      description: 'push',
      subIssues: 'push',
      workflowState: 'pull',
      assignee: 'pull',
    }),
    localOnlySections: Object.freeze(['State log', 'Changelog', 'Open questions']),
    keyedFields: Object.freeze({}),
  }),
})

const IDENTIFIER_FIELD = DEFAULT_CONFIG.fields.identifier

// The per-spec-isolation keys THIS PROVIDER needs a project to declare, merged
// into env.config.json.example at dist-compose time (see build-dist.js).
const ENV_CONFIG_DEFAULTS = Object.freeze({
  branch: Object.freeze({ identifierField: IDENTIFIER_FIELD }),
  spec: Object.freeze({
    companionPaths: Object.freeze([`${DEFAULT_CONFIG.sync.baseDir}/{identifier}.base.json`]),
  }),
})

const LIFECYCLE_BUCKETS = Object.freeze(Object.keys(DEFAULT_CONFIG.states))

// A fresh, deeply-mutable copy of the defaults to merge onto.
function defaults() {
  return {
    azure: { ...DEFAULT_CONFIG.azure },
    mapping: { ...DEFAULT_CONFIG.mapping },
    summary: { ...DEFAULT_CONFIG.summary },
    states: { ...DEFAULT_CONFIG.states },
    statesByType: {},
    stateAliases: {},
    intake: {
      tag: DEFAULT_CONFIG.intake.tag,
      ideaTag: DEFAULT_CONFIG.intake.ideaTag,
      bugTags: [...DEFAULT_CONFIG.intake.bugTags],
      hotfixTags: [...DEFAULT_CONFIG.intake.hotfixTags],
      bugTypes: [...DEFAULT_CONFIG.intake.bugTypes],
      hotfixTypes: [...DEFAULT_CONFIG.intake.hotfixTypes],
    },
    snapshot: { ...DEFAULT_CONFIG.snapshot },
    fields: { ...DEFAULT_CONFIG.fields },
    refs: { foreignPatterns: [...DEFAULT_CONFIG.refs.foreignPatterns] },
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

  if (isObject(parsed.azure)) {
    assign(base.azure, parsed.azure, 'orgUrl', 'string?')
    assign(base.azure, parsed.azure, 'project', 'string?')
    assign(base.azure, parsed.azure, 'workItemType', 'string')
    assign(base.azure, parsed.azure, 'childType', 'string')
    assign(base.azure, parsed.azure, 'areaPath', 'string?')
    assign(base.azure, parsed.azure, 'backlogOrderField', 'string')
    if (isObject(parsed.azure.workItemTypeByKind)) {
      // Only the kinds a spec folder can actually be — an unknown key is
      // dropped rather than carried into `states` validation it can never pass.
      const byKind = {}
      for (const kind of ['feature', 'bug', 'hotfix', 'chore', 'issue', 'incident', 'epic']) {
        const value = parsed.azure.workItemTypeByKind[kind]
        if (typeof value === 'string' && value.trim()) byKind[kind] = value.trim()
      }
      base.azure.workItemTypeByKind = byKind
    }
    if (isObject(parsed.azure.bodyFieldByType)) {
      // Keyed by TYPE name (open — any type a project invents), value a field
      // reference name. Blank values are dropped rather than written as an
      // empty field path.
      const byType = {}
      for (const [type, field] of Object.entries(parsed.azure.bodyFieldByType)) {
        if (typeof field === 'string' && field.trim() && String(type).trim()) byType[String(type).trim()] = field.trim()
      }
      base.azure.bodyFieldByType = byType
    }
    if (isObject(parsed.azure.products)) {
      // A product with no usable area path is dropped, never filed at the
      // project root: a spec naming it is then refused as unknown, which says
      // what is wrong where a silent root filing would not.
      const products = {}
      for (const [key, value] of Object.entries(parsed.azure.products)) {
        const area = isObject(value) && typeof value.areaPath === 'string' ? value.areaPath.trim() : ''
        if (String(key).trim() && area) products[String(key).trim()] = { areaPath: area }
      }
      base.azure.products = products
    }
    // A trailing slash on the org would double up in every composed URL.
    if (base.azure.orgUrl) base.azure.orgUrl = base.azure.orgUrl.replace(/\/+$/, '')
  }

  if (isObject(parsed.mapping)) {
    assign(base.mapping, parsed.mapping, 'specFolder', 'string')
    assign(base.mapping, parsed.mapping, 'tasks', 'string')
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
  mergeStateOverrides(base, parsed, 'statesByType')

  if (isObject(parsed.intake)) {
    assign(base.intake, parsed.intake, 'tag', 'string?')
    assign(base.intake, parsed.intake, 'ideaTag', 'string?')
    if (Array.isArray(parsed.intake.bugTags)) base.intake.bugTags = stringList(parsed.intake.bugTags)
    if (Array.isArray(parsed.intake.hotfixTags)) base.intake.hotfixTags = stringList(parsed.intake.hotfixTags)
    if (Array.isArray(parsed.intake.bugTypes)) base.intake.bugTypes = stringList(parsed.intake.bugTypes)
    if (Array.isArray(parsed.intake.hotfixTypes)) base.intake.hotfixTypes = stringList(parsed.intake.hotfixTypes)
  }

  if (isObject(parsed.snapshot)) {
    assign(base.snapshot, parsed.snapshot, 'overviewFile', 'string')
  }

  if (isObject(parsed.refs)) {
    if (Array.isArray(parsed.refs.foreignPatterns)) {
      base.refs.foreignPatterns = stringList(parsed.refs.foreignPatterns)
    }
  }

  if (isObject(parsed.release)) {
    mergeReleaseIgnorePaths(base.release, parsed.release)
  }


  if (isObject(parsed.branch)) {
    assign(base.branch, parsed.branch, 'pattern', 'string')
  }

  if (isObject(parsed.auth)) {
    assign(base.auth, parsed.auth, 'tokenEnv', 'string')
  }

  if (isObject(parsed.apply)) {
    assign(base.apply, parsed.apply, 'transport', 'string?')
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
    if (Array.isArray(parsed.sync.localOnlySections)) {
      base.sync.localOnlySections = stringList(parsed.sync.localOnlySections)
    }
    mergeKeyedFields(base.sync.keyedFields, parsed.sync.keyedFields)
  }

  return base
}

// A spec's KIND, read off its folder prefix — the same convention the
// lifecycle skills stamp into `> **Type:**`, but greppable with no file read.
function specKindOf(snapshotDir) {
  const name = basename(String(snapshotDir || ''))
  if (name.startsWith('bug-')) return 'bug'
  if (name.startsWith('hotfix-')) return 'hotfix'
  if (name.startsWith('chore-')) return 'chore'
  if (name.startsWith('issue-')) return 'issue'
  if (name.startsWith('incident-')) return 'incident'
  if (name.startsWith('epic-')) return 'epic'
  return 'feature'
}

// The work item type a spec of this kind mints, falling back to the one
// configured type.
function mintTypeFor(config, kind) {
  // An epic mints as the process's own Epic type unless the project maps it
  // elsewhere — every Azure process ships one, and it is what makes the epic
  // its members' parent in the backlog hierarchy (spec feat-epics).
  return (
    (config.azure.workItemTypeByKind && config.azure.workItemTypeByKind[kind]) ||
    (kind === 'epic' ? 'Epic' : config.azure.workItemType)
  )
}

// The state a bucket writes for one work item type: statesByType[type] over
// states. `null` is a deliberate "send no state"; `undefined` is no mapping.
function stateNameFor(config, bucket, type) {
  return effectiveStates(config, config.statesByType, type)[bucket]
}

/**
 * The area path a spec's items are filed in, from its `> **Product:**` key.
 * `undefined` when the project places nothing — no `azure.products` and no
 * header — which leaves every push exactly as it was before products existed.
 *
 * Throws (refusing the push) for a key `azure.products` does not have, or a
 * header in a project with no products: filing it in the default area instead
 * would mix one product's work into another's, the thing this exists to stop.
 */
function productArea(config, product) {
  const products = (config.azure && config.azure.products) || {}
  const keys = Object.keys(products)
  if (product) {
    if (!keys.length) {
      throw new Error(`Product: ${product} — but ${CONFIG_FILE} sets no azure.products, so there is nowhere to file it`)
    }
    const key = keys.find((k) => k.toLowerCase() === String(product).toLowerCase())
    if (!key) throw new Error(`unknown product "${product}" — ${CONFIG_FILE} azure.products has: ${keys.join(', ')}`)
    return products[key].areaPath
  }
  if (!keys.length) return undefined
  return config.azure.areaPath || undefined
}

// Attach the parts of the provider contract that are code, not JSON: the
// markdown dialect, and the `provider` block. Azure identifiers all share the
// constant `AB` prefix (`AB#123`), so unlike Jira's project key there is
// nothing configurable to read it from — retarget is deferred for this
// provider, and the prefix is stated rather than looked up. Runs on BOTH
// loader paths so an absent config still carries them.
function withRuntime(config) {
  config.dialect = dialect
  config.provider = {
    teamKey: 'AB',
    configFile: CONFIG_FILE,
    teamKeyJsonField: '',
  }
  // How sync-core reads a REMOTE work item this provider hands it. `--remote`
  // fetches the raw REST shape — everything under `fields`, the description
  // as markdown or HTML depending on the item's era. Each hook falls back to
  // the flat Linear-like shape, so a pre-reduced payload keeps working.
  config.remote = {
    // Where this spec's items are filed: its product's area path (sync-core
    // `placement`), so a header change plans a move like any other edit.
    //
    // The product is the FOLDER's (`products.js`) once both sides declare
    // products — base products.json and azure.products — and the header only
    // cross-checks it (a mismatch is a plan warning). Otherwise the header
    // decides exactly as before, so a project with azure.products and no
    // products.json files by its headers, unchanged.
    placement(snapshotDir) {
      const azureKeys = Object.keys((config.azure && config.azure.products) || {})
      let folder = null
      if (azureKeys.length) {
        try {
          folder = folderProduct(snapshotDir)
        } catch {
          folder = null
        }
      }
      if (folder) return productArea(config, folder.key)
      return productArea(config, specHeaders(snapshotDir, config).product)
    },
    // The state name a push writes for this bucket, recorded in the snapshot
    // so a state-map change is visible to `plan` (sync-core `stateNames`).
    // Resolved exactly as the apply resolves it: the spec item by its kind's
    // mint type, a phase by `childType`.
    writtenStateName(bucket, role, snapshotDir) {
      const type = role === 'subIssue' ? config.azure.childType : mintTypeFor(config, specKindOf(snapshotDir))
      return stateNameFor(config, bucket, type)
    },
    stateName(item) {
      const st = item && item.fields && item.fields['System.State']
      if (st != null) return typeof st === 'object' ? (st.name != null ? st.name : null) : st
      const flat = item && (item.state != null ? item.state : item.status)
      if (flat == null) return null
      if (typeof flat === 'object') return flat.name != null ? flat.name : flat.type != null ? flat.type : null
      return flat
    },
    description(item) {
      const fields = item && item.fields
      if (fields && typeof fields === 'object') {
        // The body field hangs off the item's TYPE (azure.bodyFieldByType),
        // same resolution as the adapter's writes — the hash compare must
        // read the field the push wrote or every mapped Bug reads as edited.
        const type = String(fields['System.WorkItemType'] || '').toLowerCase()
        const mapped = Object.entries(config.azure.bodyFieldByType || {}).find(
          ([t]) => t.toLowerCase() === type,
        )
        let field = mapped ? mapped[1] : 'System.Description'
        // An empty mapped field falls back to System.Description — an item
        // minted before the mapping holds its body there (same rule as the
        // adapter's read side).
        if (mapped && (fields[field] == null || fields[field] === '') && fields['System.Description'] != null) {
          field = 'System.Description'
        }
        if (field in fields) {
          // null IS an answer on this branch: the field was fetched and the
          // description is genuinely empty — clearing one is an edit, not a
          // cannot-tell.
          const d = fields[field]
          if (d == null) return ''
          const text = String(d)
          const fmt = item.multilineFieldsFormat && item.multilineFieldsFormat[field]
          if (fmt && String(fmt).toLowerCase() === 'markdown') return text
          return looksLikeHtml(text) ? htmlToText(text) : text
        }
      }
      return item && typeof item.description === 'string' ? item.description : undefined
    },
  }
  return config
}

function loadAzureConfig(dir = process.cwd()) {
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

// The bookkeeping path prefixes `released` ignores.
const releaseIgnorePaths = (config) => (config.release && config.release.ignorePaths) || []

module.exports = {
  specKindOf,
  mintTypeFor,
  stateNameFor,
  loadAzureConfig,
  mergeConfig,
  defaults,
  releaseIgnorePaths,
  DEFAULT_CONFIG,
  CONFIG_FILE,
  OWNERSHIP,
  TASK_MAPPINGS,
  PHASE_MAPPINGS,
  LIFECYCLE_BUCKETS,
  TRANSPORTS,
  DEFAULT_TOKEN_ENV,
  ENV_CONFIG_DEFAULTS,
  IDENTIFIER_FIELD,
  productArea,
}
