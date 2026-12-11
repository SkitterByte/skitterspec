'use strict'

// feat-one-command-up phase 2: `skitterspec up | down | restart`, over fake
// controls, plus one real review server to prove a restart keeps its link.

const test = require('node:test')
const assert = require('node:assert/strict')

const { runUp, formatUp, parseUpArgs } = require('../src/up.js')

/** Fake controls: a hub and review servers that remember what was done to them. */
function rig({ hubRunning = false, hubEngine = { state: 'current', text: '25.8.0 · /eng' }, projects = ['alpha'], here = 'alpha', running = [] } = {}) {
  const calls = []
  const state = { hub: hubRunning ? 100 : null, reviews: new Map(running.map((n, i) => [n, 200 + i])) }
  let nextPid = 300
  const proj = (name) => ({ dir: `/p/${name}`, name })
  const deps = {
    here: () => (here ? proj(here) : null),
    projects: () => projects.map(proj),
    hub: {
      status: () => ({ running: Boolean(state.hub), pid: state.hub, engine: state.hub ? hubEngine : null }),
      tiers: async () => [{ tier: 'local', url: 'http://127.0.0.1:7790/t/' }, { tier: 'remote', url: 'http://mac.ts.net:7790/t/', label: 'tailnet' }],
      start: async () => {
        calls.push('hub.start')
        state.hub = nextPid++
        hubEngine = { state: 'current', text: '25.8.0 · /eng' }
        return { ok: true, pid: state.hub, tiers: [{ tier: 'local', url: 'http://127.0.0.1:7790/t/' }] }
      },
      stop: async () => {
        calls.push('hub.stop')
        const was = state.hub
        state.hub = null
        return { stopped: Boolean(was), pid: was }
      },
    },
    review: {
      status: (p) => ({ running: state.reviews.has(p.name), pid: state.reviews.get(p.name) || null, engine: { state: 'current', text: '25.8.0 · /eng' } }),
      start: async (p, { restart }) => {
        calls.push(`review.start:${p.name}${restart ? ':restart' : ''}`)
        const had = state.reviews.has(p.name)
        if (had && !restart) return { ok: true, pid: state.reviews.get(p.name), started: false, urls: { local: `http://127.0.0.1:7760/tok/` } }
        state.reviews.set(p.name, nextPid++)
        return { ok: true, pid: state.reviews.get(p.name), started: true, urls: { local: `http://127.0.0.1:7760/tok/` } }
      },
      stop: async (p) => {
        calls.push(`review.stop:${p.name}`)
        const pid = state.reviews.get(p.name) || null
        state.reviews.delete(p.name)
        return { stopped: Boolean(pid), pid }
      },
    },
    relay: () => ({ configured: false }),
  }
  return { deps, calls, state }
}

test('up starts only what is not running, and leaves the rest alone', async () => {
  const r = rig({ hubRunning: true, running: [] })
  const { code, result } = await runUp('up', parseUpArgs([]).flags, r.deps)
  assert.equal(code, 0)
  assert.deepEqual(r.calls, ['review.start:alpha'])
  assert.equal(result.hub.state, 'running')
  assert.equal(result.reviews[0].state, 'started')
  // The phone link is the hub's tailnet address.
  assert.equal(result.phone, 'http://mac.ts.net:7790/t/')
})

test('up with everything running changes nothing', async () => {
  const r = rig({ hubRunning: true, running: ['alpha'] })
  const { result } = await runUp('up', parseUpArgs([]).flags, r.deps)
  assert.deepEqual(r.calls, ['review.start:alpha'])
  assert.equal(result.reviews[0].state, 'running')
  assert.equal(r.state.reviews.get('alpha'), 200, 'the running server was adopted, not replaced')
})

test('up restarts a hub whose code is gone, and says why', async () => {
  const r = rig({ hubRunning: true, hubEngine: { state: 'gone', text: 'dev · /wt — gone' } })
  const { result } = await runUp('up', parseUpArgs([]).flags, r.deps)
  assert.deepEqual(r.calls.slice(0, 2), ['hub.stop', 'hub.start'])
  assert.equal(result.hub.state, 'restarted')
  assert.equal(result.hub.reason, 'its code was deleted')
})

