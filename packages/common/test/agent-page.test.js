'use strict'

// feat-agent-feed phase 1: one page per agent. The header says who it is and
// what it is on; the body is working, its needs answered in place, or gone.
// Needs are read from the project's stores and answers go back into them
// through the project's own routes.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ap = require('../src/hub/agentpage.js')
const needsMod = require('../src/env/needs.js')
const ask = require('../src/env/ask.js')
const steps = require('../src/env/steps.js')
const review = require('../src/env/review.js')
const { serverHooks, createReviewServer, startReviewServer } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { createForwarder } = require('../src/hub/forward.js')
const { routeFor, createHubServer, startHubServer } = require('../src/hub/server.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()

// ── fixtures ────────────────────────────────────────────────────────────────

const STEPS_PHASE = `# Phase 1 — Build it 🔄

> **Status:** In progress

## Tasks

- [x] Build it

## Manual steps

- [ ] Check the API is up
  - Where: any terminal

  \`\`\`sh
  curl -s https://x.example/health
  \`\`\`

- [ ] Restart the worker

  \`\`\`sh
  systemctl restart worker
  \`\`\`
`

const LATER_PHASE = `# Phase 2 — Later ⬜

> **Status:** Not started

## Tasks

- [ ] More

## Manual steps

- [ ] A later step
`

const agent = (over = {}) => ({
  name: 'SKS 2',
  session: 'sess-123',
  state: 'working',
  at: iso(-12000),
  ageMs: 12000,
  spec: 'feat-alpha',
  tool: { name: 'Edit', target: '/repo/packages/common/src/hub/page.js' },
  context: { pct: 42 },
  machine: { id: 'm-1', label: 'studio' },
  cwd: '/repo-wt/alpha',
  ...over,
})

const question = (id, text, at) => ({ kind: 'question', id: `q:${id}`, since: at, question: { id, text, options: [{ value: 'a', label: 'A' }], free: true, askedAt: at } })

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

/** A project with one spec in a worktree, two open questions, open steps and an armed gate. */
function project() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-agent-')))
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
  w('specs/in-progress/feat-alpha/01-build.md', STEPS_PHASE)
  w('specs/in-progress/feat-alpha/02-later.md', LATER_PHASE)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  const out = review.reviewOutPath(dir, 'feat-alpha', null)
  let qs = ask.emptyQuestions('feat-alpha')
  qs = ask.addQuestion(qs, { text: 'Which group?', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], free: false }, { at: iso(-60000) }).store
  qs = ask.addQuestion(qs, { text: 'Which region?', options: [{ value: 'eu', label: 'EU' }], free: true }, { at: iso(-50000) }).store
  ask.writeQuestions(out, qs)
  review.writeGate(out, review.armGate(review.emptyGate('feat-alpha'), { at: iso(-30000), phase: 1 }))
  review.writeRenderRecord(out, { spec: 'feat-alpha', buttons: 'committing', at: iso(-30000), totals: { files: 4, additions: 120, deletions: 9 } })
  const { config } = loadEnvConfig(dir)
  return {
    dir,
    out,
    config,
    spec: { folder: 'feat-alpha', path: path.join(wt, 'specs', 'in-progress', 'feat-alpha') },
    cleanup() {
      try {
        git(dir, 'worktree', 'prune')
      } catch {}
      fs.rmSync(dir, { recursive: true, force: true })
      fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
    },
  }
}

async function serve(dir, config) {
  const server = createReviewServer({ ...serverHooks(dir, config), token: 'tok123' })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { srv: { port: addr.port, token: 'tok123' }, close: () => new Promise((r) => server.close(r)) }
}

const senderFor = (dir, srv) => {
  const repoOf = async () => dir
  const serverFor = () => srv
  return ap.createNeedSender({ repoOf, serverFor, forward: createForwarder({ repoOf, serverFor }) })
}

// ── reading the needs ───────────────────────────────────────────────────────

