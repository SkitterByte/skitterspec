'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { HUB_KEY, startRelay, modelWith, putSnapshot } = require('./helpers.js')
const { createRelay } = require('../src/server.js')

const body = () => ({ model: modelWith([{ spec: 'feat-a', group: 'needsYou', sentence: 'Review phase 2' }]), machine: { id: 'mac-1', label: 'Laptop' } })
const stored = (dataDir) => {
  try {
    return fs.readdirSync(path.join(dataDir, 'snapshots')).filter((n) => !n.startsWith('.'))
  } catch {
    return []
  }
}

test('a hub holding the hub key stores its snapshot', async (t) => {
  const { base, dataDir, clock } = await startRelay(t)
  const res = await putSnapshot(base, 'mac-1', body())
  assert.equal(res.status, 200)
  const snap = JSON.parse(fs.readFileSync(path.join(dataDir, 'snapshots', 'mac-1.json'), 'utf-8'))
  assert.deepEqual(snap.machine, { id: 'mac-1', label: 'Laptop' })
  assert.equal(snap.readAt, '2026-12-11T11:59:50.000Z')
  assert.equal(snap.receivedAt, clock.at.toISOString())
  assert.equal(snap.model.groups.needsYou[0].spec, 'feat-a')
})

test('a wrong key gets 401 and stores nothing', async (t) => {
  const { base, dataDir } = await startRelay(t)
  const res = await putSnapshot(base, 'mac-1', body(), { key: 'not-the-right-key-at-all-0' })
  assert.equal(res.status, 401)
  assert.deepEqual(stored(dataDir), [])
})

test('a missing key gets 401 and stores nothing', async (t) => {
  const { base, dataDir } = await startRelay(t)
  const res = await putSnapshot(base, 'mac-1', body(), { key: null })
  assert.equal(res.status, 401)
  assert.deepEqual(stored(dataDir), [])
})

test('a prefix of the real key is refused', async (t) => {
  const { base, dataDir } = await startRelay(t)
  const res = await putSnapshot(base, 'mac-1', body(), { key: HUB_KEY.slice(0, -1) })
  assert.equal(res.status, 401)
  assert.deepEqual(stored(dataDir), [])
})

test('an oversize body is refused with 413 and stores nothing', async (t) => {
  const { base, dataDir } = await startRelay(t, { maxBytes: 1024 })
  const big = body()
  big.model.groups.needsYou[0].sentence = 'x'.repeat(4096)
  const res = await putSnapshot(base, 'mac-1', big)
  assert.equal(res.status, 413)
  assert.deepEqual(stored(dataDir), [])
})

test('a body that is not a model is refused and stores nothing', async (t) => {
  const { base, dataDir } = await startRelay(t)
  assert.equal((await putSnapshot(base, 'mac-1', 'not json')).status, 400)
  assert.equal((await putSnapshot(base, 'mac-1', { machine: { id: 'mac-1' } })).status, 400)
  assert.deepEqual(stored(dataDir), [])
})

test('a machine id that could escape the store is refused', async (t) => {
  const { base, dataDir } = await startRelay(t)
  const res = await putSnapshot(base, '..%2Fevil', body())
  assert.equal(res.status, 400)
  assert.deepEqual(stored(dataDir), [])
})

test('the machine id is the path, not what the body claims', async (t) => {
  const { base, dataDir } = await startRelay(t)
  const b = body()
  b.machine.id = 'someone-else'
  assert.equal((await putSnapshot(base, 'mac-1', b)).status, 200)
  assert.deepEqual(stored(dataDir), ['mac-1.json'])
})

test('an unreadable stored file is kept, not overwritten', async (t) => {
  const { base, dataDir } = await startRelay(t)
  fs.mkdirSync(path.join(dataDir, 'snapshots'), { recursive: true })
  const file = path.join(dataDir, 'snapshots', 'mac-1.json')
  fs.writeFileSync(file, '{ torn')
  const res = await putSnapshot(base, 'mac-1', body())
  assert.equal(res.status, 409)
  assert.equal(fs.readFileSync(file, 'utf-8'), '{ torn')
})

test('a second push replaces the first, leaving no temporary file', async (t) => {
  const { base, dataDir } = await startRelay(t)
  await putSnapshot(base, 'mac-1', body())
  const b = body()
  b.model.groups.needsYou[0].sentence = 'Review phase 3'
  assert.equal((await putSnapshot(base, 'mac-1', b)).status, 200)
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'snapshots')), ['mac-1.json'])
  const snap = JSON.parse(fs.readFileSync(path.join(dataDir, 'snapshots', 'mac-1.json'), 'utf-8'))
  assert.equal(snap.model.groups.needsYou[0].sentence, 'Review phase 3')
})

test('the relay will not start on a short or missing hub key', () => {
  assert.throws(() => createRelay({ dataDir: '/nonexistent', secret: 'short' }), /at least 16/)
  assert.throws(() => createRelay({ dataDir: '/nonexistent', secret: undefined }), /at least 16/)
})
