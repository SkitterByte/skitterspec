#!/usr/bin/env node
'use strict'

/**
 * A stand-in for `claude` (feat-run-canary decision 7): speaks the host's
 * stream-json, and does what a hosted session would through the REAL engine
 * (`SKITTERSPEC_BIN`, which the canary points at its scratch install), so the
 * host, the gate, the review server and the run record are all the real ones.
 *
 *   /spec-start <spec> --auto --then pause   provision the worktree, build two
 *                                            phases (a commit and a `run phase`
 *                                            each), arm the final gate
 *   a wake prompt ("claim it with")          claim the pass, land the spec in
 *                                            specs/complete/, end the run
 *   the host's stall prompt                  build the phases the run record
 *                                            does not have yet, arm the gate
 *
 * Before phase 1 it reports a tool call, as a real turn would; under
 * `CANARY_DRILL=stall` it then pauses, so the drill has a turn to break.
 *
 * `CANARY_STUB` bends it for the failure tests:
 *   stop-after-1   build phase 1 and end the turn (phase 2 never arrives)
 *   hang-after-1   build phase 1 and never end the turn
 *   stop-on-term   when ended, record a `run stop` and exit, so the host
 *                  reads a run handing back and does not resume it (the
 *                  handler runs after the stall drill's pause, by which
 *                  time this turn has built both phases)
 *   deaf           ignore the wake prompt, so the verdict is never claimed
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const engine = process.env.SKITTERSPEC_BIN
const mode = process.env.CANARY_STUB || ''
const drill = process.env.CANARY_DRILL || ''
const PAUSE_MS = 3000
const PHASES = [
  [1, 'add.js', 'module.exports = { add: (a, b) => a + b }\n'],
  [2, 'double.js', "const { add } = require('./add.js')\nmodule.exports = { double: (n) => add(n, n) }\n"],
]
const sid = `stub-${process.pid}`
const say = (m) => process.stdout.write(JSON.stringify(m) + '\n')
const sk = (args, cwd) => execFileSync(process.execPath, [engine, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const primary = process.cwd()

function phase(spec, wt, n, file, body) {
  fs.mkdirSync(path.join(wt, 'src'), { recursive: true })
  fs.writeFileSync(path.join(wt, 'src', file), body)
  git(['add', '--', `src/${file}`], wt)
  // A turn ended between this commit and its `run phase` left it made.
  if (git(['status', '--porcelain', '--', `src/${file}`], wt)) git(['commit', '-q', '-m', `feat(toy): phase ${n}`, '--', `src/${file}`], wt)
  sk(['spec-env', 'run', 'phase', spec, String(n), '--commit', git(['rev-parse', 'HEAD'], wt)], primary)
}

function start(spec) {
  const resolved = JSON.parse(sk(['spec-env', 'resolve', spec, '--json'], primary))
  const wt = resolved.worktree
  git(['worktree', 'add', '-q', wt, '-b', resolved.branch], primary)
  sk(['spec-env', 'run', 'resolve', spec, '--auto', '--then', 'pause', '--json'], primary)
  say({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'stub-1', name: 'Bash', input: { command: 'node --test' } }] } })
  if (drill === 'stall') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS)
  phase(spec, wt, ...PHASES[0])
  if (mode === 'stop-after-1') return
  if (mode === 'hang-after-1') setInterval(() => {}, 1 << 30)
  else carryOn(spec)
}

// The host's stall prompt names no spec: the sole provisioned one is it.
function carryOn(spec = null) {
  const name = spec || JSON.parse(sk(['spec-env', 'resolve', '--json'], primary)).spec
  const wt = JSON.parse(sk(['spec-env', 'resolve', name, '--json'], primary)).worktree
  const status = JSON.parse(sk(['spec-env', 'run', 'status', name, '--json'], primary))
  const done = new Set(((status.record && status.record.phases) || []).filter((x) => x && x.commit).map((x) => x.n))
  for (const p of PHASES) if (!done.has(p[0])) phase(name, wt, ...p)
  sk(['spec-env', 'review', 'arm', name, '--phase', '2'], primary)
  // The final page's turn, as the real skill posts it. Nothing marks it done
  // once the spec completes, which is what a real run met (the host must
  // still end the session).
  const turnFile = path.join(require('node:os').tmpdir(), `canary-turn-${process.pid}.json`)
  fs.writeFileSync(turnFile, JSON.stringify({ message: 'Every phase is built.', items: [{ type: 'review', title: 'Phases 1 and 2', ref: { phases: [1, 2] } }] }))
  sk(['spec-env', 'turn', 'post', name, '--file', turnFile, '--json'], primary)
  fs.rmSync(turnFile, { force: true })
}

function wake(text) {
  const m = /spec-env review (\S+) --claim-since (\S+)/.exec(text)
  if (!m || mode === 'deaf') return
  const [, spec, since] = m
  const wt = JSON.parse(sk(['spec-env', 'resolve', spec, '--json'], primary)).worktree
  sk(['spec-env', 'review', spec, '--claim-since', since, '--json'], wt)
  git(['worktree', 'remove', '--force', wt], primary)
  fs.mkdirSync(path.join(primary, 'specs', 'complete'), { recursive: true })
  git(['mv', `specs/backlog/${spec}`, `specs/complete/${spec}`], primary)
  git(['commit', '-q', '-m', `docs(spec): complete ${spec}`, '--', `specs/backlog/${spec}`, `specs/complete/${spec}`], primary)
  sk(['spec-env', 'run', 'end', spec, '--outcome', 'pause'], primary)
}

let buf = ''
let first = true
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    if (!line) continue
    const text = String(JSON.parse(line).message.content)
    if (first) say({ type: 'system', subtype: 'init', session_id: sid })
    first = false
    try {
      const s = /^\/spec-start (\S+) --auto --then pause$/.exec(text)
      if (s) start(s[1])
      else if (/^\/spec-next\b/.test(text) && /stopped early/.test(text)) {
        if (mode !== 'stop-after-1') carryOn()
      } else wake(text)
      if (mode === 'hang-after-1' && s) return
      say({ type: 'result', subtype: 'success', total_cost_usd: 0 })
    } catch (e) {
      process.stderr.write(String((e.stderr || e.message) || e))
      say({ type: 'result', subtype: 'error_during_execution', total_cost_usd: 0 })
    }
  }
})
process.stdin.on('end', () => process.exit(0))
if (mode === 'stop-on-term') {
  process.on('SIGTERM', () => {
    try {
      const name = JSON.parse(sk(['spec-env', 'resolve', '--json'], primary)).spec
      sk(['spec-env', 'run', 'stop', name, '--reason', 'canary stub: ended by the drill'], primary)
    } catch {}
    process.exit(143)
  })
}