test('up restarts a hub running another copy of skitterspec', async () => {
  const r = rig({ hubRunning: true, hubEngine: { state: 'differs', text: '25.7.0 · /old — differs' } })
  const { result } = await runUp('up', parseUpArgs([]).flags, r.deps)
  assert.equal(result.hub.reason, 'it ran another copy of skitterspec')
})

test('up never restarts a healthy hub or one whose engine cannot be told', async () => {
  for (const engine of [{ state: 'current', text: 'x' }, null]) {
    const r = rig({ hubRunning: true, hubEngine: engine, running: ['alpha'] })
    await runUp('up', parseUpArgs([]).flags, r.deps)
    assert.ok(!r.calls.includes('hub.stop'), `stopped a hub with engine ${JSON.stringify(engine)}`)
  }
})

test('restart stops and starts the hub and restarts the review server', async () => {
  const r = rig({ hubRunning: true, running: ['alpha'] })
  const { result } = await runUp('restart', parseUpArgs([]).flags, r.deps)
  assert.deepEqual(r.calls, ['hub.stop', 'hub.start', 'review.start:alpha:restart'])
  assert.equal(result.hub.state, 'restarted')
  assert.equal(result.reviews[0].state, 'restarted')
})

test('--all covers every project; down stops what up started and leaves the hub', async () => {
  const r = rig({ projects: ['alpha', 'beta'], here: 'alpha' })
  await runUp('up', parseUpArgs(['--all']).flags, r.deps)
  assert.deepEqual([...r.state.reviews.keys()].sort(), ['alpha', 'beta'])
  const down = await runUp('down', parseUpArgs([]).flags, r.deps)
  assert.deepEqual([...r.state.reviews.keys()], ['beta'], 'down without --all stops this project only')
  assert.equal(down.result.hub.state, 'left running')
  assert.ok(r.state.hub, 'the hub is left for other projects')
  await runUp('down', parseUpArgs(['--all']).flags, r.deps)
  assert.equal(r.state.reviews.size, 0)
  assert.equal(r.state.hub, null)
})

test('a project whose server will not start is reported and the rest carry on', async () => {
  const r = rig({ projects: ['alpha', 'beta'] })
  const start = r.deps.review.start
  r.deps.review.start = async (p, o) => (p.name === 'alpha' ? { ok: false, why: 'port 7760 is already in use' } : start(p, o))
  const { result } = await runUp('up', parseUpArgs(['--all']).flags, r.deps)
  assert.equal(result.reviews.find((x) => x.project === 'alpha').state, 'failed')
  assert.equal(result.reviews.find((x) => x.project === 'beta').state, 'started')
  assert.match(formatUp(result), /! alpha: port 7760 is already in use/)
})

test('outside a project, up still brings the hub up and says why no review server', async () => {
  const r = rig({ here: null })
  const { result } = await runUp('up', parseUpArgs([]).flags, r.deps)
  assert.equal(result.hub.state, 'started')
  assert.equal(result.reviews.length, 0)
  assert.match(result.problems[0], /not in a skitterspec project/)
})

test('the printed block names each engine and ends on the phone QR', async () => {
  const r = rig({ hubRunning: true })
  const { result } = await runUp('up', parseUpArgs([]).flags, r.deps)
  const text = formatUp(result, { qr: (link) => `[QR ${link}]` })
  assert.match(text, /hub: {7}running \(pid 100\)\n {4}engine: {2}25\.8\.0 · \/eng/)
  assert.match(text, /review: {4}alpha — started/)
  assert.match(text, /relay: {5}not configured/)
  assert.match(text, /scan to open http:\/\/mac\.ts\.net:7790\/t\/\n\n\[QR http:\/\/mac\.ts\.net:7790\/t\/\]/)
})

test('an unknown flag is refused', () => {
  assert.match(parseUpArgs(['--everything']).error, /unknown flag --everything/)
})
