'use strict'

/**
 * Every setting `/spec-settings` can show or change (feat-spec-settings
 * decision 1). A curated list, not a key/value store: each entry says where
 * it lives, who it belongs to, what it accepts and what it is for, so a typo
 * is refused rather than written, and the listing doubles as the help.
 *
 *   scope  `team` — committed (env.config.json in the tree you stand in)
 *          `you`  — this machine only (gitignored state)
 *   class  `plain`  — an ordinary setting
 *          `guard`  — lifts or lowers a guard aimed at Claude
 *          `secret` — never read or written here; listed only as set/not set
 *   store  `env`        — specs/.core/env.config.json at `path`
 *          `run-default` / `ide` — the per-machine files their own commands
 *          already write (`/spec-auto --always`, `/spec-ide --set`)
 */

const bool = (raw) => {
  const s = String(raw).trim().toLowerCase()
  if (['true', 'on', 'yes', '1'].includes(s)) return { ok: true, value: true }
  if (['false', 'off', 'no', '0'].includes(s)) return { ok: true, value: false }
  return { ok: false, reason: 'expects true or false' }
}

const oneOf = (values) => (raw) => {
  const s = String(raw).trim()
  return values.includes(s) ? { ok: true, value: s } : { ok: false, reason: `expects one of ${values.join(', ')}` }
}

// `session.title`: a boolean as before, or the mode by name.
const sessionTitle = (raw) => {
  const s = String(raw).trim().toLowerCase()
  if (s === 'spec' || s === 'agent') return { ok: true, value: s }
  const b = bool(s)
  return b.ok ? b : { ok: false, reason: 'expects spec, agent or false' }
}

const text = (raw) => {
  const s = String(raw).trim()
  return s ? { ok: true, value: s } : { ok: false, reason: 'expects a value — use --unset to clear it' }
}

const code = (raw) => {
  const s = String(raw).trim()
  if (/^(false|off)$/i.test(s)) return { ok: true, value: false }
  return /^[a-z]{3}$/i.test(s) ? { ok: true, value: s.toUpperCase() } : { ok: false, reason: 'expects three letters, or off' }
}

// `hub.usageWarnAt`: a whole percentage, 1 to 100.
const percent = (raw) => {
  const s = String(raw).trim().replace(/%$/, '')
  const n = Number(s)
  return /^\d+$/.test(s) && n >= 1 && n <= 100 ? { ok: true, value: n } : { ok: false, reason: 'expects a whole number from 1 to 100' }
}

