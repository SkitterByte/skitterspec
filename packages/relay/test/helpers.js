'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createRelay } = require('../src/server.js')

// A fixed test value, not a credential.
const HUB_KEY = 'test-key-0123456789abcdef'

/** A relay on an ephemeral port over a fresh data dir; `clock.at` moves its now. */
async function startRelay(t, opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-test-'))
  const clock = { at: new Date('2026-12-11T12:00:00Z') }
  const relay = createRelay({ dataDir, secret: HUB_KEY, now: () => clock.at, secureCookie: false, ...opts })
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${relay.server.address().port}`
  t.after(() => {
    relay.server.closeAllConnections()
    relay.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  })
  return { relay, base, dataDir, clock }
}

/** A hub model as `buildModel` makes it, one row per entry. */
function modelWith(rows, { readAt = '2026-12-11T11:59:50.000Z' } = {}) {
  const groups = { needsYou: [], running: [], inProgress: [], parked: [], done: [], backlog: [] }
  const projects = new Map()
  for (const r of rows) {
    const row = {
      project: r.project || 'alpha', repo: null, spec: r.spec, verb: null, type: r.group === 'needsYou' ? (r.type || 'review') : null,
      text: r.sentence, sentence: r.sentence, start: null, worktree: null, product: null, on: null,
      questions: [], questionsUnreadable: false, turn: null, verdicts: [], group: r.group, url: null, served: false, serverDown: false,
    }
    groups[r.group].push(row)
    if (!projects.has(row.project)) projects.set(row.project, [])
    projects.get(row.project).push(row)
  }
  return { readAt, ok: true, reason: null, groups, projects: [...projects].map(([name, rs]) => ({ name, rows: rs })), cannotTell: [], checksUnreadable: null }
}

/** PUT a snapshot; `key: null` sends no Authorization header. */
function putSnapshot(base, id, body, { key = HUB_KEY } = {}) {
  return fetch(`${base}/api/machines/${id}/snapshot`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

/** A paired browser's cookie: a code held as the hub would, then typed at /pair. */
async function pairCookie(relay, base, code = 'TESTCODE') {
  const { sha } = require('../src/queue.js')
  relay.queue.addCode(sha(code))
  const res = await fetch(`${base}/pair`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base }, body: `code=${code}` })
  if (res.status !== 303) throw new Error(`pairing failed: ${res.status}`)
  return res.headers.get('set-cookie').split(';')[0]
}

module.exports = { HUB_KEY, startRelay, modelWith, putSnapshot, pairCookie }
