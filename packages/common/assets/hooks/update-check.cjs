#!/usr/bin/env node
'use strict'

/**
 * Update check — tells a running session that a newer skitterspec is
 * installed than the one that last set this project up (feat-update-detect).
 *
 * Installing a release changes nothing in a project until `skitterspec update`
 * runs there, so a project goes on running old skills against a new engine
 * with nothing to say so. This hook compares the version the project's
 * manifest records (`installedVersion`) with the version its commands would
 * run, and on a difference hands Claude a line of context saying what to do.
 *
 * ON SessionStart AND ON EVERY UserPromptSubmit: session start catches an
 * install made between sessions, a prompt catches `npm i -g` made mid-session.
 * ONCE PER VERSION PER SESSION, recorded under `.spec-env/`.
 *
 * NO SUBPROCESS, NO NETWORK — it runs on every prompt, so it reads a handful of
 * files and nothing else. That is also why the version logic lives HERE rather
 * than in the engine: the engine's `env/updatecheck.js` re-exports this file,
 * so there is one copy and the hook needs nothing it cannot reach.
 *
 * EVERY CANNOT-TELL SAYS NOTHING (.claude/rules/negative-checks.md rule 4): no
 * recorded version, no CLI found, an unreadable manifest or config, a disabled
 * install. Every path exits 0.
 */

const nodeFs = require('node:fs')
const path = require('node:path')

const MANIFEST = path.join('specs', '.core', '.skitterspec-manifest.json')
const CONFIG = path.join('specs', '.core', 'env.config.json')
const STATE = path.join('.spec-env', 'update-check.json')
// Sessions remembered. Old ones age out so the file stays a few hundred bytes.
const KEEP_SESSIONS = 50

function readJson(fs, file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

// --- the version the project would run -----------------------------------

function versionAt(fs, file, distribution) {
  const pkg = readJson(fs, file)
  return pkg && pkg.name === distribution && typeof pkg.version === 'string' ? pkg.version : null
}

// `@skitterbyte/skitterspec-github` → `skitterspec-github`: each distribution's
// bin carries its package's bare name (feat-global-install).
function binFor(distribution) {
  return distribution.split('/').pop()
}

/**
 * The installed version of `distribution`, as the project's commands would
 * reach it: a `node_modules` copy at or above `projectDir` first (a team's
 * committed dependency), else the FIRST bin on PATH — the one the shell runs.
 * Null when neither is found.
 *
 * WHAT WOULD FOOL THIS: a bin that is a wrapper script or a shell shim (pnpm,
 * Volta, a VM bridge) leaves no path from it to a package unless the package
 * sits beside it. That reads as null — cannot tell — and it does NOT go on
 * down PATH, because a later bin is not the one the shell runs. The cost is a
 * missed notice, never a wrong one.
 */
function installedVersion({ projectDir, distribution, env = process.env, platform = process.platform, fs = nodeFs }) {
  if (!distribution) return null

  for (let dir = path.resolve(projectDir); ; dir = path.dirname(dir)) {
    const v = versionAt(fs, path.join(dir, 'node_modules', distribution, 'package.json'), distribution)
    if (v) return v
    if (path.dirname(dir) === dir) break
  }

  const bin = binFor(distribution)
  // PATHEXT names extensions in upper case and npm writes `x.cmd`. Windows
  // matches the two whatever the case; a case-sensitive filesystem does not,
  // so each is tried as written and lower-cased (bug-updatecheck-cmd-case).
  const exts =
    platform === 'win32'
      ? [...new Set(String(env.PATHEXT || '.CMD;.EXE').split(';').flatMap((e) => [e, e.toLowerCase()]).concat(['']))]
      : ['']
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
  for (const binDir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(binDir, bin + ext)
      let real
      try {
        if (!fs.statSync(candidate).isFile()) continue
        real = fs.realpathSync(candidate)
      } catch {
        continue
      }
      // A symlinked bin (npm on macOS/Linux): walk up from its target.
      for (let dir = path.dirname(real); ; dir = path.dirname(dir)) {
        const v = versionAt(fs, path.join(dir, 'package.json'), distribution)
        if (v) return v
        if (path.dirname(dir) === dir) break
      }
      // A shim (npm on Windows writes `<prefix>/x.cmd` beside
      // `<prefix>/node_modules`; on Unix the prefix's `lib/node_modules`).
      for (const root of [path.join(binDir, 'node_modules'), path.join(binDir, '..', 'lib', 'node_modules')]) {
        const v = versionAt(fs, path.join(root, distribution, 'package.json'), distribution)
        if (v) return v
      }
      return null // found the bin the shell runs, could not reach its package
    }
  }
  return null
}

// --- comparing ------------------------------------------------------------

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

