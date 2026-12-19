'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startRelay, modelWith, putSnapshot } = require('./helpers.js')
const { needPayload, SILENT_MS, TEXT_MAX } = require('../src/notify.js')
const { needIdOf, filterModel } = require('@skitterbyte/skitterspec-common/src/hub/relay-client.js')

/** A fake push service: records every send and answers by endpoint. */
function fakeSend(answers = {}) {
  const sent = []
  const fn = async (sub, payload) => {
    sent.push({ endpoint: sub.endpoint, payload })
    return answers[sub.endpoint] || { outcome: 'sent', status: 201 }
  }
  fn.sent = sent
  return fn
}

function sub(n) {
  const ua = crypto.createECDH('prime256v1')
  ua.generateKeys()
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } }
}

/** A board with needs and running rows; each need carries the hub's id. */
function board({ needs = [], running = 0 } = {}) {
  const rows = needs.map((n) => ({ spec: n.spec, group: 'needsYou', type: n.type || 'question', sentence: n.sentence || 'Which port should the relay use?' }))
  for (let i = 0; i < running; i++) rows.push({ spec: `feat-run-${i}`, group: 'running', sentence: 'Building' })
  const model = modelWith(rows)
  for (const [i, r] of model.groups.needsYou.entries()) {
    if (needs[i].agent) r.agent = { name: needs[i].agent }
    r.id = needs[i].id === undefined ? needIdOf({ ...r, turn: { current: { id: needs[i].item || 'q1' } } }) : needs[i].id
  }
  return model
}

async function relayWith(t, { answers, subs = [sub('a'), sub('b')], ...opts } = {}) {
  const send = fakeSend(answers)
  const r = await startRelay(t, { pushSend: send, watch: false, ...opts })
  for (const [i, s] of subs.entries()) r.relay.subs.add(`device-${i}`, s)
  const put = async (machine, model, label = 'Laptop') => {
    const res = await putSnapshot(r.base, machine, { model, machine: { id: machine, label } })
    assert.equal(res.status, 200)
    await r.relay.notifier.idle()
  }
  return { ...r, send, put }
}

test('a new need sends one push to every subscription, and the same need never sends twice', async (t) => {
  const { send, put } = await relayWith(t)
  const b = board({ needs: [{ spec: 'feat-x', agent: 'SKS 1' }] })
  await put('mac-1', b)
  assert.equal(send.sent.length, 2, 'one per subscription')
  assert.deepEqual(send.sent.map((s) => s.endpoint).sort(), ['https://fcm.googleapis.com/fcm/send/a', 'https://fcm.googleapis.com/fcm/send/b'])
  const p = send.sent[0].payload
  assert.equal(p.title, 'SKS 1 needs you')
  assert.equal(p.body, 'feat-x: question — Which port should the relay use?')
  assert.equal(p.url, './?row=alpha%2Ffeat-x')
  assert.equal(p.tag, b.groups.needsYou[0].id)

  await put('mac-1', b)
  await put('mac-1', b)
  assert.equal(send.sent.length, 2, 'an open need is not repeated')

  // A second need on the same board is new; the first stays quiet.
  await put('mac-1', board({ needs: [{ spec: 'feat-x', agent: 'SKS 1' }, { spec: 'feat-y', type: 'review', sentence: 'Phase 2 waits on your verdict' }] }))
  assert.equal(send.sent.length, 4)
  assert.deepEqual(send.sent.slice(2).map((s) => s.payload.body), ['feat-y: review — Phase 2 waits on your verdict', 'feat-y: review — Phase 2 waits on your verdict'])
  assert.equal(send.sent[2].payload.title, 'A run needs you')
})

test('a need from a second machine opens its row under that machine\'s label', async (t) => {
  const { send, put } = await relayWith(t, { subs: [sub('a')] })
  await put('mac-1', board())
  await put('mac-2', board({ needs: [{ spec: 'feat-z' }] }), 'Desktop')
  assert.equal(send.sent.length, 1)
  assert.equal(send.sent[0].payload.url, `./?row=${encodeURIComponent('Desktop · alpha/feat-z')}`)
})

