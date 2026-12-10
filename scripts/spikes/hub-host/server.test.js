'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { hubToken, startable, decide } = require('./server.js')

// A made-up hub path segment, not a real one.
const HUB_ID = '0123456789abcdef0123456789abcdef'
const base = { method: 'POST', url: `/${HUB_ID}/run`, token: HUB_ID, known: ['chore-spike-toy'], running: new Map() }

test('reads the hub path segment from its local url', () => {
  assert.equal(hubToken(`skitterspec hub: running\n  local:   http://127.0.0.1:7790/${HUB_ID}/\n`), HUB_ID)
  assert.equal(hubToken('skitterspec hub: not running'), null)
})

test('accepts a known spec and verb', () => {
  assert.deepEqual(decide({ ...base, body: 'spec=chore-spike-toy&verb=next' }), { ok: true, spec: 'chore-spike-toy', verb: 'next' })
})

test('refuses without the hub path segment', () => {
  assert.equal(decide({ ...base, url: '/run', body: 'spec=chore-spike-toy&verb=next' }).status, 404)
  assert.equal(decide({ ...base, url: '/wrong/run', body: 'spec=chore-spike-toy&verb=next' }).status, 404)
})

test('refuses an unknown verb', () => {
  assert.equal(decide({ ...base, body: 'spec=chore-spike-toy&verb=deploy' }).ok, false)
})

test('refuses a spec the project has no worktree for', () => {
  assert.equal(decide({ ...base, body: 'spec=chore-other&verb=next' }).status, 404)
})

test('refuses free text in any field', () => {
  assert.equal(decide({ ...base, body: 'spec=chore-spike-toy&verb=next&prompt=rm' }).status, 400)
  assert.equal(decide({ ...base, body: 'spec=chore-spike-toy&verb=next+and+push' }).ok, false)
  assert.equal(decide({ ...base, body: 'spec=chore-spike-toy%3B+rm&verb=next' }).ok, false)
})

test('refuses a second session for a spec already running', () => {
  const running = new Map([['chore-spike-toy', { verb: 'next', pid: 1 }]])
  assert.equal(decide({ ...base, running, body: 'spec=chore-spike-toy&verb=resume' }).status, 409)
})

test('refuses GET on the run route', () => {
  assert.equal(decide({ ...base, method: 'GET', body: '' }).status, 405)
})

test('lists only active specs with a worktree', () => {
  const json = JSON.stringify({ specs: [
    { spec: 'a', worktree: '/w/a', found: true, bucket: 'in-progress' },
    { spec: 'b', worktree: '/w/b', found: true, bucket: 'complete' },
    { spec: 'c', worktree: null, found: true, bucket: 'backlog' },
    { spec: 'd', worktree: '/w/d', found: true, bucket: 'backlog', specless: true },
  ] })
  assert.deepEqual(startable(json).map((s) => s.spec), ['a'])
  assert.deepEqual(startable('not json'), [])
})