const branchName = (raw) => {
  const s = String(raw).trim()
  return s && !/[\s~^:?*[\\]|\.\.|^-|\/$|\.lock$/.test(s)
    ? { ok: true, value: s }
    : { ok: false, reason: 'expects a git branch name — use --unset to auto-detect' }
}

const GROUPS = ['Project', 'You (this machine)', 'Run & landing', 'Guards', 'Products', 'Release gating']

const ENTRIES = [
  {
    name: 'project.name',
    group: 'Project',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['project', 'name'],
    parse: text,
    values: 'any text',
    help: 'The project name shown in reports and tada',
    detail: 'Defaults to the folder name. Shown by /spec-tada, /spec-todo and the run pages.',
  },
  {
    name: 'project.category',
    group: 'Project',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['project', 'category'],
    parse: text,
    values: 'any text',
    help: 'A group for this project in cross-project reports',
    detail: '`skitterspec project --categories` lists the categories other projects on this machine use.',
  },
  {
    name: 'update.detect',
    group: 'Project',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['update', 'detect'],
    parse: bool,
    values: 'true, false',
    help: 'Tell a session when a newer skitterspec is installed',
    detail:
      'The update-check hook compares the skitterspec installed with the one that last set this project up, ' +
      'and says once when it is newer. false stops it for everyone in the project (feat-settings-update-detect).',
  },
  {
    name: 'session.code',
    group: 'Project',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['session', 'code'],
    parse: code,
    values: 'three letters, or off',
    help: 'The three-letter code at the front of session titles',
    detail:
      'Unset, one is derived from the project name and kept on this machine. `off` ends titles with the project name instead. ' +
      'Products have their own codes (products.json).',
  },
  {
    name: 'session.title',
    group: 'Project',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['session', 'title'],
    parse: sessionTitle,
    values: 'spec, agent, false',
    help: 'Retitle Claude Code sessions with the spec, or a fixed number',
    detail:
      'spec (or true) names each session `SKS 🔄 1/4 <spec>`. agent names it `SKS 1` for its whole life, ' +
      'so /clear and a spec switch cannot leave it stale, and `skitterspec update` then registers the heartbeat the hub reads. ' +
      'false leaves titles alone.',
  },
  {
    name: 'hub.usageWarnAt',
    group: 'Project',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['hub', 'usageWarnAt'],
    parse: percent,
    values: '1 to 100 (default 80)',
    help: "When a spec page starts showing the plan's 5-hour or 7-day usage",
    detail:
      'The hub always shows both windows. A spec page shows one only once it reaches this %. ' +
      'Needs session.title agent, which registers the usage statusline.',
  },
  {
    name: 'hub.relay',
    group: 'Project',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['hub', 'relay'],
    parse: bool,
    values: 'true, false (default false)',
    help: "Send this project's hub rows to each teammate's self-hosted relay",
    detail:
      'Off, the project is absent from what a hub sends: not redacted, not counted. On, its spec names, sentences and questions ' +
      'leave the machine for the relay set in relay.url. Committed, so the team decides together.',
  },
  {
    name: 'relay.url',
    group: 'You (this machine)',
    scope: 'you',
    class: 'plain',
    store: 'relay',
    field: 'url',
    parse: (raw) => require('../hub/relay-config.js').checkUrl(raw),
    values: 'an https URL (http only to localhost)',
    help: 'The self-hosted relay this machine\'s hub pushes to',
    detail: 'Kept in ~/.skitterspec/hub/relay.json. The hub starts pushing on its next start, once the secret variable is set too.',
  },
  {
    name: 'relay.secretEnv',
    group: 'You (this machine)',
    scope: 'you',
    class: 'plain',
    store: 'relay',
    field: 'secretEnv',
    parse: (raw) => require('../hub/relay-config.js').checkEnvName(raw),
    values: 'an environment variable name (default SKITTERSPEC_RELAY_SECRET)',
    help: "The NAME of the variable holding the relay's hub secret",
    detail: 'Never the secret itself. Set its value in your own terminal, outside Claude, before `skitterspec hub start`.',
  },
  {
    name: 'my.run',
    group: 'You (this machine)',
    scope: 'you',
    class: 'guard',
    store: 'run-default',
    field: 'mode',
    parse: oneOf(['auto', 'supervised']),
    values: 'auto, supervised',
    help: 'Your own run mode for specs with no Run: header',
    detail: 'The same default `/spec-auto on|off --always` sets. It beats auto.default for you only, and nothing committed changes.',
  },
  {
    name: 'my.then',
    group: 'You (this machine)',
    scope: 'you',
    class: 'plain',
    store: 'run-default',
    field: 'then',
    parse: oneOf(['pause', 'push', 'pr']),
    values: 'pause, push, pr',
    help: 'How your autonomous runs end',
    detail: 'pause stops on the run page; push publishes the branch; pr opens a pull request.',
  },
  {
    name: 'my.ide',
    group: 'You (this machine)',
    scope: 'you',
    class: 'plain',
    store: 'ide',
    parse: text,
    values: 'an IDE command (code, cursor, idea, …)',
    help: 'The editor /spec-ide opens',
    detail: 'The same setting `/spec-ide --set` writes. Beats SKITTERSPEC_IDE and the ide key.',
  },
  {
    name: 'auto.default',
    group: 'Run & landing',
    scope: 'team',
    class: 'guard',
    store: 'env',
    path: ['auto', 'default'],
    parse: oneOf(['auto', 'supervised']),
    values: 'auto, supervised',
    help: "The project's run mode for specs with no Run: header",
    detail: 'auto builds every phase without stopping for a verdict. Each person may override it with my.run.',
  },
  {
    name: 'auto.then',
    group: 'Run & landing',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['auto', 'then'],
    parse: oneOf(['pause', 'push', 'pr']),
    values: 'pause, push, pr',
    help: 'How autonomous runs end',
    detail: 'pause stops on the run page; push publishes the branch; pr opens a pull request.',
  },
  {
    name: 'mode',
    group: 'Run & landing',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['mode'],
    parse: oneOf(['worktree', 'checkout']),
    values: 'worktree, checkout',
    help: 'Where a spec is built',
    detail: 'worktree gives each spec its own checkout so several run side by side; checkout builds one spec at a time in the primary checkout.',
  },
  {
    name: 'land.strategy',
    group: 'Run & landing',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['land', 'strategy'],
    parse: oneOf(['ff', 'pr']),
    values: 'ff, pr',
    help: 'How a finished spec lands',
    detail: 'ff fast-forwards the base branch; pr lands through a pull request merged on the host.',
  },
  {
    name: 'land.specDocs',
    group: 'Run & landing',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['land', 'specDocs'],
    parse: oneOf(['trunk', 'branch']),
    values: 'trunk, branch',
    help: 'Where a new spec document lands',
    detail: 'trunk lands it on the base branch at once; branch keeps it on its feature branch until the work lands. Defaults to branch with a tracker.',
  },
  {
    name: 'baseBranch',
    group: 'Run & landing',
    scope: 'team',
    class: 'plain',
    store: 'env',
    path: ['baseBranch'],
    parse: branchName,
    values: 'a branch name',
    help: 'The branch work lands on',
    detail: 'Unset, it is detected: origin/HEAD, then main, then master.',
  },
  {
    name: 'guards.baseIsLandingZone',
    group: 'Guards',
    scope: 'team',
    class: 'guard',
    store: 'env',
    path: ['guards', 'baseIsLandingZone'],
    parse: bool,
    values: 'true, false',
    help: 'Refuse edits in the primary checkout on the base branch',
    detail: 'The main guard. false lets Claude edit on the base branch; /allow-base lifts it for one session instead.',
  },
  {
    name: 'guards.projectBoundary',
    group: 'Guards',
    scope: 'team',
    class: 'guard',
    store: 'env',
    path: ['guards', 'projectBoundary'],
    parse: bool,
    values: 'true, false',
    help: 'Refuse changes aimed at another skitterspec project',
    detail: 'The project guard. false lets a session act on other projects; /allow-project lifts it for one project instead.',
  },
  {
    name: 'guards.refuseTeardownIfDirty',
    group: 'Guards',
    scope: 'team',
    class: 'guard',
    store: 'env',
    path: ['guards', 'refuseTeardownIfDirty'],
    parse: bool,
    values: 'true, false',
    help: 'Refuse to remove a worktree with uncommitted changes',
    detail: 'false lets teardown discard uncommitted work.',
  },
  {
    name: 'guards.refuseTeardownIfUnpushed',
    group: 'Guards',
    scope: 'team',
    class: 'guard',
    store: 'env',
    path: ['guards', 'refuseTeardownIfUnpushed'],
    parse: bool,
    values: 'true, false',
    help: 'Refuse to remove a worktree with unpushed, unlanded commits',
    detail: 'false lets teardown discard commits that exist nowhere else.',
  },
  {
    name: 'gating.guidance',
    group: 'Release gating',
    scope: 'team',
    class: 'plain',
    store: 'file',
    file: 'specs/.core/gating.config.json',
    path: ['guidance'],
    create: true,
    parse: text,
    values: 'a path or URL to how this project does feature flags',
    help: "Where the project's feature-flag guidance lives",
    detail: '/spec cites it when it asks whether a spec ships behind a flag. Setting any gating key turns gating on for the project.',
  },
  {
    name: 'gating.default',
    group: 'Release gating',
    scope: 'team',
    class: 'plain',
    store: 'file',
    file: 'specs/.core/gating.config.json',
    path: ['default'],
    create: true,
    parse: text,
    values: 'the Gating: answer offered by default, e.g. none: <reason>',
    help: 'The Gating: answer /spec offers first',
    detail: 'A spec still records its own answer. Setting any gating key turns gating on for the project.',
  },
]

/** Every entry's dotted env path that is vetted to hold no credential. */
function allowedPaths(entries = ENTRIES) {
  return entries.filter((e) => e.class !== 'secret' && e.path && e.store === 'env').map((e) => e.path.join('.'))
}

// Entries a ticketing provider registered at start-up (common
// src/provider.js hands this module to the provider's register.js). Kept
// apart from ENTRIES so the shipped list stays fixed and testable.
const PROVIDER_ENTRIES = []

function registerProviderEntries(list) {
  for (const e of list || []) {
    if (!e || !e.name || ENTRIES.some((x) => x.name === e.name) || PROVIDER_ENTRIES.some((x) => x.name === e.name)) continue
    PROVIDER_ENTRIES.push(e)
  }
}

function allEntries() {
  return ENTRIES.concat(PROVIDER_ENTRIES)
}

function findEntry(name, entries = ENTRIES) {
  return entries.find((e) => e.name === name) || null
}

module.exports = { ENTRIES, GROUPS, findEntry, allowedPaths, registerProviderEntries, allEntries, parsers: { bool, oneOf, text, code, branchName } }