test('needs: each kind is read from its store, oldest first', () => {
  const p = project()
  try {
    const got = needsMod.readNeeds(p.dir, p.config, p.spec)
    assert.deepStrictEqual(got.unreadable, [])
    assert.deepStrictEqual(
      got.needs.map((n) => n.id),
      ['q:q1', 'q:q2', 'review', 'step:1.1', 'step:1.2'],
    )
    const r = got.needs.find((n) => n.kind === 'review')
    assert.strictEqual(r.phase, 1)
    assert.deepStrictEqual(r.totals, { files: 4, additions: 120, deletions: 9 })
    assert.deepStrictEqual(got.phase, { n: 1, title: 'Build it' })
  } finally {
    p.cleanup()
  }
})

test('needs: a later phase\'s steps are not owed yet', () => {
  const p = project()
  try {
    const got = needsMod.readNeeds(p.dir, p.config, p.spec)
    assert.ok(!got.needs.some((n) => n.kind === 'step' && n.phase.n === 2))
  } finally {
    p.cleanup()
  }
})

test('needs: a store that will not parse is cannot-tell, never "nothing needed"', () => {
  const p = project()
  try {
    fs.writeFileSync(ask.questionsPath(p.out), 'not json')
    const got = needsMod.readNeeds(p.dir, p.config, p.spec)
    assert.deepStrictEqual(got.unreadable, ['questions'])
    assert.ok(!got.needs.some((n) => n.kind === 'question'))
  } finally {
    p.cleanup()
  }
})

test('needs: a healthy spec with nothing open says nothing (stays silent)', () => {
  const got = needsMod.needsOf({ spec: 'feat-x', questions: { store: { questions: [] }, corrupt: false }, gate: { state: 'clear', gate: {} }, guide: [], steps: { store: { entries: [] }, corrupt: false } })
  assert.deepStrictEqual(got, { spec: 'feat-x', needs: [], unreadable: [] })
})

// ── the page ────────────────────────────────────────────────────────────────

test('header: project, spec link, phase, state, context, session and machine', () => {
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent(), needs: { ok: true, needs: [], unreadable: [] }, phase: { n: 3, title: 'Auth' }, specHref: '../../p/proj/feat-alpha' })
  assert.match(html, /<p class="small muted">proj<\/p>/)
  assert.match(html, /<a class="mono" href="\.\.\/\.\.\/p\/proj\/feat-alpha" data-spec-link>feat-alpha<\/a>/)
  assert.match(html, /Phase 3: Auth/)
  assert.match(html, />Working /)
  assert.match(html, /42% context/)
  assert.match(html, /sess-123/)
  assert.match(html, /studio/)
})

test('working: the activity line is the last tool and target, with its age', () => {
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent(), needs: { ok: true, needs: [], unreadable: [] } })
  assert.match(html, /data-live="working"/)
  assert.match(html, /Edit hub\/page\.js · 12s ago/)
  assert.doesNotMatch(html, /data-live="need:/)
})

test('each need kind renders, oldest first, each in its own live section', () => {
  const p = project()
  try {
    const needs = needsMod.readNeeds(p.dir, p.config, p.spec)
    const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'waiting' }), needs: { ok: true, ...needs }, action: './SKS%202', diffHref: '../../p/proj/feat-alpha?tab=review', passId: 'hub-1' })
    const ids = [...html.matchAll(/data-live="need:([^"]+)"/g)].map((m) => m[1])
    assert.deepStrictEqual(ids, ['q:q1', 'q:q2', 'review', 'step:1.1', 'step:1.2'])
    assert.match(html, /It needs 5 things from you, oldest first/)
    // The review: counts, both committing verdicts, and the diff.
    assert.match(html, /4 files, \+120 −9/)
    assert.match(html, /name="verdict" value="commit"/)
    assert.match(html, /name="verdict" value="commit-continue"/)
    assert.match(html, />Open the diff</)
  } finally {
    p.cleanup()
  }
})

test('steps: every open step is drawn whole, nothing behind "tap to open"', () => {
  const p = project()
  try {
    const needs = needsMod.readNeeds(p.dir, p.config, p.spec)
    const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'waiting' }), needs: { ok: true, ...needs }, action: './x' })
    assert.ok(html.includes('curl -s https://x.example/health'), 'step 1 script is on the page')
    assert.ok(html.includes('systemctl restart worker'), 'step 2 script is on the page')
    assert.match(html, /<dt>Where<\/dt><dd>any terminal<\/dd>/)
    assert.doesNotMatch(html, /tap to open/)
    assert.doesNotMatch(html, /<details class="again"/)
  } finally {
    p.cleanup()
  }
})

