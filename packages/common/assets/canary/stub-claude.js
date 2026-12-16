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
 *
 * `CANARY_STUB` bends it for the failure tests:
 *   stop-after-1   build phase 1 and end the turn (phase 2 never arrives)
 *   hang-after-1   build phase 1 and never end the turn
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const engine = process.env.SKITTERSPEC_BIN
const mode = process.env.CANARY_STUB || ''
const sid = `stub-${process.pid}`
const say = (m) => process.stdout.write(JSON.stringify(m) + '\n')
const sk = (args, cwd) => execFileSync(process.execPath, [engine, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const primary = process.cwd()

function phase(spec, wt, n, file, body) {
  fs.mkdirSync(path.join(wt, 'src'), { recursive: true })
  fs.writeFileSync(path.join(wt, 'src', file), body)
  git(['add', '--', `src/${file}`], wt)
  git(['commit', '-q', '-m', `feat(toy): phase ${n}`, '--', `src/${file}`], wt)
  sk(['spec-env', 'run', 'phase', spec, String(n), '--commit', git(['rev-parse', 'HEAD'], wt)], primary)
}

function start(spec) {
  const resolved = JSON.parse(sk(['spec-env', 'resolve', spec, '--json'], primary))
  const wt = resolved.worktree
  git(['worktree', 'add', '-q', wt, '-b', resolved.branch], primary)
  sk(['spec-env', 'run', 'resolve', spec, '--auto', '--then', 'pause', '--json'], primary)
  phase(spec, wt, 1, 'add.js', 'module.exports = { add: (a, b) => a + b }\n')
  if (mode === 'stop-after-1') return
  if (mode === 'hang-after-1') setInterval(() => {}, 1 << 30)
  else {
    phase(spec, wt, 2, 'double.js', "const { add } = require('./add.js')\nmodule.exports = { double: (n) => add(n, n) }\n")
    sk(['spec-env', 'review', 'arm', spec, '--phase', '2'], primary)
  }
}

function wake(text) {
  const m = /spec-env review (\S+) --claim-since (\S+)/.exec(text)
  if (!m) return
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
      else wake(text)
      if (mode === 'hang-after-1' && s) return
      say({ type: 'result', subtype: 'success', total_cost_usd: 0 })
    } catch (e) {
      process.stderr.write(String((e.stderr || e.message) || e))
      say({ type: 'result', subtype: 'error_during_execution', total_cost_usd: 0 })
    }
  }
})
process.stdin.on('end', () => process.exit(0))
