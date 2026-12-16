'use strict'

/**
 * feat-live-edits-follow phase 3 — the round trip, end to end.
 *
 * The complaint was: put a spec live, change something, and the running copy
 * does not see it until you commit, `/spec-live off` and `/spec-live` again.
 * This drives the whole loop against a real repo and a real server that reads
 * the primary checkout on every request, as a hot-reloading dev server does:
 *
 *   take → resolve `build:` → write there → the server serves it, uncommitted
 *   → commit there → the branch moves → release → the worktree has the commit
 *
 * And the old path, for contrast: a write into the detached worktree is never
 * served. That is the failure the `build:` line exists to steer skills away
 * from.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { execFileSync } = require('node:child_process')

const { run } = require('../src/cli.js')

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-live-trip-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  // The take checks feat/alpha out in this repo, and a Windows runner's global
  // core.autocrlf=true would write `phase one\r\n` there. Line endings are not
  // what this test is about, so pin them off.
  git(dir, 'config', 'core.autocrlf', 'false')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, review: { reader: 'local', serve: 'never' } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'page.html'), 'base\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Stack:** worktree\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'page.html'), 'phase one\n')
  git(wt, 'commit', '-q', '-am', 'phase one')
  return { dir, wt }
}

function cleanup(dir) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

async function runQuiet(argv) {
  const orig = process.stdout.write
  const origErr = process.stderr.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  process.stderr.write = () => true
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
    process.stderr.write = origErr
  }
  return out
}

// The "dev server": reads the PRIMARY checkout's file on every request, which
// is all hot reload means for this question — the served copy is what is on
// disk in the checkout the server was started in.
function devServer(root) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.end(fs.readFileSync(path.join(root, 'page.html'), 'utf8'))
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function get(server) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port: server.address().port, path: '/' }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (d) => (body += d))
        res.on('end', () => resolve(body))
      })
      .on('error', reject)
  })
}

test('round trip: an edit at build: is served while live, uncommitted, and a commit there moves the branch', async () => {
  const { dir, wt } = scaffold()
  const server = await devServer(dir)
  try {
    assert.strictEqual(await get(server), 'base\n', 'before the take the server serves base')

    const took = await runQuiet(['spec-env', 'live', 'take', 'feat-alpha', '--dir', dir])
    assert.match(took, /build in:\s+.+ \(edits hot-reload; commits advance feat\/alpha\)/, took)
    assert.strictEqual(await get(server), 'phase one\n', 'the take serves the branch')

    // What a skill does: ask where to build, then write there.
    const r = JSON.parse(await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', wt, '--json']))
    assert.strictEqual(r.live, true)
    fs.writeFileSync(path.join(r.buildTree, 'page.html'), 'a fix made while live\n')
    assert.strictEqual(await get(server), 'a fix made while live\n', 'served with no commit and no second take')

    // A commit there advances the branch, so nothing is stranded.
    const before = git(dir, 'rev-parse', 'feat/alpha')
    git(r.buildTree, 'commit', '-q', '-am', 'fix while live')
    assert.notStrictEqual(git(dir, 'rev-parse', 'feat/alpha'), before, 'the branch moved')

    // And release hands that commit back to the worktree.
    await runQuiet(['spec-env', 'live', 'release', '--dir', dir])
    assert.strictEqual(fs.readFileSync(path.join(wt, 'page.html'), 'utf8'), 'a fix made while live\n')
    assert.strictEqual(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feat/alpha')
  } finally {
    server.close()
    cleanup(dir)
  }
})

test('the old path: a write into the detached worktree is never served', async () => {
  const { dir, wt } = scaffold()
  const server = await devServer(dir)
  try {
    await runQuiet(['spec-env', 'live', 'take', 'feat-alpha', '--dir', dir])
    const r = JSON.parse(await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', wt, '--json']))
    assert.strictEqual(r.worktree, wt)
    assert.notStrictEqual(r.buildTree, r.worktree, 'build: and worktree: part while live')
    fs.writeFileSync(path.join(r.worktree, 'page.html'), 'written where nothing serves\n')
    assert.strictEqual(await get(server), 'phase one\n', 'the running copy never sees it')
  } finally {
    server.close()
    cleanup(dir)
  }
})
