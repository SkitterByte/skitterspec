'use strict'

/**
 * The `claude` adapter — `{ "name": "independent", "use": "claude" }`
 * (feat-auto-review-gate).
 *
 * A reviewer that did not write the code: a FRESH headless session of the
 * person's own `claude` CLI, started in the spec's worktree, handed the diff,
 * the phase file and the spec's acceptance criteria, and asked for findings.
 * It needs no key and no service — the CLI holds the login, exactly as
 * `host/session.js` does.
 *
 * READ-ONLY BY CONSTRUCTION, not by request. The session is started with
 * `--tools Read,Grep,Glob`, so no write, edit or shell tool EXISTS in it, and
 * `--permission-mode dontAsk`, so nothing it is refused can turn into a prompt
 * that hangs a headless run. MCP servers are cut off with `--strict-mcp-config`
 * (no config given means none), because a connected server is a write surface
 * the tool list does not cover. The project's hooks still run inside it.
 *
 * THE SHAPE OF A BUNDLED ADAPTER, plus one optional hook:
 *
 *   prepare(entry, ctx) -> { vars, cleanup }   write what the command reads
 *   command(vars) -> string                    the shell line
 *   parse(stdout, ctx) -> { findings, malformed, said }
 *
 * `prepare` exists because this reviewer reads a prompt, where `cr` reads git.
 * Its files go under the worktree's gitignored `.spec-env/`, never the
 * worktree proper: an untracked prompt file would be part of the very diff it
 * describes, and outside the worktree the session's Read would be refused.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

// The line a clean review prints. A review that prints NO finding and NOT this
// line is not a pass — it is a session that said something else (a refusal, a
// usage-limit sentence, prose), and calling that clean is the false clean the
// reviewer module exists against.
const NO_FINDINGS = 'NO_FINDINGS'

// Read and search only. Named once, and asserted by the test.
const TOOLS = ['Read', 'Grep', 'Glob']

// How long a review gets by default, in seconds: a fresh session reading a
// phase's diff and the files around it takes minutes, not the 30s a linter
// does. The config's `timeoutMs` or `timeout` overrides it.
const DEFAULT_TIMEOUT_SECONDS = 300

// A shell exits 127 when the command it was given is not there. Through
// `/bin/sh -c` a missing `claude` is that, never an ENOENT.
const NOT_FOUND_EXIT = 127

const INSTRUCTIONS = `You are an independent code reviewer. You did not write this change, and
you share nothing with the session that did. You can read and search this
repository; you cannot change anything.

Read the diff file named below in full, then read whatever code around it you
need. Answer three questions:

1. Does the diff do what the phase file says this phase does? A task the phase
   lists that the diff does not do is a finding.
2. For each acceptance criterion this phase claims, is it really proven by the
   test it names? A criterion whose named test does not exist, or does not
   assert what the criterion says, is a finding.
3. Are there correctness bugs: wrong results, crashes, data loss, a check that
   accuses where it should stay silent, or the reverse?

Do not report style, naming, formatting or preferences.

ANSWER FORMAT — nothing else is read:
- One JSON object per line for each finding, with exactly these keys:
  {"path":"<repo-relative file>","line":<number or null>,"severity":"error|warning|info","message":"<one or two sentences>"}
- "error" is for a finding that must be fixed before this is committed: a
  missing task, an unproven criterion, a correctness bug. "warning" and "info"
  are advisory.
- If you have no findings at all, print exactly this line and nothing else:
  ${NO_FINDINGS}`

/** The prompt, from what `prepare` gathered. Pure. */
function promptFor({ diffFile, phaseFile, phaseText, criteria }) {
  const parts = [INSTRUCTIONS, '', `THE DIFF: read ${diffFile}`]
  parts.push('', phaseText ? `THE PHASE FILE (${phaseFile}):\n\n${phaseText.trim()}` : 'THE PHASE FILE: none could be read — review the diff against the criteria alone.')
  parts.push('', criteria ? `THE SPEC'S ACCEPTANCE CRITERIA, with the test that proves each:\n\n${criteria.trim()}` : "THE SPEC'S ACCEPTANCE CRITERIA: none could be read.")
  return parts.join('\n') + '\n'
}

