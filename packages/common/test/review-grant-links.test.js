'use strict'

// feat-review-link-pairs phase 2: the links a session PRINTS carry the spec's
// pairing code, the page never does, and a committing verdict ends the grant.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const grant = require('../src/env/grant.js')
const pairing = require('../src/host/pairing.js')
const { DEFAULT_CONFIG, loadEnvConfig } = require('../src/env/config.js')
const { reviewTierStack, reviewStackText } = require('../src/env/review.js')
const { run } = require('../src/cli.js')

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'grant-links-'))
const ON = { review: { allowNetwork: true, pairByLink: true } }
const SERVED = { url: 'http://192.168.0.2:7760/tok/feat-x', loopbackUrl: 'http://127.0.0.1:7760/tok/feat-x', loopback: false, alternates: ['http://100.64.0.1:7760/tok/feat-x'] }

/* ---- what is printed ------------------------------------------------------- */

test('the printed stack carries the code on network and remote, never on local', () => {
  const dir = tmp()
  try {
    const out = path.join(dir, 'feat-x.html')
    const plain = reviewTierStack({ served: SERVED, fileUrl: 'file:///x', config: ON })
    const handed = grant.handedTiers(ON, plain, out, 'feat-x')
    const { code } = grant.ensureGrant(out, 'feat-x')
    const text = reviewStackText(handed)
    assert.match(text, new RegExp(`local:\\s+http://127\\.0\\.0\\.1:7760/tok/feat-x\\n`))
    assert.match(text, new RegExp(`network:\\s+http://192\\.168\\.0\\.2:7760/tok/feat-x\\?pair=${code}`))
    assert.match(text, new RegExp(`remote:\\s+http://100\\.64\\.0\\.1:7760/tok/feat-x\\?pair=${code}`))
    // The stack it was given is untouched: the page's payload is built from
    // tiers of its own, and must never see the code.
    assert.ok(!JSON.stringify(plain).includes(code))
    // A second render prints the same link, so one already sent keeps working.
    assert.deepStrictEqual(grant.handedTiers(ON, plain, out, 'feat-x'), handed)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('STAYS SILENT: a loopback or file:// render mints nothing and prints plain links', () => {
  const dir = tmp()
  try {
    const out = path.join(dir, 'feat-x.html')
    for (const served of [{ loopbackUrl: 'http://127.0.0.1:7760/tok/feat-x', loopback: true, url: 'http://127.0.0.1:7760/tok/feat-x' }, null]) {
      const tiers = reviewTierStack({ served, fileUrl: 'file:///x', config: ON })
      assert.strictEqual(grant.handedTiers(ON, tiers, out, 'feat-x'), tiers)
    }
    assert.strictEqual(fs.existsSync(grant.grantPath(out)), false, 'no store was written')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('STAYS SILENT: review.pairByLink false prints plain links and mints nothing', () => {
  const dir = tmp()
  try {
    const out = path.join(dir, 'feat-x.html')
    const off = { review: { allowNetwork: true, pairByLink: false } }
    const tiers = reviewTierStack({ served: SERVED, fileUrl: 'file:///x', config: off })
    assert.strictEqual(grant.handedTiers(off, tiers, out, 'feat-x'), tiers)
    assert.strictEqual(fs.existsSync(grant.grantPath(out)), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('STAYS SILENT: a store that cannot be written prints the plain links', () => {
  const dir = tmp()
  try {
    // The reviews folder is a FILE, so nothing can be written under it.
    fs.writeFileSync(path.join(dir, 'reviews'), 'in the way')
    const tiers = reviewTierStack({ served: SERVED, fileUrl: 'file:///x', config: ON })
    assert.strictEqual(grant.handedTiers(ON, tiers, path.join(dir, 'reviews', 'feat-x.html'), 'feat-x'), tiers)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('config: pairByLink is on by default, and only a boolean changes it', () => {
  assert.strictEqual(DEFAULT_CONFIG.review.pairByLink, true)
  const dir = tmp()
  try {
    fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
    const file = path.join(dir, 'specs', '.core', 'env.config.json')
    fs.writeFileSync(file, JSON.stringify({ review: { pairByLink: false } }))
    assert.strictEqual(loadEnvConfig(dir).config.review.pairByLink, false)
    fs.writeFileSync(file, JSON.stringify({ review: { pairByLink: 'no' } }))
    assert.strictEqual(loadEnvConfig(dir).config.review.pairByLink, true, 'a typo leaves the default')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the refusal names the link as the first way in, and the machine as the other', () => {
  assert.match(pairing.NOT_PAIRED, /Open the review link the session sent you in this browser/)
  assert.match(pairing.NOT_PAIRED, /skitterspec host pair/)
})

/* ---- through the CLI ------------------------------------------------------- */

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-grantcli-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, review: { reader: 'local', serve: 'never' } }))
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
  try { git(dir, 'worktree', 'prune') } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

async function review(dir, ...extra) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (c) => { out += c; return true }
  try { await run(['spec-env', 'review', 'feat-alpha', '--dir', dir, ...extra]) } finally { process.stdout.write = orig }
  return out
}

const outOf = (dir) => path.join(dir, '.spec-env', 'reviews', 'feat-alpha.html')

test('the page never carries the code, even with a grant live', async () => {
  const { dir } = scaffold()
  try {
    fs.mkdirSync(path.dirname(outOf(dir)), { recursive: true })
    const { code } = grant.ensureGrant(outOf(dir), 'feat-alpha')
    const text = await review(dir)
    assert.ok(!fs.readFileSync(outOf(dir), 'utf8').includes(code), 'not in the page')
    // Nothing is served here, so nothing printed carries it either.
    assert.ok(!text.includes(code))
  } finally {
    cleanup(dir)
  }
})

test('claimed verdict revokes: a committing verdict ends the grant', async () => {
  const { dir } = scaffold()
  try {
    await review(dir)
    grant.ensureGrant(outOf(dir), 'feat-alpha')
    await review(dir, '--verdict', 'commit')
    assert.strictEqual(fs.existsSync(grant.grantPath(outOf(dir))), false)
  } finally {
    cleanup(dir)
  }
})

test('STAYS SILENT: changes and discuss leave the grant, since the review is still open', async () => {
  const { dir } = scaffold()
  try {
    await review(dir)
    const { code } = grant.ensureGrant(outOf(dir), 'feat-alpha')
    for (const word of ['changes', 'discuss']) {
      await review(dir, '--verdict', word)
      assert.strictEqual(grant.readGrant(outOf(dir)).grant.code, code, word)
    }
  } finally {
    cleanup(dir)
  }
})
