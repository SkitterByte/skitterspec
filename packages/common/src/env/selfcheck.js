'use strict'

/**
 * A phase's self-checks: live checks the RUN executes itself
 * (feat-run-self-checks).
 *
 * A phase file's `## Self-checks` section holds one checkbox per check, each
 * with one fenced shell script and an `- Expect:` line.
 * `spec-env selfcheck <spec> --phase <n>` runs them from the spec's worktree,
 * records each one's output and exit code, and ticks the ones that passed.
 *
 * THIS IS NOT `complete.checks` (`checks.js`). Those are the project's own
 * end-of-spec questions and are advisory. A self-check is the phase's own
 * proof, so a `fail` exits non-zero and stops an auto run as red tests do.
 *
 * THREE ANSWERS, NOT TWO. `pass`, `fail` and `cannot-tell`. An `Expect:` the
 * engine cannot evaluate, a check with no script, or a script in a language
 * this shell does not run is `cannot-tell`: reported, never a stop
 * (`.claude/rules/negative-checks.md` rule 4). Only a script that ran and
 * missed its expectation, or timed out, is a `fail`.
 *
 * WHAT WOULD FOOL THIS: `prints <text>` is a substring match on the combined
 * output, so a script that echoes its own expectation passes. The scripts are
 * written in the spec and reviewed with it, exactly as tests are.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { _sectionOpeners: sectionOpeners, _fenceAt: fenceAt, runsIn } = require('./manual.js')

const SECTION_RE = /^##\s+Self-checks\s*$/i
const FENCE_OPEN_RE = /^([ \t]*)(`{3,}|~{3,})(.*)$/
const EXPECT_RE = /^[ \t]+[-*+][ \t]+(?:\*\*)?Expect:(?:\*\*)?[ \t]*(.*)$/i
const DEFAULT_TIMEOUT_MS = 120000
const OUTPUT_LIMIT = 8000
// A script that signals by name can hit a process it never started.
const GLOBAL_KILL_RE = /(^|[\s;&|(])(pkill|killall)(\s|$)/m

/**
 * The phase's self-checks, in file order:
 * `[{ n, text, done, script: { lang, body } | null, extraScripts, expect }]`. Pure.
 */
function parseSelfChecks(lines) {
  const { inFence, openers, end } = sectionOpeners(lines, SECTION_RE)
  return openers.map((b, k) => {
    const stop = k + 1 < openers.length ? openers[k + 1].start : end
    const scripts = []
    let expect = null
    for (let i = b.end; i < stop; ) {
      if (inFence[i] && FENCE_OPEN_RE.test(lines[i])) {
        const { block, next } = fenceAt(lines, i)
        if (String(block.lang).toLowerCase() !== 'result') scripts.push({ lang: block.lang, body: block.body })
        i = next
        continue
      }
      const m = inFence[i] ? null : EXPECT_RE.exec(lines[i])
      if (m && expect === null) expect = m[1].trim() || null
      i++
    }
    return { n: k + 1, text: b.text, done: b.mark === 'x', script: scripts[0] || null, extraScripts: scripts.length - 1 > 0 ? scripts.length - 1 : 0, expect, line: b.start }
  })
}

/** Read a dotted path (`a.b.0.c`) out of a value. `undefined` when absent. */
function dig(value, dotted) {
  let v = value
  for (const key of String(dotted).split('.').filter(Boolean)) {
    if (v === null || typeof v !== 'object') return undefined
    v = v[key]
  }
  return v
}

/**
 * Judge one run against its `Expect:`. Pure.
 * Forms: `exit 0` (or any code), `prints <text>`, `json <path> = <value>`.
 * @returns {{ status: 'pass'|'fail'|'cannot-tell', reason: string }}
 */
