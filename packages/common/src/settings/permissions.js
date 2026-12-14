'use strict'

/**
 * The routine commands a run needs, as a Claude Code permission list a person
 * installs once (feat-run-self-checks).
 *
 * A CLI tab asks before every Bash command that nothing allows, and a project
 * that allows nothing is asked for each engine call, each test run and each
 * commit. This lists those commands, shows which are already allowed, and,
 * for a person at a terminal, merges them into the project's own
 * `.claude/settings.local.json`, the same uncommitted file `spec-env up`
 * writes the worktree trust into.
 *
 * ONLY A PERSON INSTALLS IT. It widens what Claude may run without asking,
 * which makes it a guard aimed at Claude, so the install refuses inside a
 * Claude session and without a terminal, and the secret guard refuses the
 * command as well.
 *
 * THE LIST NAMES VERBS, NEVER A BARE BINARY. Claude Code matches a rule as a
 * prefix, so `Bash(skitterspec:*)` would also allow lifting a guard, changing
 * a setting and landing a branch. Every entry stops at a verb that is safe to
 * repeat. What stays out, each by name in the tests: any push, the guard
 * lifts (`spec-env main`, `spec-env project`), `settings`, `spec-sync
 * credentials`, and landing or teardown (`spec-env integrate`, `down`,
 * `prune`).
 *
 * WHAT WOULD FOOL THIS: a prefix rule sees the start of a command. A command
 * that begins with an allowed verb and chains something else after `&&` is
 * judged part by part by Claude Code, not by this list, and the project's
 * hooks still run on every call. This list is a convenience, never the guard.
 */

const fs = require('node:fs')
const path = require('node:path')

// `spec-env` verbs a run repeats, none of which lifts a guard, lands or tears down.
const SPEC_ENV = Object.freeze([
  'resolve', 'up', 'bootstrap', 'review', 'stage', 'checks', 'selfcheck', 'sandbox', 'manual', 'steps', 'ask', 'needs', 'turn',
  'status', 'resume', 'wait', 'run', 'base', 'title', 'live status',
])
const SPEC_SYNC = Object.freeze(['ref', 'ownership', 'states', 'plan', 'apply', 'linked', 'whoami', 'board', 'record', 'stamp', 'assign', 'preserve', 'intake', 'users'])
const OTHER = Object.freeze(['agent bind', 'agent wait', 'epic status', 'epic check', 'status', 'idea list', 'host status', 'products'])
const GIT = Object.freeze(['git status', 'git log', 'git diff', 'git show', 'git rev-parse', 'git branch --show-current', 'git worktree list', 'git ls-files', 'git add', 'git commit', 'git mv'])
const PROVIDERS = Object.freeze(['github', 'linear', 'jira', 'azure-boards'])

const rule = (prefix) => `Bash(${prefix}:*)`

/** The backticked commands on a `**<label> command:**` line of project-conventions.md. */
function conventionCommands(text, label) {
  const line = String(text || '')
    .split('\n')
    .find((l) => new RegExp(`\\*\\*${label} command:\\*\\*`, 'i').test(l))
  if (!line) return []
  return [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter((c) => /^[A-Za-z][\w.-]*(\s|$)/.test(c) && !/[<>|;&$]/.test(c))
}

/**
 * The list for a project. Pure over what it is handed:
 * `conventions` is the text of `.claude/rules/project-conventions.md` (or
 * null), `providers` the ticketing providers configured.
 * @returns {Array<{ rule: string, why: string }>}
 */
function permissionList({ conventions = null, providers = [] } = {}) {
  const out = []
  const add = (prefix, why) => {
    const r = rule(prefix)
    if (!out.some((e) => e.rule === r)) out.push({ rule: r, why })
  }
  // Two spellings of each binary: on PATH, and through the package runner.
  for (const form of ['skitterspec', 'pnpm exec skitterspec']) {
    for (const v of SPEC_ENV) add(`${form} spec-env ${v}`, 'engine')
    for (const v of OTHER) add(`${form} ${v}`, 'engine')
  }
  // A provider's binary is listed for its tracker verbs alone.
  for (const p of providers.filter((x) => PROVIDERS.includes(x))) {
    for (const form of [`skitterspec-${p}`, `pnpm exec skitterspec-${p}`]) for (const v of SPEC_SYNC) add(`${form} spec-sync ${v}`, 'tracker mirror')
  }
  for (const c of conventionCommands(conventions, 'Typecheck')) add(c, 'the project\'s typecheck')
  for (const c of conventionCommands(conventions, 'Test')) add(c, 'the project\'s tests')
  for (const g of GIT) add(g, g === 'git add' || g === 'git commit' || g === 'git mv' ? 'commits, by pathspec' : 'read-only git')
  return out
}

const settingsFile = (project) => path.join(project, '.claude', 'settings.local.json')

/** `{ ok, settings }`; a file that is not JSON is `ok: false` and never written over. */
function readSettings(project) {
  let raw
  try {
    raw = fs.readFileSync(settingsFile(project), 'utf8')
  } catch (e) {
    return e.code === 'ENOENT' ? { ok: true, settings: {}, present: false } : { ok: false, settings: null, present: true }
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, settings: null, present: true }
    return { ok: true, settings: parsed, present: true }
  } catch {
    return { ok: false, settings: null, present: true }
  }
}

