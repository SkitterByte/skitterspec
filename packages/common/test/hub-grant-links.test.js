'use strict'

/**
 * feat-hub-link-pairs phase 2: the hub's links to a spec carry that spec's
 * pairing code when the page is drawn for a device that could not otherwise
 * write, and never otherwise.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHubServer, startHubServer, hubRenderer, agentPages } = require('../src/hub/server.js')
const data = require('../src/hub/data.js')
const grant = require('../src/env/grant.js')
const pairing = require('../src/host/pairing.js')
const { reviewOutPath } = require('../src/env/review.js')

const HUB = 'e'.repeat(32)
const tmp = (p) => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), p)))

/**
 * The hub's real renderer over a board of one served row whose project is a
 * temp folder. `reviewServerFor` reads a project's `.spec-env`, so it is
 * stubbed for the test only.
 */
function rendering({ config = null } = {}) {
  const repo = tmp('hub-links-')
  if (config) {
    fs.mkdirSync(path.join(repo, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(repo, 'specs', '.core', 'env.config.json'), JSON.stringify(config))
  }
  const real = data.reviewServerFor
  data.reviewServerFor = (r) => (r === repo ? { port: 7760, token: 'tok', loopbackOnly: false } : null)
  const row = { project: 'alpha', repo, spec: 'feat-x', verb: 'review', type: 'review', text: 'phase 1 of 2', sentence: 'Phase 1 is built' }
  const board = { ok: true, data: { groups: { needsYou: [row], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } }
  const render = hubRenderer({ run: async () => board })
  const codeOf = () => grant.readGrant(reviewOutPath(repo, 'feat-x', null)).grant
  return { render, repo, codeOf, restore: () => ((data.reviewServerFor = real), fs.rmSync(repo, { recursive: true, force: true })) }
}

const srcOf = (html) => (html.match(/<iframe class="pv" src="([^"]+)"/) || [])[1] || null

test('a page drawn for a device that cannot write carries the code on the framed spec page', async () => {
  const h = rendering()
  try {
    const html = await h.render({ row: 'alpha/feat-x', host: '192.168.0.2', grantLinks: true })
    const live = h.codeOf()
    assert.ok(live, 'a grant was minted for the spec')
    assert.strictEqual(srcOf(html), `./p/alpha/feat-x?pair=${live.code}`)
    // A second draw prints the same code, so a link already open keeps working.
    assert.strictEqual(srcOf(await h.render({ row: 'alpha/feat-x', host: '192.168.0.2', grantLinks: true })), `./p/alpha/feat-x?pair=${live.code}`)
  } finally {
    h.restore()
  }
})

test('STAYS SILENT: a page drawn for this machine or a paired device carries none, and mints none', async () => {
  const h = rendering()
  try {
    const html = await h.render({ row: 'alpha/feat-x' })
    assert.strictEqual(srcOf(html), './p/alpha/feat-x')
    assert.doesNotMatch(html, /pair=/)
    assert.strictEqual(h.codeOf(), null, 'nothing was minted')
    // What the relay sends is the loopback reading: no row carries a code,
    // even after a page WITH codes was drawn.
    await h.render({ row: 'alpha/feat-x', grantLinks: true })
    const model = await h.render.model()
    assert.ok(Object.values(model.groups).flat().every((r) => !r.pair))
  } finally {
    h.restore()
  }
})

test('STAYS SILENT: review.pairByLink false leaves the plain link and mints nothing', async () => {
  const h = rendering({ config: { review: { pairByLink: false } } })
  try {
    const html = await h.render({ row: 'alpha/feat-x', grantLinks: true })
    assert.strictEqual(srcOf(html), './p/alpha/feat-x')
    assert.strictEqual(h.codeOf(), null)
  } finally {
    h.restore()
  }
})

function get(port, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, headers }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end()
  })
}

test('the server asks for codes only when the request could not write', async () => {
  const pairsDir = tmp('hub-links-pairs-')
  const asked = []
  const start = async (address) => {
    const render = async (o) => (asked.push(o.grantLinks), '<!doctype html><title>hub</title>')
    const server = createHubServer({ token: HUB, render, pairsDir, addressOf: () => address })
    return { server, port: (await startHubServer(server, { port: 0 })).port }
  }
  const remote = await start('192.168.1.50')
  const local = await start('127.0.0.1')
  try {
    await get(remote.port, `/${HUB}/`)
    await get(local.port, `/${HUB}/`)
    const { code } = pairing.mintPairing(pairsDir, 'phone')
    await get(remote.port, `/${HUB}/`, { cookie: `${pairing.COOKIE}=${pairing.redeem(pairsDir, code).token}` })
    assert.deepStrictEqual(asked, [true, false, false], 'unpaired remote, this machine, paired remote')
  } finally {
    remote.server.close()
    local.server.close()
    fs.rmSync(pairsDir, { recursive: true, force: true })
  }
})

test('an agent\'s page carries the code on its spec and diff links, and none when not asked', async () => {
  const { buildModel } = data
  const dir = tmp('hub-links-agent-')
  fs.mkdirSync(path.join(dir, 'agents'))
  fs.writeFileSync(path.join(dir, 'agents', 's.json'), JSON.stringify({ session: 's', name: 'SKS 1', state: 'waiting', at: new Date(Date.now() - 1000).toISOString(), cwd: '/repo-wt/alpha', repo: '/repo', spec: 'feat-alpha' }))
  const row = { project: 'proj', repo: '/repo', spec: 'feat-alpha', worktree: '/repo-wt/alpha', verb: 'build', text: '', sentence: '' }
  const board = { get: async () => ({ value: { ok: true, data: { groups: { running: [row] } } }, at: Date.now() }) }
  const code = 'ab'.repeat(16)
  const asked = []
  const hook = { codeFor: async (project, spec) => (asked.push(`${project}/${spec}`), code) }
  try {
    const pages = agentPages({ board, buildModel, reviewServerFor: () => ({ port: 1, token: 't' }), forward: null, repoOf: async () => '/repo', exec: async () => ({ ok: false }), stateDir: dir, readNeeds: async () => ({ ok: true, needs: [{ kind: 'review', phase: 1 }], unreadable: [] }), grant: hook })
    const plain = await pages.page({ project: 'proj', name: 'SKS 1' })
    assert.match(plain, /href="\.\.\/\.\.\/p\/proj\/feat-alpha"/)
    assert.doesNotMatch(plain, /pair=/)
    assert.deepStrictEqual(asked, [], 'no code is asked for a device that can write')
    const handed = await pages.page({ project: 'proj', name: 'SKS 1', grantLinks: true })
    assert.match(handed, new RegExp(`href="\\.\\./\\.\\./p/proj/feat-alpha\\?pair=${code}"`))
    assert.deepStrictEqual(asked, ['proj/feat-alpha'])
    // Where the page links its diff, that link keeps its tab and carries the code.
    if (/tab=review/.test(handed)) assert.match(handed, new RegExp(`tab=review&amp;pair=${code}`))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the refusal names both links that pair, and the machine for the rest', () => {
  assert.match(pairing.NOT_PAIRED, /open the spec from the hub/)
  assert.match(pairing.NOT_PAIRED, /skitterspec host pair/)
})