test('steps: every open step offers Done and "Didn\'t work" with a box', () => {
  const p = project()
  try {
    const needs = needsMod.readNeeds(p.dir, p.config, p.spec)
    const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'waiting' }), needs: { ok: true, ...needs }, action: './x' })
    for (const id of ['step:1.1', 'step:1.2']) {
      const at = html.indexOf(`data-live="need:${id}"`)
      const section = html.slice(at, html.indexOf('</section>', html.indexOf('<details class="wrong"', at)))
      assert.match(section, /name="kind" value="done"/, `${id} has Done`)
      assert.match(section, />Didn’t work</, `${id} has Didn't work`)
      assert.match(section, /name="kind" value="problem"/)
      assert.match(section, /<textarea[^>]*name="text"/)
    }
  } finally {
    p.cleanup()
  }
})

test('steps: a step pressed Done collapses to its title', () => {
  const need = { kind: 'step', id: 'step:1.1', since: null, phase: { n: 1, title: 'T' }, step: { n: 1, text: 'Check the API', scripts: [{ lang: 'sh', body: 'curl x', result: null }] }, proof: null, entries: [{ kind: 'done' }], done: true }
  const html = ap.needsHtml([need], { action: './x', now: new Date() })
  assert.match(html, /chip done">Done/)
  assert.match(html, /Check the API/)
  assert.doesNotMatch(html, /curl x/)
})

test('copy: the button is drawn visible on an http page, and both routes are wired', () => {
  const p = project()
  try {
    const needs = needsMod.readNeeds(p.dir, p.config, p.spec)
    const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'waiting' }), needs: { ok: true, ...needs }, action: './x' })
    // Never hidden: plain http on the LAN or the tailnet must still copy.
    assert.match(html, /data-copy>Copy</)
    assert.doesNotMatch(html, /data-copy hidden/)
    assert.match(ap.AGENT_COPY_JS, /navigator\.clipboard && window\.isSecureContext/)
    assert.match(ap.AGENT_COPY_JS, /execCommand\('copy'\)/)
    // A failed copy selects the script and says so; it never says Copied.
    assert.match(ap.AGENT_COPY_JS, /var failed = function \(\) \{ select\(pre\); said\('Copy failed/)
    assert.ok(html.includes(ap.AGENT_COPY_JS))
  } finally {
    p.cleanup()
  }
})

test('gone: says so with the resume command, and never draws its last state as current', () => {
  const needs = { ok: true, needs: [question('q1', 'Stale question?', iso(-90000))], unreadable: [] }
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'gone', at: '2026-12-10T08:37:00.000Z', ageMs: 9e6 }), needs })
  assert.match(html, /This agent is gone/)
  assert.match(html, /\/spec-resume feat-alpha/)
  assert.match(html, /claude --resume sess-123/)
  assert.doesNotMatch(html, /Stale question\?/)
  assert.doesNotMatch(html, /data-live="working"/)
  assert.doesNotMatch(html, /Edit hub\/page\.js/)
  assert.doesNotMatch(html, />Working /)
})

test('needs that could not be read say cannot tell, never "nothing waiting"', () => {
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'waiting' }), needs: { ok: false, why: 'the engine exited 1' } })
  assert.match(html, /Cannot tell what it needs/)
  assert.doesNotMatch(html, /Nothing waiting on you/)
})

test('an unknown agent says so, and the page still renders', () => {
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 9', agent: null })
  assert.match(html, /No agent by that name/)
})

test('findAgent: by name and project, the live session ahead of a gone one', () => {
  const row = { project: 'proj', repo: '/repo', spec: 'feat-alpha' }
  const model = {
    groups: { running: [row] },
    agents: [agent({ session: 'old', state: 'gone', ageMs: 5000, row }), agent({ session: 'new', state: 'working', ageMs: 9000, row }), agent({ session: 'other', name: 'SKS 2', row: { project: 'elsewhere' } })],
  }
  assert.strictEqual(ap.findAgent(model, 'proj', 'SKS 2').session, 'new')
  assert.strictEqual(ap.findAgent(model, 'proj', 'SKS 7'), null)
})

