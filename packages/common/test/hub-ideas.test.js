'use strict'

// feat-hub-followups phase 5: a project's ideas on the hub, and Spec it on a
// paired device, which names the spec, provisions its worktree first and
// starts a hosted /spec there so the grill reaches that spec's page.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const verbs = require('../src/host/verbs.js')
const { createHost } = require('../src/host/server.js')
const { ideasHtml } = require('../src/hub/page.js')
const { createHubServer, startHubServer, hubRenderer } = require('../src/hub/server.js')

test('verbs: spec takes a file-kept idea or a tracker-kept one, nothing else', () => {
  assert.strictEqual(verbs.parseRun('idea:k9', 'spec').ok, true)
  assert.strictEqual(verbs.parseRun('#487', 'spec').ok, true)
  assert.strictEqual(verbs.parseRun('#', 'spec').ok, false)
  assert.strictEqual(verbs.parseRun('#4 and push', 'spec').ok, false)
  assert.strictEqual(verbs.parseRun('feat-x', 'spec').ok, false)
})

test('verbs: an idea is named from its title, and the prompt names the spec', () => {
  assert.strictEqual(verbs.specNameFor('Hosted hub relay: reach the hub from anywhere', '#487'), 'feat-hosted-hub-relay-reach-the')
  assert.strictEqual(verbs.specNameFor('!!!', 'a1'), 'feat-idea-a1')
  assert.ok(verbs.SPEC_NAME.test(verbs.specNameFor('Full reject loop for autonomous runs', '#427')))
  assert.match(verbs.ideaPrompt('#427', 'feat-full-reject-loop-for-autonomous'), /^\/spec #427 — write it as feat-full-reject-loop-for-autonomous\. /)
})

const PLAN = 'spec-env up: feat-full-reject-loop-for-autonomous (plan — nothing created yet)\n\n  to provision, run:\n    git worktree add /wt/full-reject -b feat/full-reject-loop-for-autonomous main\n'

async function daemon({ plan = PLAN, ideas = [{ identifier: '#427', title: 'Full reject loop for autonomous runs' }], taken = [] } = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-idea-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: '/p', control: 'c0ntrol', engine: '/e.js' }))
  const calls = []
  const gits = []
  const started = []
  const exec = async (args) => {
    calls.push(args.join(' '))
    if (args[0] === 'idea') return { stdout: JSON.stringify({ store: 'github', ideas }) }
    if (args[1] === 'resolve') return { stdout: JSON.stringify(taken.includes(args[2]) ? { ok: true, spec: args[2] } : { ok: false, reason: 'none' }) }
    if (args[1] === 'up') return { stdout: plan }
    return { stdout: '{}' }
  }
  const host = createHost(stateDir, {
    exec,
    gitImpl: async (args) => (gits.push(args), { ok: true }),
    runSessionImpl: (o) => (started.push(o), new Promise(() => {})),
  })
  const server = http.createServer(host.handler)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  const run = (body) => fetch(`http://127.0.0.1:${port}/run`, { method: 'POST', headers: { 'x-skitterspec-host': 'c0ntrol', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { calls, gits, started, run, close: () => (server.close(), fs.rmSync(stateDir, { recursive: true, force: true })) }
}

test('host: Spec it provisions the spec\'s worktree before the session starts, and keeps the session under the spec', async () => {
  const d = await daemon({ taken: ['feat-full-reject-loop-for-autonomous'] })
  try {
    const r = await d.run({ target: '#427', verb: 'spec' })
    assert.strictEqual(r.status, 202)
    const body = await r.json()
    assert.strictEqual(body.target, 'feat-full-reject-loop-for-autonomous-2', 'a taken name moves on to the next')
    const up = d.calls.indexOf('spec-env up feat-full-reject-loop-for-autonomous-2 --docs')
    assert.ok(up >= 0, 'provisioned with --docs')
    assert.deepStrictEqual(d.gits[0], ['worktree', 'add', '/wt/full-reject', '-b', 'feat/full-reject-loop-for-autonomous', 'main'])
    assert.strictEqual(d.started.length, 1)
    assert.strictEqual(d.started[0].cwd, '/wt/full-reject', 'the session stands in the new worktree')
    assert.strictEqual(d.started[0].spec, 'feat-full-reject-loop-for-autonomous-2')
    assert.strictEqual(d.started[0].approveConfig.spec, 'feat-full-reject-loop-for-autonomous-2', 'its questions go to that spec\'s page')
    assert.strictEqual(d.started[0].prompt, verbs.ideaPrompt('#427', 'feat-full-reject-loop-for-autonomous-2'))
  } finally {
    d.close()
  }
})

test('host: an idea that is not waiting, or a plan it cannot read, starts nothing', async () => {
  const gone = await daemon({ ideas: [] })
  try {
    assert.strictEqual((await gone.run({ target: '#427', verb: 'spec' })).status, 404)
    assert.strictEqual(gone.started.length, 0)
    assert.strictEqual(gone.gits.length, 0)
  } finally {
    gone.close()
  }
  const odd = await daemon({ plan: 'to provision, run:\n    git worktree add "/a b/c" -b x main\n' })
  try {
    const r = await odd.run({ target: '#427', verb: 'spec' })
    assert.strictEqual(r.status, 409)
    assert.match((await r.json()).error, /could not read the provisioning plan/)
    assert.strictEqual(odd.gits.length, 0)
    assert.strictEqual(odd.started.length, 0)
  } finally {
    odd.close()
  }
})

test('page: ideas with Spec it where there is an action, and the bare list where there is none', () => {
  const read = { ideas: [{ identifier: '#427', title: 'Full reject loop', url: 'https://example.invalid/427' }, { id: 'k9', title: 'A file idea' }] }
  const paired = ideasHtml(read, '/_drive/alpha')
  assert.match(paired, /<h3 style="font-weight:500">Ideas <span class="mu">2<\/span><\/h3>/)
  assert.match(paired, /<form method="post" action="\/_drive\/alpha"[^>]*><input type="hidden" name="target" value="#427"><input type="hidden" name="verb" value="spec"><button class="b" type="submit">Spec it<\/button>/)
  assert.match(paired, /name="target" value="idea:k9"/)
  const not = ideasHtml(read, null)
  assert.doesNotMatch(not, /Spec it/)
  assert.doesNotMatch(not, /pair/i, 'no "pair this device" line: whoever sees the page is in')
  assert.match(not, /Full reject loop/)
})

test('stays silent: no ideas draws nothing, and an unreadable list says cannot tell, never none', () => {
  assert.strictEqual(ideasHtml({ ideas: [] }, '/h/_drive/alpha'), '')
  assert.strictEqual(ideasHtml(null, null), '')
  assert.match(ideasHtml({ why: 'offline' }, null), /Cannot tell: offline/)
})

test('hub: each project\'s section lists its ideas, read from that project', async () => {
  const BOARD = { ok: true, data: { groups: { needsYou: [], running: [{ project: 'alpha', repo: '/repo/alpha', spec: 'feat-x', verb: 'build', text: 'x', sentence: 'x' }], parked: [], done: [], backlog: [] }, cannotTell: [] } }
  const asked = []
  const run = async (args, opts = {}) => {
    if (args[0] === 'idea') {
      asked.push(opts.cwd)
      return { ok: true, data: { ideas: [{ identifier: '#9', title: 'Nine' }] } }
    }
    return BOARD
  }
  const HUB = 'c'.repeat(32) // a made-up hub path segment
  const server = createHubServer({ render: hubRenderer({ run }) })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    // Each project's ideas are on Waiting now (feat-hub-control-surface).
    const html = await (await fetch(`http://127.0.0.1:${port}/waiting`)).text()
    // Waiting's Ideas column (phase 5), each idea naming its project.
    const ideas = /<section class="col stack g8" aria-label="Ideas">(.*?)<\/section>/s.exec(html)[1]
    assert.match(ideas, /Ideas · 1/)
    assert.match(ideas, /<span>Nine<\/span><div class="f fw"><span class="chip">alpha<\/span><span class="cap mu mono">#9<\/span>/)
    assert.deepStrictEqual(asked, ['/repo/alpha'])
  } finally {
    server.close()
  }
})

test('page: a spec Spec it just started, not yet on the board, opens as Starting rather than another row', () => {
  const { renderHubPage } = require('../src/hub/page.js')
  const { buildModel } = require('../src/hub/data.js')
  const m = buildModel({ board: { ok: true, data: { groups: { needsYou: [{ project: 'alpha', repo: null, spec: 'feat-other', verb: 'verdict', type: 'review', text: 'x', sentence: 'x' }], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } } })
  const html = renderHubPage(m, { row: 'alpha/feat-new', started: true })
  assert.match(html, /<main class="app nv open"/)
  assert.match(html, /<h1>feat-new<\/h1>/)
  assert.match(html, /<h2>Starting<\/h2>/)
  assert.match(html, /href="\.\/\?row=alpha%2Ffeat-new&amp;started=1">Check again/)
  const plain = renderHubPage(m, { view: 'now', row: 'alpha/feat-new' })
  assert.doesNotMatch(plain, /Starting/, 'without started, an unknown row still shows the first')
})

test('board: a spec still being written, with a question open, needs you; with none it stays as it was', () => {
  const { execFileSync } = require('node:child_process')
  const { makeRepo, repoFor } = require('./helpers/repo.js')
  const BIN = path.join(__dirname, '..', 'bin', 'skitterspec.js')
  const dir = makeRepo({ name: 'skitterspec-writing-', prefix: '', config: { baseBranch: 'main' } }).dir
  const q = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'writing-q-')), 'q.json')
  try {
    const plan = execFileSync('node', [BIN, 'spec-env', 'up', 'feat-new-idea', '--docs'], { cwd: dir }).toString()
    const m = /git worktree add (\S+) -b (\S+) (\S+)/.exec(plan)
    execFileSync('git', ['-C', dir, 'worktree', 'add', m[1], '-b', m[2], m[3]], { stdio: 'ignore' })
    const board = () => JSON.parse(execFileSync('node', [BIN, 'status', '--board', '--here', '--json', '--dir', dir]).toString())
    const rowOf = (b) => Object.entries(b.groups).flatMap(([g, l]) => l.map((r) => ({ g, ...r }))).find((r) => r.spec === 'feat-new-idea')
    const before = rowOf(board())
    assert.ok(before, 'the spec being written is on the board')
    assert.notStrictEqual(before.g, 'needsYou', 'no question, so it does not need you')
    fs.writeFileSync(q, JSON.stringify({ text: 'Which way?', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }))
    execFileSync('node', [BIN, 'spec-env', 'ask', 'feat-new-idea', '--file', q, '--json'], { cwd: m[1], stdio: 'ignore' })
    const after = rowOf(board())
    assert.strictEqual(after.g, 'needsYou')
    assert.strictEqual(after.verb, 'answer')
    assert.strictEqual(after.questions[0].text, 'Which way?')
  } finally {
    repoFor(dir).cleanup()
    fs.rmSync(path.dirname(q), { recursive: true, force: true })
  }
})
