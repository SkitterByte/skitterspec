'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { entryFor, summary, BRIDGE_ENV } = require('./session-bridge-hook.cjs')

test('logs whether the bridge variable is set, never its value', () => {
  const e = entryFor({ hook_event_name: 'Stop', session_id: 's1' }, { [BRIDGE_ENV]: 'secret-ish' })
  assert.equal(e.bridge, true)
  assert.ok(!JSON.stringify(e).includes('secret-ish'))
})

test('summary says whether a session saw the flag change', () => {
  const rows = summary([
    { session: 'a', event: 'UserPromptSubmit', bridge: false },
    { session: 'a', event: 'Stop', bridge: true },
    { session: 'b', event: 'Stop', bridge: false },
  ])
  assert.deepEqual(rows.map((r) => [r.session, r.changed]), [['a', true], ['b', false]])
})
