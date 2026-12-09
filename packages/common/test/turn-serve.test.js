'use strict'

/**
 * The turn on the review server (feat-turn-engine phase 1): served read-only
 * as JSON, and the order rule on every answer route a page or the hub uses.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: checking only the refusal.
 * The stays-silent pairs carry as much weight: the current item lands, an
 * answer typed in the tab always lands, and a spec with no turn behaves
 * exactly as before. Timestamps are computed.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const turn = require('../src/env/turn.js')
const ask = require('../src/env/ask.js')
const { serverHooks, createReviewServer, startReviewServer, routeFor } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { reviewOutPath } = require('../src/env/review.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()
const KEY = 'tok123'

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

const PHASE = '# Phase 2 — Domain 🔄\n\n> **Status:** In progress\n\n## Tasks\n\n- [x] Build\n\n## Manual steps\n\n- [ ] Check the API\n\n- [ ] Look at the badge\n'

function served() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-turnsrv-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  w('specs/.core/env.config.json', JSON.stringify({ baseBranch: 'main', branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }))
  w('.gitignore', '/.spec-env/\n')
  w('specs/in-progress/feat-alpha/00-overview.md', '# feat-alpha\n')
  w('specs/in-progress/feat-alpha/02-domain.md', PHASE)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  const out = reviewOutPath(dir, 'feat-alpha', null)
  // Two questions asked, as `spec-env ask` would.
  let store = ask.emptyQuestions('feat-alpha')
  for (const text of ['Which group?', 'Which region?']) store = ask.addQuestion(store, { text, options: [{ value: 'a', label: 'A' }], free: false }, { at: iso(-60000) }).store
  ask.writeQuestions(out, store)
  return {
    dir,
    out,
    post(items) {
      const v = turn.validateTurn({ message: 'I need three things.', items })
      assert.ok(v.ok, v.reason)
      const ctx = turn.turnContext(out, 'feat-alpha', path.join(wt, 'specs/in-progress/feat-alpha'))
      turn.writeTurn(out, turn.deriveTurn(v.turn, turn.readTurn(out, 'feat-alpha').store, ctx, { at: iso(), spec: 'feat-alpha' }))
    },
    cleanup() {
      try {
        git(dir, 'worktree', 'prune')
      } catch {}
      fs.rmSync(dir, { recursive: true, force: true })
      fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
    },
  }
}

async function serve(dir) {
  const { config } = loadEnvConfig(dir)
  const server = createReviewServer({ ...serverHooks(dir, config), token: KEY })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { base: `http://127.0.0.1:${addr.port}/${KEY}/`, close: () => new Promise((r) => server.close(r)) }
}

const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

const ITEMS = [
  { type: 'question', title: 'Which group?', ref: { question: 'q1' } },
  { type: 'steps', title: 'Check the API', ref: { phase: 2, step: 1 } },
  { type: 'question', title: 'Which region?', ref: { question: 'q2' } },
  { type: 'review', title: 'Phase 2', ref: { phases: [2] } },
]

test('route: <spec>/turn is its own read', () => {
  assert.deepStrictEqual(routeFor(`/${KEY}/feat-alpha/turn`, { token: KEY }), { kind: 'turn', spec: 'feat-alpha' })
})

test('served: the turn reads as JSON; no turn reads as null; a POST to it is not a route', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    assert.deepStrictEqual(await (await fetch(srv.base + 'feat-alpha/turn')).json(), { turn: null })
    s.post(ITEMS)
    const got = (await (await fetch(srv.base + 'feat-alpha/turn')).json()).turn
    assert.deepStrictEqual(got.items.map((i) => i.state), ['current', 'later', 'later', 'later'])
    assert.strictEqual((await fetch(srv.base + 'feat-alpha/turn', json({}))).status, 404)
    assert.strictEqual((await fetch(srv.base + 'feat-nobody/turn')).status, 404)
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('served: only the current item lands from a page; later ones are refused on every route and write nothing', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    s.post(ITEMS)
    const later = await fetch(srv.base + 'feat-alpha/answer', json({ id: 'q2', option: 'a' }))
    assert.strictEqual(later.status, 422)
    assert.match(await later.text(), /Which region\?.*Which group\?/)
    const step = await fetch(srv.base + 'feat-alpha/step', json({ phase: 2, step: 1, kind: 'done' }))
    assert.strictEqual(step.status, 422)
    const review = await fetch(srv.base + 'feat-alpha', json({ version: 1, spec: 'feat-alpha', verdict: 'commit', accepted: [], unaccepted: [], comments: [] }))
    assert.strictEqual(review.status, 422)
    assert.match(await review.text(), /not yet/)
    assert.strictEqual(ask.readQuestions(s.out, 'feat-alpha').store.questions[1].answer, null, 'the refused answer was not stored')

    const now = await fetch(srv.base + 'feat-alpha/answer', json({ id: 'q1', option: 'a' }))
    assert.strictEqual(now.status, 200, await now.clone().text())
    // Answered but not yet taken: nothing else opens until the agent posts again.
    assert.strictEqual((await fetch(srv.base + 'feat-alpha/step', json({ phase: 2, step: 1, kind: 'done' }))).status, 422)
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('stays silent: no turn posted, an unmentioned step, and a corrupt turn change nothing', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    assert.strictEqual((await fetch(srv.base + 'feat-alpha/answer', json({ id: 'q2', option: 'a' }))).status, 200, 'no turn: today\'s behaviour')
    s.post([{ type: 'steps', title: 'Check the API', ref: { phase: 2, step: 1 } }])
    assert.strictEqual((await fetch(srv.base + 'feat-alpha/step', json({ phase: 2, step: 2, kind: 'done' }))).status, 200, 'a step the turn does not hold')
    fs.writeFileSync(turn.turnPath(s.out), '{')
    assert.strictEqual((await fetch(srv.base + 'feat-alpha/step', json({ phase: 2, step: 1, kind: 'done' }))).status, 200, 'a turn nobody can read refuses nothing')
    assert.strictEqual((await fetch(srv.base + 'feat-alpha/turn')).status, 422)
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('the tab always lands: the engine call ask answer uses knows nothing of turns', () => {
  const s = served()
  try {
    s.post(ITEMS)
    const read = ask.readQuestions(s.out, 'feat-alpha')
    assert.strictEqual(ask.answerQuestion(read.store, { id: 'q2', option: 'a', at: iso(), via: 'tab' }).ok, true)
  } finally {
    s.cleanup()
  }
})
