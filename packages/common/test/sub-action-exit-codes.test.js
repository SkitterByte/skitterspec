'use strict'

/**
 * bug-sub-action-exit-codes: `spec-env hotfix`, `dev` and `main` answered an
 * action they do not have with exit 0, so a script or a self-check that
 * mistyped one read it as a pass. The top-level verb was fixed in
 * bug-auto-run-rough-edges; these three dispatch their own actions.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const CLI = path.join(__dirname, '..', 'bin', 'skitterspec.js')
const cli = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: path.join(__dirname, '..', '..', '..') })

for (const verb of ['hotfix', 'dev', 'main']) {
  test(`spec-env ${verb}: an unknown action exits 1 and names it on stderr`, () => {
    const r = cli('spec-env', verb, 'lnad')
    assert.strictEqual(r.status, 1)
    assert.match(r.stderr, new RegExp(`spec-env ${verb}: unknown action "lnad"`))
  })
}

test('STAYS SILENT: bare hotfix and dev print their usage and exit 0', () => {
  for (const verb of ['hotfix', 'dev']) {
    const r = cli('spec-env', verb)
    assert.strictEqual(r.status, 0, verb)
    assert.match(r.stdout, new RegExp(`Usage: skitterspec spec-env ${verb} `))
    assert.doesNotMatch(r.stderr, /unknown action/)
  }
})

test('STAYS SILENT: bare main is its status report, and status still exits 0', () => {
  for (const a of [['spec-env', 'main'], ['spec-env', 'main', 'status']]) {
    const r = cli(...a)
    assert.strictEqual(r.status, 0, a.join(' '))
    assert.match(r.stdout, /^spec-env main: /)
    assert.doesNotMatch(r.stderr, /unknown action/)
  }
})