function parse(v) {
  const m = SEMVER.exec(String(v || '').trim())
  return m ? { core: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null
}

// Semver precedence: a release outranks its prereleases; prerelease
// identifiers compare numerically when both are numbers, else as strings.
function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x)
    const ny = /^\d+$/.test(y)
    if (nx && ny && +x !== +y) return +x < +y ? -1 : 1
    if (nx !== ny) return nx ? -1 : 1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** `newer` · `older` · `same` · `unknown` (every cannot-tell). Pure. */
function compareInstall({ recorded, installed }) {
  const a = parse(recorded)
  const b = parse(installed)
  if (!a || !b) return 'unknown'
  const c = cmp(b, a)
  return c > 0 ? 'newer' : c < 0 ? 'older' : 'same'
}

// --- what Claude is told ----------------------------------------------------

/** The context line for an outcome, or null for one that says nothing. Pure. */
function messageFor({ outcome, recorded, installed, scope, bin }) {
  const head = `skitterspec: ${installed} is installed; this project was last set up by ${recorded}.`
  if (outcome === 'newer' && scope === 'local') {
    return (
      `${head} This is a local install (nothing of it is committed), so run \`${bin} update\` now ` +
      'and tell the user in one line what it changed, including any suggestions it printed. ' +
      'Then carry on with their request.'
    )
  }
  if (outcome === 'newer') {
    return (
      `${head} This is a team install (its files are committed), so ask the user once whether to ` +
      `update it. On a yes, run \`${bin} update\` through /no-spec — its own branch and review ` +
      'page — never on the base branch. Do not hold up their request for it.'
    )
  }
  if (outcome === 'older') {
    return (
      `${head} The installed version is OLDER. Mention it to the user in one line, and do not run ` +
      'update: it would take the project back to older files.'
    )
  }
  return null
}

// --- once per version per session ------------------------------------------

function alreadyTold(fs, projectDir, session, installed) {
  const state = readJson(fs, path.join(projectDir, STATE))
  return Boolean(state && state.sessions && state.sessions[session] === installed)
}

function remember(fs, projectDir, session, installed) {
  const file = path.join(projectDir, STATE)
  const state = readJson(fs, file) || {}
  const sessions = state.sessions && typeof state.sessions === 'object' ? state.sessions : {}
  delete sessions[session]
  sessions[session] = installed
  const keys = Object.keys(sessions)
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_SESSIONS))) delete sessions[k]
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ sessions }, null, 2) + '\n')
  } catch {
    /* unrecordable: the worst case is being told again */
  }
}

/**
 * The hook's whole decision, with every lookup injected. Returns the hook
 * output object, or null to say nothing.
 */
function decide({ payload, projectDir, env = process.env, platform = process.platform, fs = nodeFs }) {
  const event = payload && payload.hook_event_name
  if (event !== 'SessionStart' && event !== 'UserPromptSubmit') return null
  const session = payload && typeof payload.session_id === 'string' ? payload.session_id : ''
  if (!session) return null

  const manifest = readJson(fs, path.join(projectDir, MANIFEST))
  if (!manifest || manifest.enabled === false) return null
  const recorded = typeof manifest.installedVersion === 'string' ? manifest.installedVersion : null
  const distribution = typeof manifest.distribution === 'string' ? manifest.distribution : null
  if (!recorded || !distribution) return null

  // Opted out, or a config that will not parse: either way, say nothing.
  let config = null
  try {
    config = JSON.parse(fs.readFileSync(path.join(projectDir, CONFIG), 'utf8'))
  } catch (e) {
    if (!(e && e.code === 'ENOENT')) return null
  }
  if (config && config.update && config.update.detect === false) return null

  const installed = installedVersion({ projectDir, distribution, env, platform, fs })
  const outcome = compareInstall({ recorded, installed })
  const text = messageFor({
    outcome,
    recorded,
    installed,
    scope: manifest.scope === 'local' ? 'local' : 'team',
    bin: binFor(distribution),
  })
  if (!text) return null
  if (alreadyTold(fs, projectDir, session, installed)) return null
  remember(fs, projectDir, session, installed)
  return { hookSpecificOutput: { hookEventName: event, additionalContext: text } }
}

function main() {
  let payload = null
  try {
    payload = JSON.parse(nodeFs.readFileSync(0, 'utf8'))
  } catch {
    return
  }
  const projectDir = process.env.CLAUDE_PROJECT_DIR || (payload && payload.cwd) || process.cwd()
  const out = decide({ payload, projectDir })
  if (out) process.stdout.write(JSON.stringify(out) + '\n')
}

if (require.main === module) {
  try {
    main()
  } catch {
    /* fail open, always */
  }
  process.exit(0)
}

module.exports = { installedVersion, compareInstall, binFor, messageFor, decide }
