'use strict'

/**
 * `skitterspec commands [filter] [--json]` — the engine behind
 * `/spec-commands` (feat-spec-settings phase 6): every slash command, skill
 * and CLI verb this project has, each with what it does and how to run it.
 * READ-ONLY, so Claude may run it too.
 *
 * Generated, never hand-kept, so it cannot drift from what is installed:
 *   - slash commands and skills from `.claude/commands/*.md` and
 *     `.claude/skills/<name>/SKILL.md` frontmatter (`description`,
 *     `argument-hint`, `disable-model-invocation`);
 *   - CLI verbs from this engine's own `--help` text;
 *   - the configured provider's `spec-sync` verbs from that provider's own
 *     usage, asked of its installed bin.
 *
 * A credentials verb is listed with "run outside Claude" and NO runnable form:
 * a credential typed or printed in the chat is in the transcript, and the
 * secret guard refuses Claude's attempt anyway.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const OUTSIDE = 'run outside Claude, in your own terminal — never with `!`'

/** Frontmatter as a flat `{ key: value }`, values unquoted. Never throws. */
function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text || '')
  if (!m) return {}
  const out = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (!kv) continue
    let v = kv[2].trim()
    if (/^".*"$/.test(v)) v = v.slice(1, -1).replace(/\\"/g, '"')
    else if (/^'.*'$/.test(v)) v = v.slice(1, -1)
    out[kv[1]] = v
  }
  return out
}

const short = (s, n = 140) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  if (!t) return '—'
  const first = t.split(/(?<=[.!?])\s|\s—\s/)[0]
  const pick = first.length >= 20 ? first : t
  return pick.length > n ? pick.slice(0, n - 1).trimEnd() + '…' : pick
}