test('a snapshot with no needs, or needs with no id, sends nothing', async (t) => {
  const { send, put } = await relayWith(t)
  await put('mac-1', board({ running: 2 }))
  await put('mac-1', board({ needs: [{ spec: 'feat-old', id: undefined }].map((n) => ({ ...n, id: null })) }))
  await put('mac-1', modelWith([{ spec: 'feat-older-hub', group: 'needsYou', sentence: 'no id at all' }]))
  assert.equal(send.sent.length, 0)
})

test('a gone subscription is removed and nothing else; a failed one is kept and tried afresh', async (t) => {
  const a = sub('a')
  const b = sub('b')
  const c = sub('c')
  const answers = { [a.endpoint]: { outcome: 'gone', status: 410 }, [b.endpoint]: { outcome: 'failed', status: 503, reason: 'push service answered 503' } }
  const { relay, send, put } = await relayWith(t, { subs: [a, b, c], answers })
  await put('mac-1', board({ needs: [{ spec: 'feat-x' }] }))
  assert.equal(send.sent.length, 3)
  assert.deepEqual(relay.subs.all().subs.map((s) => s.endpoint).sort(), [b.endpoint, c.endpoint])

  // The failed one is tried again on the next new need; the gone one is not.
  await put('mac-1', board({ needs: [{ spec: 'feat-x' }, { spec: 'feat-y' }] }))
  assert.deepEqual(send.sent.slice(3).map((s) => s.endpoint).sort(), [b.endpoint, c.endpoint])
})

test('a need absent from two snapshots is forgotten, and pushes again if it returns', async (t) => {
  const { send, put, dataDir } = await relayWith(t, { subs: [sub('a')] })
  const withX = board({ needs: [{ spec: 'feat-x' }] })
  const id = withX.groups.needsYou[0].id
  const ids = () => Object.keys(JSON.parse(fs.readFileSync(path.join(dataDir, 'pushed.json'), 'utf-8')).machines['mac-1'].ids)
  await put('mac-1', withX)
  assert.deepEqual(ids(), [id])
  await put('mac-1', board())
  assert.deepEqual(ids(), [id], 'one absence is a flicker, kept')
  await put('mac-1', withX)
  assert.equal(send.sent.length, 1, 'back after one absence: still the same need')
  await put('mac-1', board())
  await put('mac-1', board())
  assert.deepEqual(ids(), [], 'two absences in a row: forgotten')
  await put('mac-1', withX)
  assert.equal(send.sent.length, 2)
})

test('a machine silent for 5 minutes with a run in flight pushes once, and once more when it returns', async (t) => {
  const { relay, send, put, clock } = await relayWith(t, { subs: [sub('a')] })
  await put('mac-1', board({ running: 2 }))
  clock.at = new Date(clock.at.getTime() + SILENT_MS - 1000)
  assert.deepEqual(relay.notifier.tick().silent, [], 'not yet five minutes')
  clock.at = new Date(clock.at.getTime() + 2000)
  assert.deepEqual(relay.notifier.tick().silent, ['mac-1'])
  await relay.notifier.idle()
  assert.equal(send.sent.length, 1)
  assert.equal(send.sent[0].payload.title, 'Laptop went quiet')
  assert.match(send.sent[0].payload.body, /5 minutes while 2 runs were in flight/)

  clock.at = new Date(clock.at.getTime() + 10 * 60_000)
  assert.deepEqual(relay.notifier.tick().silent, [], 'quiet is said once')
  await relay.notifier.idle()
  assert.equal(send.sent.length, 1)

  await put('mac-1', board({ running: 1 }))
  assert.equal(send.sent.length, 2)
  assert.equal(send.sent[1].payload.title, 'Laptop is back')
  await put('mac-1', board({ running: 1 }))
  assert.equal(send.sent.length, 2, 'back is said once')
})

