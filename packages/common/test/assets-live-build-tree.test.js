'use strict'

/**
 * feat-live-edits-follow phase 3 — the skills build where the live copy is.
 *
 * `spec-env resolve` names the build tree on `build:` / `buildTree`: the
 * worktree, or the primary checkout while the spec is live. Every skill that
 * writes code must take its target from there. Taking `worktree:` is what put
 * fixes made while live into a detached tree nothing serves, which is the
 * commit, release and take-again loop this spec ends.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ASSETS = path.join(__dirname, '..', 'assets')
const read = (...p) => fs.readFileSync(path.join(ASSETS, ...p), 'utf8')
const NEXT = read('skills', 'spec-next', 'SKILL.md')
const DIFF = read('skills', 'spec-diff', 'SKILL.md')
const RESUME = read('skills', 'spec-resume', 'SKILL.md')
const ISOLATION = read('skills', 'spec-start', 'isolation.md')

test('/spec-next compares the build tree, not the worktree, with cwd', () => {
  assert.match(NEXT, /Take the `build:` line from `skitterspec spec-env resolve <spec>` \(`buildTree`/)
  assert.doesNotMatch(NEXT, /Take\s+the `worktree:` line from `skitterspec spec-env resolve <spec>`/)
  assert.match(NEXT, /Never take `worktree:` as the build target/)
  assert.match(NEXT, /cd "<buildTree>" &&/)
  assert.doesNotMatch(NEXT, /cd "<worktreePath>" &&/)
})

test('/spec-diff fixes take the build tree too', () => {
  assert.match(DIFF, /Take the `build:` line from\s+`skitterspec spec-env resolve <spec>` \(`buildTree` in `--json`\)/)
  assert.doesNotMatch(DIFF, /Take the `worktree:` line from/)
  assert.match(DIFF, /cd "<buildTree>" &&/)
})

test('live-on moves the session into the primary checkout and confirms it', () => {
  const sec = DIFF.slice(DIFF.indexOf('## 2b.'), DIFF.indexOf('## 3. Gate it on nothing'))
  assert.match(sec, /\| `live-on` \|.*then move into the primary checkout/)
  assert.match(sec, /\*\*Then the session moves to where the work now is\.\*\* Once `live take` reports\s+the spec live, `cd` into the primary checkout/)
  assert.match(sec, /\(live — edits\s+hot-reload\)/)
})

test('a migration written while live snapshots first under refusedReach "snapshot"', () => {
  for (const [name, text] of [['spec-next', NEXT], ['spec-diff', DIFF], ['spec-resume', RESUME]]) {
    assert.match(text, /skitterspec spec-env live snapshot <spec>/, `${name} names the snapshot`)
    assert.match(text, /live\.refusedReach: "snapshot"/, `${name} scopes it to the snapshot reach`)
  }
})

test('/spec-resume enters the build tree', () => {
  assert.match(RESUME, /`cd` into the `build:`\s+line of `skitterspec spec-env resolve <spec>`/)
})

test('the leak check standing down while live is named as expected, not a failure', () => {
  assert.match(NEXT, /"cannot tell — primary is the build tree while <spec> is live"/)
})

test('isolation.md says edits made while live are written in the primary checkout', () => {
  assert.match(ISOLATION, /\*\*While a spec is live, its work is written in the primary checkout\.\*\*/)
  assert.match(ISOLATION, /live <take\|release\|abort\|status\|snapshot>/)
})