function slashEntries(projectDir) {
  const out = []
  const cmdDir = path.join(projectDir, '.claude', 'commands')
  let names = []
  try {
    names = fs.readdirSync(cmdDir).filter((n) => n.endsWith('.md'))
  } catch {
    names = []
  }
  for (const n of names) {
    const fm = frontmatter(safeRead(path.join(cmdDir, n)))
    const name = `/${n.replace(/\.md$/, '')}`
    out.push({
      kind: 'command',
      name,
      run: `${name}${fm['argument-hint'] ? ` ${fm['argument-hint']}` : ''}`,
      who: fm['disable-model-invocation'] === 'true' ? 'you only' : 'you or Claude',
      description: short(fm.description),
    })
  }
  const skillDir = path.join(projectDir, '.claude', 'skills')
  let skills = []
  try {
    skills = fs.readdirSync(skillDir, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink())
  } catch {
    skills = []
  }
  for (const d of skills) {
    const text = safeRead(path.join(skillDir, d.name, 'SKILL.md'))
    if (!text) continue
    const fm = frontmatter(text)
    const name = `/${fm.name || d.name}`
    out.push({
      kind: 'skill',
      name,
      run: `${name}${fm['argument-hint'] ? ` ${fm['argument-hint']}` : ''}`,
      who: fm['disable-model-invocation'] === 'true' ? 'you only' : 'you or Claude',
      description: short(fm.description),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/**
 * The verbs in `skitterspec --help`: each `  skitterspec <usage>  <text>`
 * entry with its continuation lines, and `spec-env`'s subcommands one by one.
 */
// CLI verbs only a person runs, by the start of their usage line. `hub
// tailnet` changes this machine's Tailscale config (feat-hub-address,
// decision 7), which is outside the repo.
// `relay secret` reads a credential from the terminal (feat-one-command-up).
// `relay up` and `relay down` change Tailscale, as `hub tailnet` does.
// `canary run` spends a real session's tokens (feat-run-canary decision 6).
// `agent release` lifts a hold, a guard aimed at Claude (feat-hub-run-controls
// decision 5).
const PERSON_ONLY_CLI = ['skitterspec hub tailnet', 'skitterspec relay secret', 'skitterspec relay up', 'skitterspec relay down', 'skitterspec canary run', 'skitterspec agent release']

function cliEntries(help, exec) {
  const out = []
  let cur = null
  let inSpecEnv = false
  for (const line of String(help).split('\n')) {
    const top = /^  (skitterspec .+?)(?:\s{2,}(.*))?$/.exec(line)
    if (top) {
      cur = { kind: 'cli', name: top[1].split(/\s+/).slice(0, 2).join(' '), usage: top[1], text: top[2] || '' }
      inSpecEnv = /^skitterspec spec-env\b/.test(top[1])
      if (!inSpecEnv) out.push(cur)
      continue
    }
    const sub = /^ {32}([a-z][\w-]*(?: [^ ].*?)?)\s{2,}(.*)$/.exec(line)
    if (inSpecEnv && sub) {
      cur = { kind: 'cli', name: `skitterspec spec-env ${sub[1].split(' ')[0]}`, usage: `skitterspec spec-env ${sub[1]}`, text: sub[2] }
      out.push(cur)
      continue
    }
    const cont = /^ {30,}(\S.*)$/.exec(line)
    if (cur && cont) cur.text += ` ${cont[1]}`
    else if (!line.trim()) cur = null
  }
  return out.map((e) => {
    // A verb that changes something outside the repo on this machine.
    const person = PERSON_ONLY_CLI.some((u) => e.usage.startsWith(u))
    const name = person ? e.usage.split(/\s+/).slice(0, 3).join(' ') : e.name
    return { kind: 'cli', name, run: `${exec}${e.usage.replace(/^skitterspec/, '')}`, who: person ? 'you only' : 'you or Claude', description: short(e.text) }
  })
}

/** The configured provider's `spec-sync` verbs, or [] when none answers. */
function providerEntries(projectDir, execFor) {
  const { PROVIDERS, providerBin, resolvePackage } = require('./provider.js')
  const configured = PROVIDERS.filter((p) => fs.existsSync(path.join(projectDir, p.configFile)))
  if (configured.length !== 1) return []
  const p = configured[0]
  const bin = providerBin(p, projectDir, resolvePackage)
  if (!bin) return []
  const r = spawnSync(process.execPath, [bin, 'spec-sync', '--help'], { cwd: projectDir, encoding: 'utf8', timeout: 10000 })
  const text = `${r.stdout || ''}`
  const name = `skitterspec-${p.name}`
  const exec = execFor(name)
  const out = []
  for (const line of text.split('\n')) {
    const m = /^  ([a-z][\w-]*)(.*?)\s{2,}(\S.*)$/.exec(line)
    if (!m) continue
    const verb = m[1]
    const credentials = verb === 'credentials'
    out.push({
      kind: 'provider',
      name: `${name} spec-sync ${verb}`,
      run: credentials ? `${name} spec-sync ${verb}${m[2]}`.replace(/\s+$/, '') + `  — ${OUTSIDE}` : `${exec} spec-sync ${verb}${m[2]}`.replace(/\s+$/, ''),
      who: credentials ? 'you, outside Claude' : 'you or Claude',
      description: short(m[3]),
      outside: credentials || undefined,
    })
  }
  return out
}

function gather(projectDir, { exec } = {}) {
  const { renderExec } = require('./init.js')
  const execFor = (bin) => (exec ? `${exec} ${bin}`.trim() : renderExec(`{{exec}} ${bin}`, projectDir).trim())
  const { HELP } = require('./cli.js')
  return [...slashEntries(projectDir), ...cliEntries(HELP, execFor('skitterspec')), ...providerEntries(projectDir, execFor)]
}

const GROUP = { command: 'Slash commands', skill: 'Skills', cli: 'CLI (skitterspec)', provider: 'Tracker CLI' }

function render(entries, filter) {
  const lines = [`skitterspec commands${filter ? ` — matching "${filter}"` : ''}`, '']
  for (const kind of ['command', 'skill', 'cli', 'provider']) {
    const rows = entries.filter((e) => e.kind === kind)
    if (!rows.length) continue
    lines.push(GROUP[kind])
    for (const e of rows) {
      lines.push(`  ${e.run}`)
      lines.push(`      ${e.description}  (${e.who})`)
    }
    lines.push('')
  }
  if (lines.length === 2) lines.push('  nothing matches — /spec-commands with no filter lists everything', '')
  lines.push('  "you only" = a person types it; Claude cannot. Secrets are never set through Claude: credentials verbs run in your own terminal.')
  return lines.join('\n') + '\n'
}

/** Returns the exit code. */
function commandsCommand(argv, { out = process.stdout, cwd = process.cwd(), exec } = {}) {
  const json = argv.includes('--json')
  let dir = cwd
  const at = argv.indexOf('--dir')
  if (at !== -1 && argv[at + 1]) dir = path.resolve(argv[at + 1])
  const filter = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--dir').join(' ').trim().toLowerCase()
  const { projectDir } = require('./provider.js')
  const root = projectDir(dir) || dir
  let entries = gather(root, { exec })
  if (filter) entries = entries.filter((e) => `${e.name} ${e.description}`.toLowerCase().includes(filter))
  out.write(json ? JSON.stringify({ ok: true, filter: filter || null, commands: entries }, null, 2) + '\n' : render(entries, filter))
  return 0
}

module.exports = { commandsCommand, gather, frontmatter, cliEntries, OUTSIDE }