// ── the route ───────────────────────────────────────────────────────────────

test('route: GET reads the page, POST answers, anything else is refused', () => {
  const T = 'a'.repeat(32)
  assert.deepStrictEqual(routeFor(`/${T}/agent/proj/SKS%202`, { token: T }), { kind: 'agent', project: 'proj', name: 'SKS 2', sent: false })
  assert.strictEqual(routeFor(`/${T}/agent/proj/SKS%202?sent=1`, { token: T }).sent, true)
  assert.strictEqual(routeFor(`/${T}/agent/proj/SKS%202`, { token: T, method: 'POST' }).kind, 'agent-send')
  assert.strictEqual(routeFor(`/${T}/agent/proj/SKS%202`, { token: T, method: 'DELETE' }).kind, 'method')
  assert.strictEqual(routeFor('/nope/agent/proj/SKS%202', { token: T }).kind, 'notfound')
})

test('route: the hub serves the page and sends an answer back to it', async () => {
  const T = 'b'.repeat(32)
  const sent = []
  const server = createHubServer({
    token: T,
    agent: {
      page: async ({ project, name, sent: s }) => `<p>${project}/${name}/${s}</p>`,
      send: async (x) => {
        sent.push({ ...x, form: Object.fromEntries(x.form) })
        return { ok: true }
      },
    },
    addressOf: () => '127.0.0.1',
  })
  const addr = await startHubServer(server, { port: 0, host: '127.0.0.1' })
  try {
    const base = `http://127.0.0.1:${addr.port}/${T}/agent/proj/SKS%202`
    const page = await (await fetch(base)).text()
    assert.strictEqual(page, '<p>proj/SKS 2/false</p>')
    const res = await fetch(base, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'need=step&phase=1&step=1&kind=done' })
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.headers.get('location'), `/${T}/agent/proj/SKS%202?sent=1`)
    assert.deepStrictEqual(sent, [{ project: 'proj', name: 'SKS 2', form: { need: 'step', phase: '1', step: '1', kind: 'done' } }])
  } finally {
    await new Promise((r) => server.close(r))
  }
})

// ── answering reaches the same stores the spec page uses ───────────────────

test('requestFor: each need becomes the request its own route takes', () => {
  const q = ap.requestFor('feat-alpha', new URLSearchParams('need=question&option.q1=a&text.q1='))
  assert.deepStrictEqual(q, { path: ['feat-alpha', 'answer'], body: { answers: [{ id: 'q1', option: 'a', text: null }] } })
  const s = ap.requestFor('feat-alpha', new URLSearchParams('need=step&phase=1&step=2&script=0&kind=problem&reason=error&text=boom&evil=1'))
  assert.deepStrictEqual(s, { path: ['feat-alpha', 'step'], body: { phase: '1', step: '2', script: '0', kind: 'problem', reason: 'error', text: 'boom' } })
  const r = ap.requestFor('feat-alpha', new URLSearchParams('need=review&verdict=commit&phase=1&passId=hub-1'))
  assert.deepStrictEqual(r.path, ['feat-alpha'])
  assert.strictEqual(r.body.verdict, 'commit')
  assert.strictEqual(r.body.phase, 1)
  assert.ok(ap.requestFor('feat-alpha', new URLSearchParams('need=review&verdict=changes')).error)
  assert.ok(ap.requestFor('feat-alpha', new URLSearchParams('need=question')).error)
})

