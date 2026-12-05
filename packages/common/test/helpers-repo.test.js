'use strict'

/**
 * bug-test-repo-maintenance: every `git commit` starts a detached
 * `git maintenance run --auto`. In a test repo that later deletes or replaces
 * its own `.git` (cli-spec-env-stage's unreadable-git case), that background
 * process can write under `.git` after the delete and bring the directory
 * back — a CI-only EISDIR. A test repo must never start one.
 *
 * WHAT WOULD FOOL THIS: a global or system config the runner sets after the
 * repo is made. Repo-local config outranks both, which is why it is set here.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const { makeRepo } = require('./helpers/repo.js')

test('a test repo starts no background maintenance', () => {
  const repo = makeRepo({ name: 'skitterspec-helpers-' })
  try {
    assert.strictEqual(repo.git('config', '--local', '--get', 'maintenance.auto'), 'false')
    assert.strictEqual(repo.git('config', '--local', '--get', 'gc.auto'), '0')
  } finally {
    repo.cleanup()
  }
})
