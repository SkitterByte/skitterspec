'use strict'

/**
 * `/spec-board` (spec feat-spec-board, phase 2): a command that pre-runs the
 * board and relays it, user-only, and listed among the commands.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ASSETS = path.join(__dirname, '..', 'assets')
const COMMAND = fs.readFileSync(path.join(ASSETS, 'commands', 'spec-board.md'), 'utf8')
const PLANNING = fs.readFileSync(path.join(ASSETS, 'rules', 'spec-planning.md'), 'utf8')
const BUILT = path.join(__dirname, '..', '..', 'skitterspec', 'assets', 'commands', 'spec-board.md')

test('/spec-board pre-executes status --board and relays it, running nothing else', () => {
  assert.match(COMMAND, /^!`\{\{exec\}\} skitterspec status --board \$ARGUMENTS`$/m)
  assert.match(COMMAND, /^allowed-tools: Bash\(\{\{exec\}\} skitterspec status --board:\*\)$/m)
  assert.match(COMMAND, /Relay the engine output above verbatim\. Add nothing and run nothing else\./)
})

test('/spec-board is user-only, and reads rather than acts', () => {
  assert.match(COMMAND, /^disable-model-invocation: true$/m)
  assert.match(COMMAND, /It reads, and nothing more/)
  assert.doesNotMatch(COMMAND, /spec-env review serve/)
})

test('the planning rule names /spec-board among the commands', () => {
  assert.match(PLANNING, /`\/spec-board` pre-runs `skitterspec status --board`/)
})

test('the built distribution ships /spec-board', () => {
  assert.ok(fs.existsSync(BUILT), 'run pnpm build first')
})