function judge(expect, { exit, output }) {
  const e = String(expect || '').trim()
  if (!e) return { status: 'cannot-tell', reason: 'no Expect: line' }
  let m = /^exit\s+(-?\d+)$/i.exec(e)
  if (m) {
    const want = Number(m[1])
    return exit === want ? { status: 'pass', reason: `exit ${exit}` } : { status: 'fail', reason: `expected exit ${want}, got ${exit === null ? 'no exit code' : `exit ${exit}`}` }
  }
  m = /^prints\s+(.+)$/i.exec(e)
  if (m) {
    const want = m[1].trim().replace(/^(["'`])(.*)\1$/, '$2')
    return String(output).includes(want) ? { status: 'pass', reason: `printed "${want}"` } : { status: 'fail', reason: `did not print "${want}"` }
  }
  m = /^json\s+(\S+)\s*=\s*(.+)$/i.exec(e)
  if (m) {
    let parsed
    try {
      parsed = JSON.parse(String(output))
    } catch {
      return { status: 'fail', reason: 'the output is not JSON' }
    }
    const got = dig(parsed, m[1])
    const want = m[2].trim().replace(/^(["'`])(.*)\1$/, '$2')
    if (got === undefined) return { status: 'fail', reason: `${m[1]} is not in the output` }
    return String(got) === want ? { status: 'pass', reason: `${m[1]} = ${want}` } : { status: 'fail', reason: `${m[1]} is ${JSON.stringify(got)}, expected ${want}` }
  }
  return { status: 'cannot-tell', reason: `Expect: "${e}" is not a form this reads (exit N, prints <text>, json <path> = <value>)` }
}

const clip = (text) => {
  const t = String(text || '').replace(/\s+$/, '')
  return t.length > OUTPUT_LIMIT ? t.slice(0, OUTPUT_LIMIT) + `\n… (${t.length - OUTPUT_LIMIT} more characters)` : t
}

/**
 * Run each open check in `cwd`, in order. A check already ticked is skipped
 * unless `all`. Every side effect goes through `spawn`.
 */
function runSelfChecks(checks, { cwd, timeoutMs = DEFAULT_TIMEOUT_MS, spawn = spawnSync, all = false } = {}) {
  const out = []
  for (const c of checks) {
    const base = { n: c.n, text: c.text, expect: c.expect }
    if (c.done && !all) {
      out.push({ ...base, status: 'pass', reason: 'already ticked', skipped: true, exit: null, output: '' })
      continue
    }
    if (!c.script) {
      out.push({ ...base, status: 'cannot-tell', reason: 'no script', exit: null, output: '' })
      continue
    }
    if (!runsIn(c.script, 'sh')) {
      out.push({ ...base, status: 'cannot-tell', reason: `a ${c.script.lang || 'plain'} block is not run; write it as sh`, exit: null, output: '' })
      continue
    }
    if (GLOBAL_KILL_RE.test(c.script.body)) {
      out.push({ ...base, status: 'cannot-tell', reason: 'not run: pkill and killall signal by name, and could hit a process this run never started', exit: null, output: '' })
      continue
    }
    const res = spawn(c.script.body, { cwd, shell: true, encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] })
    const stdout = res.stdout || ''
    const output = clip([stdout, res.stderr].filter(Boolean).join(''))
    if (res.error && res.error.code === 'ETIMEDOUT') {
      out.push({ ...base, status: 'fail', reason: `timed out after ${Math.round(timeoutMs / 1000)}s`, exit: null, output })
      continue
    }
    if (res.error) {
      out.push({ ...base, status: 'fail', reason: `did not run: ${res.error.message}`, exit: null, output })
      continue
    }
    const exit = res.status === null ? null : res.status
    // `json` reads stdout alone: a warning on stderr must not break the parse.
    const verdict = judge(c.expect, { exit, output: /^json\s/i.test(String(c.expect || '').trim()) ? stdout : output })
    out.push({ ...base, ...verdict, exit, output })
  }
  return out
}

/** The phase file named `NN-….md` for phase `n`, or null. */
function phaseFile(specDir, n) {
  let names
  try {
    names = fs.readdirSync(specDir)
  } catch {
    return null
  }
  const prefix = String(Number(n)).padStart(2, '0') + '-'
  const name = names.filter((x) => x.startsWith(prefix) && x.endsWith('.md') && x !== '00-overview.md').sort()[0]
  return name ? path.join(specDir, name) : null
}

/**
 * The checks of phase `n`. `null` when the phase file cannot be read: nobody
 * could look, which is not "no checks".
 */
function readSelfChecks(specDir, n) {
  const file = phaseFile(specDir, n)
  if (!file) return null
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
  return { file, checks: parseSelfChecks(text.split('\n')) }
}

/** Tick the boxes of the checks that passed. Returns how many it ticked. */
function tickPassed(file, results) {
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  const checks = parseSelfChecks(lines)
  let ticked = 0
  for (const r of results) {
    if (r.status !== 'pass' || r.skipped) continue
    const c = checks.find((x) => x.n === r.n)
    if (!c || c.done) continue
    const next = lines[c.line].replace(/^([ \t]*-\s*)\[[^\]]\]/, '$1[x]')
    if (next !== lines[c.line]) {
      lines[c.line] = next
      ticked++
    }
  }
  if (ticked) fs.writeFileSync(file, lines.join('\n'))
  return ticked
}

// --- the record -----------------------------------------------------------------

const recordPath = (reviewsDir, spec) => path.join(reviewsDir, `${spec}.selfchecks.json`)

/** Never throws. Absent and unreadable both read as no record. */
function readRecord(reviewsDir, spec) {
  try {
    const parsed = JSON.parse(fs.readFileSync(recordPath(reviewsDir, spec), 'utf8'))
    return parsed && typeof parsed === 'object' && parsed.phases && typeof parsed.phases === 'object' ? parsed : { spec, phases: {} }
  } catch {
    return { spec, phases: {} }
  }
}

function writeRecord(reviewsDir, spec, n, results, at) {
  const rec = readRecord(reviewsDir, spec)
  rec.spec = spec
  rec.phases[String(n)] = { phase: Number(n), at, results }
  fs.mkdirSync(reviewsDir, { recursive: true })
  fs.writeFileSync(recordPath(reviewsDir, spec), JSON.stringify(rec, null, 2) + '\n')
  return recordPath(reviewsDir, spec)
}

const tally = (results) => ({
  pass: results.filter((r) => r.status === 'pass').length,
  fail: results.filter((r) => r.status === 'fail').length,
  cannotTell: results.filter((r) => r.status === 'cannot-tell').length,
})

/** One line for a report row, or null when the phase has no checks on record. */
function summaryFor(reviewsDir, spec, n) {
  const entry = readRecord(reviewsDir, spec).phases[String(n)]
  if (!entry || !Array.isArray(entry.results) || !entry.results.length) return null
  const t = tally(entry.results)
  const parts = [`${t.pass} passed`]
  if (t.fail) parts.push(`${t.fail} failed`)
  if (t.cannotTell) parts.push(`${t.cannotTell} cannot tell`)
  const bad = entry.results.filter((r) => r.status !== 'pass').map((r) => `${r.text} (${r.reason})`)
  return parts.join(', ') + ' · run by the run' + (bad.length ? ` · ${bad.join('; ')}` : '')
}

const WORD = { pass: 'pass', fail: 'FAIL', 'cannot-tell': 'cannot tell' }

function formatSelfChecks(spec, n, results) {
  if (!results.length) return `spec-env selfcheck: ${spec} phase ${n} — no self-checks`
  const t = tally(results)
  const lines = [`spec-env selfcheck: ${spec} phase ${n} — ${results.length} check(s): ${t.pass} passed, ${t.fail} failed, ${t.cannotTell} cannot tell`]
  for (const r of results) {
    lines.push('', `  ${WORD[r.status]} · ${r.n}. ${r.text}`, `    ${r.reason}`)
    if (r.status !== 'pass') for (const l of (r.output || '').split('\n').slice(-20)) if (l) lines.push(`    | ${l}`)
  }
  return lines.join('\n')
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  GLOBAL_KILL_RE,
  parseSelfChecks,
  judge,
  runSelfChecks,
  readSelfChecks,
  tickPassed,
  readRecord,
  writeRecord,
  recordPath,
  summaryFor,
  tally,
  formatSelfChecks,
}
