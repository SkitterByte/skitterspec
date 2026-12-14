#!/usr/bin/env node
'use strict'

/**
 * Secret guard (feat-spec-settings phase 2).
 *
 * Claude never reads, searches, edits or shells into a place a secret lives:
 * the skitterspec credentials store, any `.env` file, and every file the
 * project seeds into worktrees (`seedFiles.files`, `docker.envFile`). It also
 * refuses the commands that would carry a secret through the conversation —
 * the providers' `spec-sync credentials`, printing secret-named env vars —
 * and Claude's writes through `skitterspec settings`, which only a person
 * runs (`/spec-settings`).
 *
 * UNLIKE THE OTHER GUARDS, THIS ONE STANDS ALONE AND LEANS CLOSED. The others
 * ask the engine and fail open, because a wrong refusal there stops ordinary
 * work. Here the harmless branch is the refusal — not reading a file costs
 * nothing (.claude/rules/negative-checks.md rule 4) — and an engine that could
 * not be found must not be the way a credential reaches the chat. So the
 * whole decision is in this file, and the fixed defaults (the store, `.env*`)
 * hold even when the project's config cannot be read.
 *
 * NEVER LIFTED BY CLAUDE. There is no /allow command and no offer.
 * `guards.secretFiles: false` in env.config.json turns it off, and an
 * Edit/Write by Claude that touches that key is itself refused.
 *
 * WHAT WOULD FOOL THIS (written beside the check, as the rules ask): a script
 * that opens the file itself, a path built at run time (`cat $(echo .e)nv`),
 * a Grep over a folder that holds a `.env` nobody has gitignored, an env var
 * whose name carries no secret word. It stops accidents and casual reads, not
 * an adversary. A `!` command the person types is not a tool call and never
 * reaches a hook — which is why the person is warned, separately, not to use
 * one for a secret.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// ── what is protected ───────────────────────────────────────────────────────

/** The credentials store's folder: `$XDG_CONFIG_HOME/skitterspec`, else `~/.config/skitterspec`. */
function storeDir(env = process.env, home = os.homedir()) {
  const xdg = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim()
  return path.join(xdg || path.join(home, '.config'), 'skitterspec')
}

// A template is not a secret: `.env.example` and friends are committed on
// purpose so a newcomer knows which variables to set.
const TEMPLATE = /\.(example|sample|template|dist|defaults?)$/i

function isEnvName(base) {
  return /^\.env(\..+)?$/i.test(base) && !TEMPLATE.test(base)
}

/** The project's extra protected files, from env.config.json. Never throws. */
function configured(projectDir) {
  const out = { files: [], off: false }
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(path.join(projectDir, 'specs', '.core', 'env.config.json'), 'utf8'))
  } catch {
    return out // cannot tell: the fixed defaults still hold
  }
  if (!parsed || typeof parsed !== 'object') return out
  if (parsed.guards && parsed.guards.secretFiles === false) out.off = true
  const seed = parsed.seedFiles && Array.isArray(parsed.seedFiles.files) ? parsed.seedFiles.files : []
  for (const f of seed) if (typeof f === 'string' && f.trim()) out.files.push(f.trim())
  const envFile = parsed.docker && typeof parsed.docker.envFile === 'string' ? parsed.docker.envFile.trim() : ''
  if (envFile) out.files.push(envFile)
  return out
}

function real(p) {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}

function expandHome(p, home) {
  return p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p
}

/**
 * Why `target` is protected, or null. `target` is a path as a tool gave it,
 * resolved against `cwd`. Compared both as written and through symlinks, so a
 * linked spelling of the store is still the store.
 */
function protectedReason(target, ctx) {
  if (!target || typeof target !== 'string') return null
  const abs = path.resolve(ctx.cwd, expandHome(target, ctx.home))
  const stores = [...new Set([ctx.storeDir, real(ctx.storeDir)])]
  for (const p of new Set([abs, real(abs)])) {
    for (const store of stores) {
      const rel = path.relative(store, p)
      if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return 'the skitterspec credentials store'
    }
    if (isEnvName(path.basename(p))) return `an env file (${path.basename(p)})`
    for (const f of ctx.files) {
      for (const root of ctx.roots) {
        const fp = path.resolve(root, f)
        if (p === fp || p === real(fp)) return `a file this project seeds into worktrees (${f})`
      }
    }
  }
  return null
}

// ── Bash ────────────────────────────────────────────────────────────────────

const SECRET_WORDS = /^(token|tokens|secret|secrets|password|passwd|passphrase|credential|credentials|key|apikey|pat|auth|bearer|cookie|jwt|private)$/i

function secretVar(name) {
  return name.split(/_+/).some((w) => SECRET_WORDS.test(w))
}