/** Merge the list into a settings object. Pure. Every existing entry is kept, in place. */
function merge(settings, list) {
  const permissions = settings.permissions && typeof settings.permissions === 'object' && !Array.isArray(settings.permissions) ? settings.permissions : {}
  const allow = Array.isArray(permissions.allow) ? permissions.allow : []
  const missing = list.map((e) => e.rule).filter((r) => !allow.includes(r))
  return { settings: { ...settings, permissions: { ...permissions, allow: [...allow, ...missing] } }, added: missing }
}

/** Is a person, not a session, at the terminal? Leans no: a wrong yes lifts a guard. */
function personAtTerminal({ env = process.env, stdin = process.stdin, stdout = process.stdout } = {}) {
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT || env.CLAUDE_CODE_SESSION_ID) return false
  return Boolean(stdin && stdin.isTTY && stdout && stdout.isTTY)
}

function readProject(project) {
  let conventions = null
  try {
    conventions = fs.readFileSync(path.join(project, '.claude', 'rules', 'project-conventions.md'), 'utf8')
  } catch {
    conventions = null
  }
  const providers = PROVIDERS.filter((p) => fs.existsSync(path.join(project, 'specs', '.core', `${p}.config.json`)))
  return { conventions, providers }
}

/** `skitterspec settings permissions [--install] [--json]`. Returns the exit code. */
function permissionsCommand(argv, { out = process.stdout, project, person = personAtTerminal } = {}) {
  const json = argv.includes('--json')
  const install = argv.includes('--install')
  const say = (obj, text) => out.write(json ? JSON.stringify(obj, null, 2) + '\n' : text + '\n')
  const list = permissionList(readProject(project))
  const read = readSettings(project)
  const file = settingsFile(project)
  if (!read.ok) {
    say({ ok: false, file, reason: 'not readable JSON' }, `settings permissions: ${file} is not readable JSON — fix or move it aside; nothing was changed`)
    return 1
  }
  const { settings, added } = merge(read.settings, list)

  if (!install) {
    const lines = [`settings permissions: ${list.length} routine commands, ${list.length - added.length} already allowed in ${file}`]
    for (const e of list) lines.push(`  ${added.includes(e.rule) ? '+' : '✓'} ${e.rule}`)
    lines.push('', added.length ? '  + would be added by --install, which only a person runs, in their own terminal' : '  nothing to install')
    lines.push('  never listed: any push, a guard lift, a settings change, credentials, landing or teardown')
    say({ ok: true, file, entries: list, missing: added, installed: list.length - added.length }, lines.join('\n'))
    return 0
  }

  if (!person()) {
    say({ ok: false, file, reason: 'only a person installs this' }, 'settings permissions: refused — this widens what Claude may run without asking, so only a person installs it, in their own terminal')
    return 1
  }
  if (!added.length) {
    say({ ok: true, file, installed: 0 }, `settings permissions: nothing to install — all ${list.length} are already allowed in ${file}`)
    return 0
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n')
  say({ ok: true, file, installed: added.length }, `settings permissions: installed ${added.length} entries in ${file}\n  every entry that was there is kept; restart Claude Code in this project to pick them up`)
  return 0
}

module.exports = { permissionList, conventionCommands, merge, readSettings, personAtTerminal, permissionsCommand, settingsFile, SPEC_ENV, SPEC_SYNC, OTHER, GIT }
