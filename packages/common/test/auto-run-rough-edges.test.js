'use strict'

/**
 * Three defects the first unattended run met (bug-auto-run-rough-edges):
 * a wait that kept listening for the spec its session had left, an unknown
 * `spec-env` verb that exited 0, and a final page that offered `Open PR` in
 * a repo that lands on trunk. The guard's half is in `secret-guard.test.js`.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const aw = require('../src/agentwait.js')
const review = require('../src/env/review.js')
const binding = require('../src/env/binding.js')
const { agentWaitCommand } = require('../src/agentcmd.js')

const CLI = path.join(__dirname, '..', 'bin', 'skitterspec.js')
const PAGE = fs.readFileSync(path.join(__dirname, '..', 'assets', 'review', 'page.html'), 'utf8')
const SESSION = '7d1e2f3a-aaaa-4bbb-8ccc-ddddeeeeffff'
const SINCE = '2026-01-02T03:00:00.000Z'
const at = (s) => new Date(Date.parse(SINCE) + s * 1000).toISOString()

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-rough-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

function verdictFor(project, spec, when, code) {
  const page = review.reviewOutPath(project, spec)
  fs.mkdirSync(path.dirname(page), { recursive: true })
  review.writePending(page, { version: 1, spec, passes: [{ code, at: when, verdict: 'complete' }] })
}

// A wait that never sleeps for real: the test changes the stores between polls.
function waitWith(between) {
  let i = 0
  return async (opts) => aw.agentWait({ ...opts, pollMs: 0, sleep: async () => { const f = between[i++]; if (f) f(); if (i > 50) throw new Error('never woke') } })
}

/* ---- the wait follows the session ---------------------------------------- */

test('wait: a session that moves to another spec is woken by that spec’s verdict', async () => {
  const { dir: hub, cleanup: c1 } = scratch()
  const { dir: project, cleanup: c2 } = scratch()
  try {
    binding.bind(hub, { session: SESSION, project, spec: 'feat-old' })
    let text = ''
    const out = (s) => (text += s)
    const waitImpl = waitWith([
      () => binding.bind(hub, { session: SESSION, project, spec: 'feat-new' }),
      () => verdictFor(project, 'feat-new', at(60), '243680'),
    ])
    const code = await agentWaitCommand({ flags: { since: SINCE }, session: SESSION, stateDir: hub, project, out, say: (_o, t) => out(t), waitImpl })
    assert.strictEqual(code, 0)
    assert.match(text, /a review verdict for feat-new arrived/)
    assert.match(text, /pick it up: skitterspec spec-env review feat-new --claim-since /)
  } finally {
    c1()
    c2()
  }
})

test('STAYS SILENT: a spec named with --spec is the only one listened for, wherever the session moves', async () => {
  const { dir: hub, cleanup: c1 } = scratch()
  const { dir: project, cleanup: c2 } = scratch()
  try {
    binding.bind(hub, { session: SESSION, project, spec: 'feat-new' })
    verdictFor(project, 'feat-new', at(60), '111111')
    const r = await agentWaitCommand({ flags: { since: SINCE, spec: 'feat-old', timeout: '0', json: true }, session: SESSION, stateDir: hub, project, out: () => {}, say: () => {} })
    assert.strictEqual(r, 1, 'a verdict for another spec is not this wait’s')
  } finally {
    c1()
    c2()
  }
})

test('STAYS SILENT: a session that unbinds mid-wait is woken by nothing but a message', async () => {
  const { dir: hub, cleanup: c1 } = scratch()
  const { dir: project, cleanup: c2 } = scratch()
  try {
    binding.bind(hub, { session: SESSION, project, spec: 'feat-old' })
    const waitImpl = waitWith([
      () => binding.unbind(hub, { session: SESSION }),
      () => verdictFor(project, 'feat-old', at(60), '222222'),
    ])
    const r = await agentWaitCommand({ flags: { since: SINCE, timeout: '0', json: true }, session: SESSION, stateDir: hub, project, out: () => {}, say: () => {}, waitImpl })
    assert.strictEqual(r, 1)
  } finally {
    c1()
    c2()
  }
})

/* ---- an unknown verb is a failure ---------------------------------------- */

// Run from this repo, which has isolation configured: without it every verb
// answers "isolation not enabled" before the verb is looked at.
const cli = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: path.join(__dirname, '..', '..', '..') })

test('an unknown spec-env verb exits non-zero, names the verb, and prints the usage', () => {
  const r = cli('spec-env', 'selfchekc', 'feat-x')
  assert.strictEqual(r.status, 1)
  assert.match(r.stderr, /spec-env: unknown verb "selfchekc"/)
  assert.match(r.stdout + r.stderr, /Usage: skitterspec spec-env </)
})

test('STAYS SILENT: bare spec-env, help and --help exit 0 and accuse nothing', () => {
  for (const a of [['spec-env'], ['spec-env', 'help']]) {
    const r = cli(...a)
    assert.strictEqual(r.status, 0, a.join(' '))
    assert.match(r.stdout, /Usage: skitterspec spec-env </)
    assert.doesNotMatch(r.stderr, /unknown verb/)
  }
  // `--help` anywhere is the top-level help, which lists the same verbs.
  const h = cli('spec-env', '--help')
  assert.strictEqual(h.status, 0)
  assert.doesNotMatch(h.stderr, /unknown verb/)
})

/* ---- the final page offers what this repo can do ------------------------- */

test('the final page drops Open PR when the render says the repo does not land by PR', () => {
  assert.match(PAGE, /data\.land && data\.land !== 'pr'/)
  assert.match(PAGE, /OFFERS\.final = OFFERS\.final\.filter\(/)
  // Absent stays the full set: a page rendered before the key existed, and a
  // render that could not tell, keep every exit.
  assert.match(PAGE, /final: \['complete', 'push', 'pr', 'changes', 'discuss'\]/)
})