/** Why a shell command is refused, or null. */
function judgeBash(command, ctx) {
  const cmd = String(command || '')
  // The engine verb behind the person-only /spec-settings: reads pass,
  // anything that changes a setting does not.
  const settings = /\bskitterspec(?:\.js)?\s+settings\b([^;&|\n]*)/.exec(cmd)
  if (settings) {
    // A REDIRECT IS NOT AN ARGUMENT. `2>&1` cuts the match at its `&` and
    // leaves `2>`, which counted as a second positional and refused the
    // listing. Dropped: `>f`, `2>f`, `<f`, and a bare `>` with the word after
    // it. Everything else still counts, so a write beside a redirect is
    // still a write.
    const words = settings[1].trim().split(/\s+/).filter(Boolean)
    const args = []
    for (let i = 0; i < words.length; i++) {
      if (/^\d*(>>?|<)$/.test(words[i])) i++
      else if (!/^\d*(>>?|<)/.test(words[i])) args.push(words[i])
    }
    const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--dir')
    // `--install` writes the permission list: it widens what Claude may run.
    if (args.includes('--unset') || args.includes('--install') || positional.length >= 2) {
      return 'changing a setting is the person\'s to do — they type /spec-settings. Claude may list or show settings, never set them'
    }
  }
  // The relay's secret is set and cleared by the person, in their terminal
  // (feat-one-command-up). `status` says only whether one is stored.
  if (/\bskitterspec(?:\.js)?\s+relay\s+secret\s+(set|clear)\b/.test(cmd)) {
    return 'the relay secret is set by the person in their own terminal, never through Claude: they run skitterspec relay secret set'
  }
  if (/\bspec-sync\s+credentials\b/.test(cmd)) {
    return 'credentials are set by the person in their own terminal, never through Claude — a credential typed or printed here lands in the conversation'
  }
  if (/(^|[\s;&|(`])printenv\b/.test(cmd) || /(^|[\s;&|(`])env\s*($|[;&|)`])/.test(cmd) || /(^|[\s;&|(])export\s+-p\b/.test(cmd) || /(^|[\s;&|(])set\s*($|[;&|])/.test(cmd)) {
    return 'dumping the environment would print every credential it holds'
  }
  for (const m of cmd.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)) {
    if (secretVar(m[1])) return `$${m[1]} looks like it holds a secret`
  }
  if (cmd.includes(ctx.storeDir) || /(^|[\s'"=~/])\.config\/skitterspec\b/.test(cmd) || /\bcredentials\.json\b/.test(cmd)) {
    return 'it names the skitterspec credentials store'
  }
  for (const word of cmd.split(/[\s'"`;&|()<>=]+/)) {
    if (!word) continue
    if (isEnvName(path.basename(word))) return `it names an env file (${path.basename(word)})`
    const why = protectedReason(word, ctx)
    if (why && !/env file/.test(why)) return `it names ${why}`
  }
  return null
}

// ── the judgement ───────────────────────────────────────────────────────────

const PATH_KEYS = ['file_path', 'notebook_path', 'path']

/**
 * The refusal reason for one tool call, or null to allow it.
 * `ctx`: `{ cwd, home, env, projectDir }` (all optional; defaults are the
 * real ones) — injected so tests never touch a real home.
 */
function judge(payload, opts = {}) {
  if (!payload || typeof payload !== 'object') return null
  const home = opts.home || os.homedir()
  const env = opts.env || process.env
  const projectDir = opts.projectDir || process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd()
  const conf = configured(projectDir)
  if (conf.off) return null
  const cwd = payload.cwd || projectDir
  const ctx = { cwd, home, storeDir: storeDir(env, home), files: conf.files, roots: [...new Set([projectDir, cwd])] }
  const tool = payload.tool_name
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {}

  if (tool === 'Bash') {
    const why = judgeBash(input.command, ctx)
    return why ? refusal(why) : null
  }

  // The switch that turns this guard off is a person's to flip.
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool) && /env\.config\.json$/.test(String(input.file_path || ''))) {
    const text = [input.content, input.new_string, input.old_string, ...(Array.isArray(input.edits) ? input.edits.flatMap((e) => [e.new_string, e.old_string]) : [])].join('\n')
    if (/secretFiles/.test(text)) return refusal('guards.secretFiles switches this guard off, and only a person may change it')
  }

  for (const k of PATH_KEYS) {
    const why = protectedReason(input[k], ctx)
    if (why) return refusal(`it is ${why}`)
  }
  // A Grep/Glob aimed at env files by pattern rather than by path.
  for (const k of ['glob', 'pattern']) {
    if (tool !== 'Glob' && !(tool === 'Grep' && k === 'glob')) continue
    const pat = String(input[k] || '')
    if (/(^|\/)\.env(\*|\.\*|\b)/.test(pat) && !TEMPLATE.test(pat)) return refusal('it searches for env files')
    if (/credentials\.json/.test(pat)) return refusal('it searches for the credentials store')
  }
  return null
}

function refusal(why) {
  return (
    `Secret guard: refused — ${why}. Claude never reads, searches, edits or prints secrets, and this guard is never lifted for it. ` +
    'If a credential needs setting or checking, ask the person to do it in their own terminal, outside Claude (not with `!`, whose output lands in the chat).'
  )
}

// ── the hook ────────────────────────────────────────────────────────────────

function main() {
  let raw = ''
  try {
    raw = fs.readFileSync(0, 'utf8')
  } catch {
    process.exit(0)
  }
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    process.exit(0) // nothing to judge
  }
  let reason
  try {
    reason = judge(payload)
  } catch {
    // A crash leans closed only where the call plainly touches a secret.
    reason = /\.env\b|credentials|skitterspec\s+settings|\.config\/skitterspec/.test(raw) ? refusal('the guard could not judge this call, and it names a secret location') : null
  }
  if (reason) {
    process.stdout.write(
      JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }) + '\n',
    )
  }
  process.exit(0)
}

if (require.main === module) main()

module.exports = { judge, judgeBash, protectedReason, storeDir, isEnvName, configured }
