'use strict'

/**
 * `/spec` grilling asks that every acceptance criterion names the test or
 * command that proves it (feat-review-stopgap). Read from the BUILT
 * distributions, since that is what a project installs: a fragment left out of
 * composition would pass a source-only test and ship without the question.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { DISTS } = require('../../../scripts/build-dist.js')

const builtSpecSkill = (dist) => path.join(__dirname, '..', '..', dist, 'assets', 'skills', 'spec', 'SKILL.md')

test('every built /spec skill asks each criterion for its proof', () => {
  const found = Object.keys(DISTS).filter((d) => fs.existsSync(builtSpecSkill(d)))
  assert.ok(found.length > 0, 'run pnpm build first: no built distribution carries the /spec skill')
  for (const dist of found) {
    const text = fs.readFileSync(builtSpecSkill(dist), 'utf8')
    assert.match(text, /\*\*Each criterion names its proof\*\*/, `${dist}: grill question`)
    assert.match(text, /\(proven by `<test or command>`\)/, `${dist}: template line`)
  }
})