test('a machine silent with nothing in flight says nothing, and its return says nothing', async (t) => {
  const { relay, send, put, clock } = await relayWith(t, { subs: [sub('a')] })
  await put('mac-1', board({ needs: [] }))
  clock.at = new Date(clock.at.getTime() + 60 * 60_000)
  assert.deepEqual(relay.notifier.tick().silent, [])
  await put('mac-1', board())
  await relay.notifier.idle()
  assert.equal(send.sent.length, 0)
})

test('a pushed record that will not read sends nothing and is kept', async (t) => {
  const { send, put, dataDir, relay, clock } = await relayWith(t, { subs: [sub('a')] })
  fs.writeFileSync(path.join(dataDir, 'pushed.json'), '{broken')
  await put('mac-1', board({ needs: [{ spec: 'feat-x' }], running: 1 }))
  clock.at = new Date(clock.at.getTime() + SILENT_MS * 2)
  assert.equal(relay.notifier.tick().ok, false)
  await relay.notifier.idle()
  assert.equal(send.sent.length, 0)
  assert.equal(fs.readFileSync(path.join(dataDir, 'pushed.json'), 'utf-8'), '{broken')
})

test('a key file that will not read sends nothing, and keeps the subscriptions', async (t) => {
  const { relay, send, put, dataDir } = await relayWith(t, { subs: [sub('a')] })
  fs.writeFileSync(path.join(dataDir, 'vapid.json'), '{broken')
  await put('mac-1', board({ needs: [{ spec: 'feat-x' }] }))
  assert.equal(send.sent.length, 0)
  assert.equal(relay.subs.all().subs.length, 1)
})

test('the relay with no subscription accepts snapshots as before', async (t) => {
  const { send, put } = await relayWith(t, { subs: [] })
  await put('mac-1', board({ needs: [{ spec: 'feat-x' }] }))
  assert.equal(send.sent.length, 0)
})

test('the payload cuts its text to 120 characters and names the kind', () => {
  const long = 'word '.repeat(60)
  const p = needPayload({ spec: 'feat-x', type: 'steps', id: 'i', sentence: 'unused', turn: { current: { title: long } } }, { url: './' })
  const text = p.body.split(' — ')[1]
  assert.equal(text.length, TEXT_MAX)
  assert.ok(text.endsWith('…'))
  assert.ok(p.body.startsWith('feat-x: steps — '))
  assert.equal(needPayload({ spec: 'feat-x', type: 'question', id: 'i', questions: [{ id: 'q', text: 'Which?' }] }, { url: './' }).body, 'feat-x: question — Which?')
})

test('the hub gives each need a stable id that changes with its item, and none to other rows', () => {
  const r = { project: 'alpha', spec: 'feat-x', type: 'question', turn: { current: { id: 'q1' } } }
  assert.equal(needIdOf(r), 'alpha/feat-x/question/q1')
  assert.equal(needIdOf(r), needIdOf({ ...r }))
  assert.notEqual(needIdOf(r), needIdOf({ ...r, turn: { current: { id: 'q2' } } }))
  assert.equal(needIdOf({ project: 'alpha', spec: 'feat-x', type: 'question', questions: [{ id: 'oq-3' }] }), 'alpha/feat-x/question/oq-3')
  assert.equal(needIdOf({ project: 'alpha', spec: 'feat-x', type: 'review', reviewPhase: 2 }), 'alpha/feat-x/review/phase-2')

  const model = { ok: true, readAt: 'x', groups: { needsYou: [{ project: 'alpha', repo: '/r', spec: 'feat-x', type: 'review', reviewPhase: 1 }], running: [{ project: 'alpha', repo: '/r', spec: 'feat-y' }] }, cannotTell: [], agents: [] }
  const out = filterModel(model, () => true)
  assert.equal(out.groups.needsYou[0].id, 'alpha/feat-x/review/phase-1')
  assert.equal(out.groups.running[0].id, undefined)
})
