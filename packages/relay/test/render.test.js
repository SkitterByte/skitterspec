'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { renderHubPage } = require('@skitterbyte/skitterspec-common/src/hub/page.js')
const { startRelay, modelWith, putSnapshot, pairCookie } = require('./helpers.js')
const { renderRelayPage, mergeModels } = require('../src/render.js')

// The page as a paired browser gets it; `cookie: null` is an unpaired one.
let paired = null
const page = (base, { cookie = paired, query = '' } = {}) => fetch(`${base}/${query}`, { headers: cookie ? { cookie } : {} })
async function startPaired(t, opts) {
  const r = await startRelay(t, opts)
  paired = await pairCookie(r.relay, r.base)
  return r
}

const ROWS = [
  { spec: 'feat-alpha-review', group: 'needsYou', sentence: 'Phase 2 waits on your verdict' },
  { spec: 'feat-beta-running', group: 'running', sentence: 'Building phase 1' },
]
const NOW = new Date('2026-12-11T12:00:00Z')
const snap = (id, label, model) => ({ model, machine: { id, label }, receivedAt: NOW.toISOString() })

test('the relay page shows the rows a local renderHubPage of the same model shows', async (t) => {
  const { base } = await startPaired(t)
  const model = modelWith(ROWS)
  await putSnapshot(base, 'mac-1', { model, machine: { id: 'mac-1', label: 'Laptop' } })
  const res = await page(base)
  assert.equal(res.status, 200)
  const relayHtml = await res.text()
  const localHtml = renderHubPage(model, { now: NOW })
  for (const r of ROWS) {
    assert.ok(localHtml.includes(r.spec) && localHtml.includes(r.sentence))
    assert.ok(relayHtml.includes(r.spec), `relay page lacks ${r.spec}`)
    assert.ok(relayHtml.includes(r.sentence), `relay page lacks "${r.sentence}"`)
  }
  assert.doesNotMatch(relayHtml, /cannot tell/)
  // No event stream on the relay: the page re-reads itself instead.
  assert.doesNotMatch(relayHtml, /_events/)
  assert.doesNotMatch(relayHtml, /http-equiv="refresh"/)
})

test('the stylesheet is served at the href the page links', async (t) => {
  const { base } = await startPaired(t)
  await putSnapshot(base, 'mac-1', { model: modelWith(ROWS), machine: { id: 'mac-1', label: 'Laptop' } })
  const html = await (await page(base)).text()
  const href = html.match(/<link rel="stylesheet" href="\.([^"]+)"/)[1].replace(/&amp;/g, '&')
  const css = await fetch(`${base}${href}`)
  assert.equal(css.status, 200)
  assert.match(await css.text(), /\.cd\.stale/)
})

test('an unpaired browser gets the pairing page and no row text', async (t) => {
  const { base } = await startPaired(t)
  await putSnapshot(base, 'mac-1', { model: modelWith(ROWS), machine: { id: 'mac-1', label: 'Laptop' } })
  const res = await page(base, { cookie: null })
  assert.equal(res.status, 200)
  assert.match(await res.clone().text(), /Pair this device/)
  const html = await res.text()
  for (const r of ROWS) {
    assert.ok(!html.includes(r.spec))
    assert.ok(!html.includes(r.sentence))
  }
})

test('past two missed heartbeats the machine is cannot-tell, its rows kept and greyed', async (t) => {
  const { base, clock } = await startPaired(t)
  await putSnapshot(base, 'mac-1', { model: modelWith(ROWS), machine: { id: 'mac-1', label: 'Laptop' } })
  clock.at = new Date(clock.at.getTime() + 61_000)
  const html = await (await page(base)).text()
  assert.match(html, /last seen 2026-12-11 12:00 UTC — cannot tell/i)
  for (const r of ROWS) assert.ok(html.includes(r.spec), `stale page dropped ${r.spec}`)
  assert.match(html, /class="row[^"]*\bstale\b/)
})

test('inside two heartbeats the machine is current and nothing is greyed', async (t) => {
  const { base, clock } = await startPaired(t)
  await putSnapshot(base, 'mac-1', { model: modelWith(ROWS), machine: { id: 'mac-1', label: 'Laptop' } })
  clock.at = new Date(clock.at.getTime() + 59_000)
  const html = await (await page(base)).text()
  assert.doesNotMatch(html, /cannot tell/)
  assert.doesNotMatch(html, /class="(?:cd|row)[^"]*\bstale\b/)
})

test('an empty store says no machine has connected, not that nothing is in flight', async (t) => {
  const { base } = await startPaired(t)
  const html = await (await page(base)).text()
  assert.match(html, /No machine has connected/)
  assert.doesNotMatch(html, /Nothing needs you|No spec is in flight/)
})

test('two machines are grouped by label; one machine keeps its project names', () => {
  const one = mergeModels([snap('m1', 'Laptop', modelWith(ROWS))], { now: NOW })
  assert.deepEqual(one.projects.map((p) => p.name), ['alpha'])
  const two = mergeModels([snap('m2', 'Studio', modelWith([ROWS[0]])), snap('m1', 'Laptop', modelWith([ROWS[1]]))], { now: NOW })
  assert.deepEqual(two.projects.map((p) => p.name), ['Laptop · alpha', 'Studio · alpha'])
  assert.equal(two.groups.needsYou[0].project, 'Studio · alpha')
})

test('a local row carries no stale class', () => {
  const html = renderHubPage(modelWith(ROWS), { now: NOW })
  assert.doesNotMatch(html, /class="(?:cd|row)[^"]*\bstale\b/)
})