test('a question answered here lands in the question store, and leaves the other open', async () => {
  const p = project()
  const s = await serve(p.dir, p.config)
  try {
    const out = await senderFor(p.dir, s.srv)({ project: 'proj', spec: 'feat-alpha', form: new URLSearchParams('need=question&option.q1=b') })
    assert.strictEqual(out.ok, true, out.why)
    const store = ask.readQuestions(p.out, 'feat-alpha').store
    assert.strictEqual(store.questions.find((q) => q.id === 'q1').answer.option, 'b')
    assert.ok(!store.questions.find((q) => q.id === 'q2').answer)
    const left = needsMod.readNeeds(p.dir, p.config, p.spec).needs.map((n) => n.id)
    assert.ok(!left.includes('q:q1'))
    assert.ok(left.includes('q:q2') && left.includes('review') && left.includes('step:1.1'))
  } finally {
    await s.close()
    p.cleanup()
  }
})

test('a step pressed Done, and one reported as not working, land in the steps store', async () => {
  const p = project()
  const s = await serve(p.dir, p.config)
  try {
    const send = senderFor(p.dir, s.srv)
    assert.strictEqual((await send({ project: 'proj', spec: 'feat-alpha', form: new URLSearchParams('need=step&phase=1&step=1&kind=done') })).ok, true)
    const bad = await send({ project: 'proj', spec: 'feat-alpha', form: new URLSearchParams('need=step&phase=1&step=2&script=0&kind=problem&reason=error&text=unit+not+found') })
    assert.strictEqual(bad.ok, true, bad.why)
    const entries = steps.readSteps(p.out, 'feat-alpha').store.entries
    assert.ok(entries.some((e) => e.phase === 1 && e.step === 1 && e.kind === 'done'))
    const prob = entries.find((e) => e.step === 2 && e.kind === 'problem')
    assert.strictEqual(prob.text, 'unit not found')
    // Step 1 now reads as done and collapses; step 2 stays open.
    const needs = needsMod.readNeeds(p.dir, p.config, p.spec).needs
    assert.strictEqual(needs.find((n) => n.id === 'step:1.1').done, true)
    assert.strictEqual(needs.find((n) => n.id === 'step:1.2').done, false)
  } finally {
    await s.close()
    p.cleanup()
  }
})

test('a verdict pressed here lands in the pending store as the review page\'s would', async () => {
  const p = project()
  const s = await serve(p.dir, p.config)
  try {
    const out = await senderFor(p.dir, s.srv)({ project: 'proj', spec: 'feat-alpha', form: new URLSearchParams('need=review&verdict=commit&phase=1&passId=hub-abc') })
    assert.strictEqual(out.ok, true, out.why)
    const pending = review.readPending(p.out, 'feat-alpha')
    const passes = JSON.stringify(pending)
    assert.match(passes, /"verdict":\s*"commit"/)
  } finally {
    await s.close()
    p.cleanup()
  }
})

test('a refusal comes back in the project\'s own words, and is never "sent"', async () => {
  const p = project()
  const s = await serve(p.dir, p.config)
  try {
    const out = await senderFor(p.dir, s.srv)({ project: 'proj', spec: 'feat-alpha', form: new URLSearchParams('need=step&phase=1&step=9&kind=done') })
    assert.strictEqual(out.ok, false)
    assert.match(out.why, /no open step 9/)
  } finally {
    await s.close()
    p.cleanup()
  }
})

test('with no review server, nothing is sent and the page says so', async () => {
  const send = ap.createNeedSender({ repoOf: async () => '/repo', serverFor: () => null, forward: async () => assert.fail('nothing may be forwarded') })
  const out = await send({ project: 'proj', spec: 'feat-alpha', form: new URLSearchParams('need=step&phase=1&step=1&kind=done') })
  assert.strictEqual(out.ok, false)
  assert.match(out.why, /not running, so nothing was sent/)
})

