'use strict'

/**
 * A claim reports the button set of the page the press came from
 * (feat-steps-when-reachable, phase 2).
 *
 * A Commit pressed on a `manual` page is the hand-off to the steps
 * (`/spec-diff` §2a). The claim re-renders the page and rewrites the render
 * record with its own set, so the set has to be read before that, or every
 * claim would report `committing` and the hand-off would never fire. It did
 * exactly that the first time it was tried (2026-12-09).
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { run } = require('../src/cli.js')
const { readPending, writePending, addPending, readRenderRecord } = require('../src/env/review.js')

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-claim-buttons-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, review: { reader: 'local', serve: 'never' } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Stack:** worktree\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'app.js'), 'ONE\n')
  return { dir }
}

function cleanup(dir) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

async function quiet(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (c) => {
    out += c
    return true
  }
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  return out
}

const review = (dir, ...extra) => quiet(['spec-env', 'review', 'feat-alpha', '--dir', dir, ...extra])
const outPath = (dir) => path.join(dir, '.spec-env', 'reviews', 'feat-alpha.html')

function hold(dir, verdict) {
  const out = outPath(dir)
  const { pending } = readPending(out, 'feat-alpha')
  const added = addPending(pending, {
    blob: { version: 1, spec: 'feat-alpha', accepted: [], unaccepted: [], comments: [], verdict },
    at: new Date().toISOString(),
    render: 'R1',
  })
  writePending(out, added.pending)
  return added.code
}

test('a Commit pressed on a manual page is claimed as one', async () => {
  const { dir } = scaffold()
  try {
    await review(dir, '--buttons', 'manual')
    const code = hold(dir, 'commit')
    const json = JSON.parse(await review(dir, '--claim', code, '--json'))
    assert.strictEqual(json.claimed.code, code)
    assert.strictEqual(json.claimed.buttons, 'manual')
    // The claim's own render rewrote the record afterwards, which is why it
    // has to be read first.
    assert.notStrictEqual(readRenderRecord(outPath(dir), 'feat-alpha').buttons, 'manual')
  } finally {
    cleanup(dir)
  }
})

// STAYS SILENT: a page from an ordinary render is not a manual one.
test('a Commit pressed on an ordinary page is not claimed as manual', async () => {
  const { dir } = scaffold()
  try {
    await review(dir)
    const code = hold(dir, 'commit')
    const json = JSON.parse(await review(dir, '--claim', code, '--json'))
    assert.notStrictEqual(json.claimed.buttons, 'manual')
  } finally {
    cleanup(dir)
  }
})

// Cannot-tell: no render record at all reads as null.
test('no render record is null, never a guess', async () => {
  const { dir } = scaffold()
  try {
    fs.mkdirSync(path.dirname(outPath(dir)), { recursive: true })
    const code = hold(dir, 'commit')
    const json = JSON.parse(await review(dir, '--claim', code, '--json'))
    assert.strictEqual(json.claimed.buttons, null)
  } finally {
    cleanup(dir)
  }
})