/** The overview's `## Acceptance criteria` section body, or ''. Pure. */
function criteriaOf(overview) {
  const lines = String(overview || '').split('\n')
  const start = lines.findIndex((l) => /^##\s+Acceptance criteria\s*$/i.test(l.trim()))
  if (start < 0) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => /^##\s/.test(l))
  return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim()
}

/** The diff as one patch text, in the render's file order. Pure. */
function diffText(files) {
  return (files || [])
    .map((f) => String(f.patch || '').trim() || `(no patch text for ${f.path})`)
    .join('\n\n') + '\n'
}

/**
 * Which phase file to hand the reviewer: the one named, else the first
 * unfinished one. Null when none can be read — the prompt then says so rather
 * than inventing a phase.
 */
function phaseFileFor(specDir, phase) {
  if (!specDir) return null
  let names
  try {
    names = fs.readdirSync(specDir).filter((f) => /^(?!00-)\d{2}-.*\.md$/.test(f)).sort()
  } catch {
    return null
  }
  if (Number.isInteger(phase) && phase > 0) {
    const name = names.find((f) => Number(f.slice(0, 2)) === phase)
    return name ? path.join(specDir, name) : null
  }
  for (const name of names) {
    let heading = ''
    try {
      heading = (fs.readFileSync(path.join(specDir, name), 'utf8').split('\n').find((l) => /^#\s/.test(l)) || '').trim()
    } catch {
      continue
    }
    if (!heading.endsWith('✅') && !heading.endsWith('➖')) return path.join(specDir, name)
  }
  return null
}

function safeRead(p) {
  try {
    return p ? fs.readFileSync(p, 'utf8') : ''
  } catch {
    return ''
  }
}

/**
 * Write the diff and the prompt where the session can read them, and return
 * the vars the command line needs. Never throws: a prompt that cannot be
 * written leaves `prompt` unset, and the command then fails visibly rather than
 * reviewing nothing.
 */
function prepare(entry, ctx = {}) {
  const worktree = ctx.worktree || process.cwd()
  const dir = path.join(worktree, '.spec-env', 'reviewers', `claude-${crypto.randomBytes(4).toString('hex')}`)
  const cleanup = () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      /* a leftover prompt in a gitignored folder costs nothing */
    }
  }
  try {
    fs.mkdirSync(dir, { recursive: true })
    const diffFile = path.join(dir, 'diff.patch')
    fs.writeFileSync(diffFile, diffText(ctx.files))
    const phasePath = phaseFileFor(ctx.specDir, ctx.phase)
    const prompt = promptFor({
      diffFile: path.relative(worktree, diffFile).split(path.sep).join('/'),
      phaseFile: phasePath ? path.relative(worktree, phasePath).split(path.sep).join('/') : null,
      phaseText: safeRead(phasePath),
      criteria: criteriaOf(safeRead(ctx.specDir && path.join(ctx.specDir, '00-overview.md'))),
    })
    const promptFile = path.join(dir, 'prompt.txt')
    fs.writeFileSync(promptFile, prompt)
    return { vars: { prompt: promptFile, claude: entry.claude || ctx.claude || 'claude', model: entry.model || '' }, cleanup }
  } catch {
    cleanup()
    return { vars: { claude: entry.claude || ctx.claude || 'claude', model: entry.model || '' }, cleanup: () => {} }
  }
}

/** The `claude` argument list. Pure. */
function claudeArgs({ model } = {}) {
  const args = [
    '-p',
    '--output-format', 'text',
    '--tools', TOOLS.join(','),
    '--permission-mode', 'dontAsk',
    '--strict-mcp-config',
    '--no-session-persistence',
  ]
  if (model) args.push('--model', model)
  return args
}

function shellQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`
}

/**
 * The shell line. The prompt arrives on stdin, so its size and its quoting
 * never touch the command line. A missing prompt file makes the redirect fail,
 * which the shell reports and the runner reads as `failed` — never as clean.
 */
function command(vars = {}) {
  const bin = shellQuote(vars.claude || 'claude')
  const args = claudeArgs({ model: vars.model }).map((a) => (/^[\w,=.:/-]+$/.test(a) ? a : shellQuote(a))).join(' ')
  return `${bin} ${args} < ${shellQuote(vars.prompt || '.spec-env/reviewers/claude-missing-prompt.txt')}`
}

/**
 * Read the answer. Lines that are not JSON objects are prose the model was
 * told not to write — a code fence, a sentence — and are skipped, not counted:
 * the format is the explicit marker or JSON lines, and the marker is what makes
 * an empty answer a pass. A `{` line that will not parse IS counted.
 */
function parse(stdout, ctx = {}) {
  const findings = []
  let malformed = 0
  let passed = false
  for (const raw of String(stdout == null ? '' : stdout).split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (line === NO_FINDINGS) {
      passed = true
      continue
    }
    if (!line.startsWith('{')) continue
    let obj
    try {
      obj = JSON.parse(line)
    } catch {
      malformed++
      continue
    }
    const file = obj && typeof obj.path === 'string' ? obj.path.trim() : ''
    const message = obj && typeof obj.message === 'string' ? obj.message.trim() : ''
    if (!file || !message) {
      malformed++
      continue
    }
    const line_ = Number.isInteger(obj.line) && obj.line > 0 ? obj.line : null
    findings.push({ file, line: line_, severity: severityOf(obj.severity), message })
  }
  return { findings, malformed, said: said({ ctx, findings, passed }) }
}

/** `error` stays `error` (→ flag, blocking); anything else is advisory. Pure. */
function severityOf(severity) {
  const s = typeof severity === 'string' ? severity.trim().toLowerCase() : ''
  return s === 'error' ? 'error' : 'warning'
}

/**
 * What this adapter is sure of, or null. Like every adapter it never upgrades
 * a failure to clean: the one clean it reports is an exit-0 answer carrying
 * the explicit marker, which the generic rules would call clean anyway.
 */
function said({ ctx, findings, passed }) {
  if (ctx.exitCode === NOT_FOUND_EXIT) {
    return { state: 'missing', detail: 'claude not found — set host.claude in env.config.json' }
  }
  if (ctx.exitCode !== 0) return null
  if (!findings.length && !passed) {
    return { state: 'failed', detail: `no findings and no ${NO_FINDINGS} line — the review did not answer` }
  }
  return null
}

module.exports = {
  prepare,
  command,
  parse,
  claudeArgs,
  promptFor,
  criteriaOf,
  diffText,
  phaseFileFor,
  severityOf,
  NO_FINDINGS,
  TOOLS,
  DEFAULT_TIMEOUT_SECONDS,
}