test('the needs reader asks the host first, and falls back to the engine', async () => {
  const host = { project: '/repo', port: 1, control: 'c' }
  const viaHost = ap.createNeedsReader({ exec: async () => assert.fail('the engine is not asked when the host answers'), hosts: () => [host], get: async () => ({ needs: [{ id: 'review' }], unreadable: [], phase: { n: 2 } }) })
  assert.deepStrictEqual(await viaHost({ repo: '/repo', spec: 'feat-alpha' }), { ok: true, needs: [{ id: 'review' }], unreadable: [], phase: { n: 2 } })
  const asked = []
  const viaEngine = ap.createNeedsReader({ exec: async (args, opts) => (asked.push([args, opts.cwd]), { ok: true, data: { needs: [], unreadable: [] } }), hosts: () => [] })
  assert.strictEqual((await viaEngine({ repo: '/repo', spec: 'feat-alpha' })).ok, true)
  assert.deepStrictEqual(asked, [[['spec-env', 'needs', 'feat-alpha', '--json'], '/repo']])
  const broken = ap.createNeedsReader({ exec: async () => ({ ok: false, reason: 'skitterspec spec-env needs exited 1' }), hosts: () => [] })
  assert.deepStrictEqual(await broken({ repo: '/repo', spec: 'feat-alpha' }), { ok: false, why: 'skitterspec spec-env needs exited 1' })
})

test('a press sent against other words does not mark a rewritten step done (stays open)', () => {
  const p = project()
  try {
    const out = p.out
    const store = steps.readSteps(out, 'feat-alpha').store
    store.entries = [{ id: 'old1', phase: 1, step: 1, script: 0, kind: 'done', stepText: 'A step that was rewritten away', at: iso(-1000), appliedAt: null }]
    steps.writeSteps(out, store)
    const need = needsMod.readNeeds(p.dir, p.config, p.spec).needs.find((n) => n.id === 'step:1.1')
    assert.strictEqual(need.done, false)
    assert.deepStrictEqual(need.entries, [])
  } finally {
    p.cleanup()
  }
})

test('a press is not swallowed as a repeat of an old press of a rewritten step', () => {
  const guide = [{ n: 2, title: 'T', steps: [{ n: 1, text: 'New words', scripts: [] }], proof: null }]
  const store = { version: 1, spec: 'feat-alpha', entries: [{ id: 'old', phase: 2, step: 1, script: 0, kind: 'done', stepText: 'Old words', at: iso(-1000), appliedAt: null }] }
  const res = steps.addStepEntry(store, guide, { phase: 2, step: 1, kind: 'done' }, { at: iso() })
  assert.strictEqual(res.ok, true)
  assert.notStrictEqual(res.repeat, true)
  assert.strictEqual(res.store.entries.length, 2)
  // The same step pressed twice is still one press.
  const again = steps.addStepEntry(res.store, guide, { phase: 2, step: 1, kind: 'done' }, { at: iso() })
  assert.strictEqual(again.repeat, true)
})

// ── phase 3: feedback, cards, verdict bar ───────────────────────────────────

function phase3Page() {
  const needs = {
    ok: true,
    unreadable: [],
    needs: [
      { kind: 'review', id: 'review', since: iso(-2000), phase: 2, totals: { files: 5, additions: 60, deletions: 79 } },
      { kind: 'step', id: 'step:2.1', since: iso(-2000), phase: { n: 2, title: 'T' }, step: { n: 1, text: 'Run it', scripts: [{ lang: 'sh', body: 'echo hi', result: 'hi' }], wantsResult: false }, proof: null, entries: [], done: false },
      { kind: 'step', id: 'step:2.2', since: iso(-2000), phase: { n: 2, title: 'T' }, step: { n: 2, text: 'Press Commit', where: 'phone', scripts: [], wantsResult: true, result: 'the page says Sent' }, proof: null, entries: [], done: false },
    ],
  }
  return ap.renderAgentPage({ project: 'proj', name: 'SKS 1', agent: agent({ state: 'waiting' }), needs, action: './x', passId: 'hub-1' })
}
const sectionOf = (html, id) => html.slice(html.indexOf(`data-live="need:${id}"`), html.indexOf('</section>', html.indexOf(`data-live="need:${id}"`)))

test('sending: every form on the page shows Sending at once', () => {
  const html = phase3Page()
  const forms = (html.match(/<form\b/g) || []).length
  assert.ok(forms > 0)
  assert.strictEqual((html.match(/<form\b[^>]*data-sending/g) || []).length, forms)
  assert.ok(html.includes(ap.SENDING_JS))
  assert.match(ap.SENDING_JS, /Sending\\u2026/)
  assert.match(ap.SENDING_JS, /classList\.add\('sending'\)/)
})

