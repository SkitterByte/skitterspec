'use strict'

/**
 * `/spec-hub` (feat-hub-page, phase 3): a command that prints the hub's links
 * and relays them, user-only, and listed among the commands.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ASSETS = path.join(__dirname, '..', 'assets')
const COMMAND = fs.readFileSync(path.join(ASSETS, 'commands', 'spec-hub.md'), 'utf8')
const PLANNING = fs.readFileSync(path.join(ASSETS, 'rules', 'spec-planning.md'), 'utf8')

test('/spec-hub pre-executes hub url and relays it, running nothing else', () => {
  assert.match(COMMAND, /^!`\{\{exec\}\} skitterspec hub url --qr`$/m)
  assert.match(COMMAND, /^allowed-tools: Bash\(\{\{exec\}\} skitterspec hub url:\*\)$/m)
  assert.match(COMMAND, /Relay the engine output above verbatim\. Add nothing and run nothing else\./)
})

test('/spec-hub is user-only, and never starts, stops or rotates the hub', () => {
  assert.match(COMMAND, /^disable-model-invocation: true$/m)
  const allowed = /^allowed-tools: (.*)$/m.exec(COMMAND)[1]
  for (const verb of ['start', 'stop', 'rotate']) assert.doesNotMatch(allowed, new RegExp(`hub ${verb}`), verb)
})

test('the planning rule names /spec-hub among the commands', () => {
  assert.match(PLANNING, /`\/spec-hub` pre-runs `skitterspec hub url`/)
})
