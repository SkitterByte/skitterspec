'use strict'

/**
 * `/spec-ide` (feat-spec-ide) — the one command Claude may run itself.
 *
 * Every other command here is `disable-model-invocation`, and most for a reason
 * that must not erode: they lift guards aimed at Claude. `/spec-ide` opens an
 * editor and changes nothing, so it is deliberately NOT marked — and this test
 * pins both halves, so the exception never spreads by copy-paste and never
 * quietly disappears.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const SRC = path.join(__dirname, '..', 'assets', 'commands', 'spec-ide.md')
const DIST = path.join(__dirname, '..', '..', 'skitterspec', 'assets', 'commands', 'spec-ide.md')
const TEXT = fs.readFileSync(SRC, 'utf8')

test('it pre-executes the spec-env ide verb and relays it', () => {
  assert.match(TEXT, /^!`\{\{exec\}\} skitterspec spec-env ide \$ARGUMENTS`$/m)
  assert.match(TEXT, /^allowed-tools: Bash\(\{\{exec\}\} skitterspec spec-env ide:\*\)$/m)
})

test('it is model-invocable, and says why', () => {
  assert.ok(!/^disable-model-invocation:/m.test(TEXT))
  assert.match(TEXT, /changes nothing in the repo/)
})

test('stays silent: the guard-lifting commands are still person-only', () => {
  for (const name of ['allow-base', 'allow-project', 'spec-skip']) {
    const t = fs.readFileSync(path.join(path.dirname(SRC), `${name}.md`), 'utf8')
    assert.match(t, /^disable-model-invocation: true$/m, name)
  }
})

test('the built distribution ships it', () => {
  assert.ok(fs.existsSync(DIST), `${DIST} — run pnpm build`)
})