test('the relay draws no row as served and links to no project server', () => {
  const model = modelWith(ROWS)
  model.groups.needsYou[0].served = true
  model.groups.needsYou[0].url = 'http://127.0.0.1:7760/tok/feat-alpha-review'
  const merged = mergeModels([snap('m1', 'Laptop', model)], { now: NOW })
  assert.equal(merged.groups.needsYou[0].served, false)
  assert.equal(merged.groups.needsYou[0].url, null)
  const html = renderRelayPage({ snapshots: [snap('m1', 'Laptop', model)], now: NOW })
  assert.doesNotMatch(html, /127\.0\.0\.1:7760/)
  assert.doesNotMatch(html, /<iframe/)
})

test('a stored file the relay cannot read is a cannot-tell state, never silence', () => {
  const empty = renderRelayPage({ snapshots: [], unreadable: [{ id: 'mac-9', reason: 'mac-9.json does not parse' }], now: NOW })
  assert.match(empty, /cannot read: mac-9\.json does not parse/)
  const withOne = renderRelayPage({ snapshots: [snap('m1', 'Laptop', modelWith(ROWS))], unreadable: [{ id: 'mac-9', reason: 'mac-9.json does not parse' }], now: NOW })
  assert.match(withOne, /mac-9\.json does not parse/i)
})

test('a machine whose board could not be read says so, and is not counted as empty', () => {
  const bad = { readAt: NOW.toISOString(), ok: false, reason: 'the board timed out', groups: {}, projects: [], cannotTell: [] }
  const html = renderRelayPage({ snapshots: [snap('m1', 'Laptop', bad)], now: NOW })
  assert.match(html, /could not be read/)
  assert.match(html, /Laptop: the board timed out/)
})

test('the page never reloads itself under the reader, text box or not', () => {
  const model = modelWith(ROWS)
  model.groups.needsYou[0].type = 'question'
  model.groups.needsYou[0].questions = [{ id: 'q1', text: 'Which?', options: [], free: true }]
  model.groups.needsYou[0].localServed = true
  const html = renderRelayPage({ snapshots: [snap('m1', 'Laptop', model)], now: NOW })
  assert.match(html, /<textarea/)
  assert.doesNotMatch(html, /http-equiv="refresh"/)
})

test('a relay row names no pairing, and neither does the local hub any more', () => {
  const model = modelWith(ROWS)
  model.groups.needsYou[0].worktree = '/w/alpha'
  model.groups.needsYou[0].hosted = { verb: 'next', state: 'working', wait: null }
  const html = renderRelayPage({ snapshots: [snap('m1', 'Laptop', model)], now: NOW })
  assert.doesNotMatch(html, /host pair/)
  assert.match(html, /Hosted session: working/)
  // Device pairing is gone (feat-hub-easy-access): a row with no drive action
  // says the session's state on the local hub too, and nothing about pairing.
  const local = renderHubPage(model, { now: NOW })
  assert.doesNotMatch(local, /host pair/)
  assert.match(local, /Hosted session: working/)
})

test('what the hub page links to is served or answered in words, never a bare not found', async (t) => {
  const { base } = await startPaired(t)
  await putSnapshot(base, 'mac-1', { model: modelWith(ROWS), machine: { id: 'mac-1', label: 'Laptop' } })
  const today = await page(base, { query: '_day' })
  assert.equal(today.status, 200)
  assert.match(await today.text(), /feat-alpha-review/)
  assert.equal((await fetch(`${base}/manifest.webmanifest`)).status, 200)
  assert.equal((await fetch(`${base}/_icon-180.png`)).headers.get('content-type'), 'image/png')
  const agent = await fetch(`${base}/agent/alpha/SKS%201`, { redirect: 'manual', headers: { cookie: paired } })
  assert.equal(agent.status, 303)
  assert.equal(agent.headers.get('location'), '/?view=agents')
  const other = await page(base, { query: 'p/alpha/feat-alpha-review' })
  assert.equal(other.status, 404)
  assert.match(other.headers.get('content-type'), /text\/html/)
  assert.match(await other.text(), /Not on the relay/)
  // Today is a page of rows: unpaired, it is the pairing page.
  const unpaired = await page(base, { cookie: null, query: '_day' })
  assert.doesNotMatch(await unpaired.text(), /feat-alpha-review/)
})

// feat-hub-control-surface phase 1: the hub page's views link to their own
// paths, and the relay draws each of them, with the keyboard script.
test('the hub page\'s view paths and its keyboard script are served here too', async (t) => {
  const { base } = await startPaired(t)
  await putSnapshot(base, 'mac-1', { model: modelWith(ROWS), machine: { id: 'mac-1', label: 'Laptop' } })
  for (const [path, title] of [['running', /<h1 class="vt">Running<\/h1>/], ['waiting', /<h1 class="vt">Waiting<\/h1>/], ['day', /<h1 class="vt">Day<\/h1>/], ['system', /<h1 class="vt">System<\/h1>/], ['needs', /aria-label="Needs you"/]]) {
    const res = await page(base, { query: path })
    assert.equal(res.status, 200, path)
    assert.match(await res.text(), title, path)
  }
  const spec = await (await page(base, { query: 'spec/alpha/feat-beta-running' })).text()
  assert.match(spec, /<h1>feat-beta-running<\/h1>/)
  const js = await fetch(`${base}/_hub.js`)
  assert.equal(js.status, 200)
  assert.match(await js.text(), /addEventListener\('keydown'/)
})