test('cards: one card per need, its kind, place and since in one header line', () => {
  const html = phase3Page()
  assert.strictEqual((html.match(/class="need card /g) || []).length, 3)
  assert.match(html, /<div class="need-h"><span class="chip needs">Review<\/span><span class="small">Phase 2 · 5 files, \+60 −79<\/span><span class="small muted push">since /)
  assert.match(html, /<div class="need-h"><span class="chip needs">Step<\/span><span class="small">Phase 2, step 2<\/span>/)
})

test('a step with no script offers only Done and Didn\'t work, its good result as text', () => {
  const bare = sectionOf(phase3Page(), 'step:2.2')
  assert.doesNotMatch(bare, /Paste what it printed/)
  assert.doesNotMatch(bare, /Send result/)
  assert.match(bare, /A good result<\/span><div>the page says Sent/)
  assert.match(bare, /name="kind" value="done"/)
  assert.match(bare, />Didn’t work</)
})

test('stays as it was: a step with a script that wants its output keeps the Result box', () => {
  const scripted = sectionOf(phase3Page(), 'step:2.1')
  assert.match(scripted, /Paste what it printed/)
})

test('verdict bar: the review need draws the pinned bar, both verdicts equal', () => {
  const html = phase3Page()
  assert.match(html, /<footer class="vbar" data-live="verdict-bar"/)
  assert.strictEqual((html.match(/<button class="v-commit" type="submit">/g) || []).length, 2)
  assert.match(html, /✓ Commit &amp; Continue/)
  assert.match(html, /\.agent \.vbar \{ position:sticky;bottom:0/)
  // The card itself carries no verdict buttons any more.
  assert.doesNotMatch(sectionOf(html, 'review'), /name="verdict"/)
})

test('verdict bar: stays silent with no review open', () => {
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 1', agent: agent(), needs: { ok: true, needs: [], unreadable: [] } })
  assert.doesNotMatch(html, /class="vbar"/)
})

test('an answer leaves the board cache alone, so the reload after it is not held', async () => {
  const { agentPages } = require('../src/hub/server.js')
  const { buildModel } = require('../src/hub/data.js')
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-ap3-')))
  fs.mkdirSync(path.join(dir, 'agents'))
  fs.writeFileSync(path.join(dir, 'agents', 's.json'), JSON.stringify({ session: 's', name: 'SKS 1', state: 'waiting', at: iso(-1000), cwd: '/repo-wt/alpha', repo: '/repo', spec: 'feat-alpha' }))
  let invalidated = 0
  const row = { project: 'proj', repo: '/repo', spec: 'feat-alpha', worktree: '/repo-wt/alpha', verb: 'build', text: '', sentence: '' }
  const board = { get: async () => ({ value: { ok: true, data: { groups: { running: [row] } } }, at: Date.now() }), invalidate: () => (invalidated += 1) }
  const forward = async () => ({ status: 200, type: 'application/json', body: '{"id":"x"}' })
  try {
    const pages = agentPages({ board, buildModel, reviewServerFor: () => ({ port: 1, token: 't' }), forward, repoOf: async () => '/repo', exec: async () => ({ ok: false }), stateDir: dir, readNeeds: async () => ({ ok: true, needs: [], unreadable: [] }) })
    const out = await pages.send({ project: 'proj', name: 'SKS 1', form: new URLSearchParams('need=step&phase=2&step=1&kind=done') })
    assert.strictEqual(out.ok, true, out.why)
    assert.strictEqual(invalidated, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a spec landed mid-flight is judged against its worktree\'s copy, not the base branch\'s', async () => {
  const p = project()
  // The branch moves on after the land: a phase only its worktree has.
  fs.writeFileSync(path.join(p.spec.path, '03-more.md'), STEPS_PHASE.replace('# Phase 1 — Build it', '# Phase 3 — More').replace('Restart the worker', 'Only on the branch'))
  fs.writeFileSync(path.join(p.spec.path, '01-build.md'), STEPS_PHASE.replace('🔄', '✅').replace('In progress', 'Done').replace(/- \[ \]/g, '- [x]'))
  fs.writeFileSync(path.join(p.spec.path, '02-later.md'), LATER_PHASE.replace('⬜', '✅').replace('Not started', 'Done').replace(/- \[ \]/g, '- [x]'))
  const s = await serve(p.dir, p.config)
  try {
    const out = await senderFor(p.dir, s.srv)({ project: 'proj', spec: 'feat-alpha', form: new URLSearchParams('need=step&phase=3&step=2&kind=done') })
    assert.strictEqual(out.ok, true, out.why)
    const e = steps.readSteps(p.out, 'feat-alpha').store.entries.find((x) => x.phase === 3)
    assert.strictEqual(e.stepText, 'Only on the branch')
  } finally {
    await s.close()
    p.cleanup()
  }
})

test('a receipt sits outside every live section, so the first live read cannot swap it away', () => {
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 1', agent: agent({ state: 'waiting' }), needs: { ok: true, needs: [], unreadable: [] }, receipt: { ok: false, why: 'phase 3 has no open step 99' } })
  const at = html.indexOf('Not sent: phase 3 has no open step 99')
  assert.ok(at > 0)
  assert.ok(at < html.indexOf('data-live="agent-body"'), 'drawn before the live body')
  assert.doesNotMatch(html.slice(html.lastIndexOf('<', at), at), /data-live/)
})

// feat-hub-thread phase 8 (decision 9): the agent page answers through the
// spec's own thread and the one reply box; it keeps no form of its own.
const markup = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script\b[\s\S]*?<\/script>/g, '')
test('thread: with the spec served, its needs are answered in the spec\'s thread, never a second form', () => {
  const p = project()
  try {
    const needs = needsMod.readNeeds(p.dir, p.config, p.spec)
    const html = markup(ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'waiting' }), needs: { ok: true, ...needs }, action: './SKS%202', threadHref: '../../p/proj/feat-alpha?tab=turn&pair="x"', passId: 'hub-1', paired: true, messageAction: './SKS%202/message' }))
    assert.match(html, /<iframe class="thread-frame" src="\.\.\/\.\.\/p\/proj\/feat-alpha\?tab=turn&amp;pair=&quot;x&quot;" title="feat-alpha, its thread"/, 'escaped')
    assert.doesNotMatch(html, /class="vbar"|name="verdict"|>Done<|data-need-id="[^"]+"/, 'no verdict bar, no Done, no need card')
    const forms = html.match(/<form\b/g) || []
    assert.strictEqual(forms.length, 1, 'the one box: a message to the agent')
    assert.match(html, /<form class="rbox q" method="post" action="\.\/SKS%202\/message" data-reply>/)
    assert.match(html, /data-word="Queue">Queue<\/button>/)
    assert.doesNotMatch(html, /data-changes/, 'no changes button on the agent page')
  } finally {
    p.cleanup()
  }
})

test('thread: each message sent here carries its receipt, escaped', () => {
  const msgs = [
    { id: 'm1', at: '2026-12-15T10:00:00Z', text: 'skip <the> docs', deliveredAt: '2026-12-15T10:01:00Z' },
    { id: 'm2', at: '2026-12-15T10:05:00Z', text: 'and this', deliveredAt: null },
  ]
  const html = markup(ap.renderAgentPage({ project: 'proj', name: 'SKS 1', agent: agent(), needs: { ok: true, needs: [], unreadable: [] }, messages: msgs, paired: true, messageAction: './SKS%201/message' }))
  assert.match(html, /skip &lt;the&gt; docs/)
  assert.match(html, /<li class="msg you" data-message-id="m2"><div class="bub"><p class="msg-text">and this<\/p><\/div><div class="rcpt small" role="status" aria-live="polite">.*Queued, not interrupting/)
  assert.match(html, /<li class="msg you" data-message-id="m1">.*Picked up/)
})

test('thread: stays silent: an agent with no spec keeps only a message box', () => {
  const html = markup(ap.renderAgentPage({ project: 'proj', name: 'SKS 1', agent: agent({ spec: null }), needs: null, paired: true, messageAction: './SKS%201/message' }))
  assert.doesNotMatch(html, /thread-frame|class="vbar"/)
  assert.strictEqual((html.match(/<form\b/g) || []).length, 1)
})
