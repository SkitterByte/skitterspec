'use strict'

/**
 * feat-product-specs-dirs phase 5: the skills and rules write, move and read
 * specs under their product's folder; `init` lays out each product's
 * buckets; `idea` keeps one ideas.md per product; `spec-env resolve` names a
 * spec's specs folder. Each change is paired with its single-root silence.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { ideaCommand } = require('../src/ideacmd.js')
const { run } = require('../src/cli.js')

const ASSETS = path.join(__dirname, '..', 'assets')
const skill = (name) => fs.readFileSync(path.join(ASSETS, 'skills', name, 'SKILL.md'), 'utf8')
const rule = (name) => fs.readFileSync(path.join(ASSETS, 'rules', name), 'utf8')
const BUILT = path.join(__dirname, '..', '..', 'skitterspec', 'assets', 'skills')

const TND = 'services/tendering/specs'
const TWO = {
  products: { ereqs: { specsDir: 'specs', code: 'ERQ' }, tendering: { specsDir: TND, code: 'TND' } },
  defaultProduct: 'ereqs',
}

// ── skills and rules ────────────────────────────────────────────────────────

test('bucket moves name <specsDir>, never a bare specs/<bucket>', () => {
  for (const name of ['spec-start', 'spec-complete', 'spec-cancel']) {
    const text = skill(name)
    const moves = text.split('\n').filter((l) => /git mv "|mkdir -p /.test(l))
    assert.ok(moves.length, `${name} has a move`)
    for (const l of moves) assert.doesNotMatch(l, /"specs\/|mkdir -p specs\//, `${name}: ${l.trim()}`)
    assert.match(text, /`specs dir:` line `skitterspec spec-env resolve <name>` prints/)
  }
})

test('the built distribution carries the same moves', () => {
  for (const name of ['spec-start', 'spec-complete', 'spec-cancel']) {
    const text = fs.readFileSync(path.join(BUILT, name, 'SKILL.md'), 'utf8')
    assert.match(text, /git mv "<specsDir>\//, `${name} (built) — run pnpm build`)
  }
})

test('/spec asks the product only with two or more, and writes where up says', () => {
  const text = skill('spec')
  assert.match(text, /\*\*Product\*\* \*\(only when `skitterspec products --json` lists two or more/)
  assert.match(text, /spec-env up <name> --docs\s+--product <key>/)
  assert.match(text, /`write to:/)
  assert.match(text, /> \*\*Product:\*\* <the product key/)
})

test('bug, hotfix and incident write under the chosen product\'s folder', () => {
  for (const name of ['spec-bug', 'spec-hotfix', 'spec-incident']) {
    assert.match(skill(name), /\*\*With two or more products\*\*[\s\S]*--product <key>/, name)
  }
})

test('spec-format explains the per-product folders and the Product: cross-check', () => {
  const text = rule('spec-format.md')
  assert.match(text, /### A specs folder per product/)
  assert.match(text, /A spec's product is the folder it sits in/)
  assert.match(text, /Names are unique across products/)
  assert.match(text, /the folder decides, and a\s+header that disagrees is reported/)
})

// ── init ────────────────────────────────────────────────────────────────────

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-prodskills-'))
}

async function quiet(fn) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (c) => {
    out += c
    return true
  }
  try {
    await fn()
  } finally {
    process.stdout.write = orig
  }
  return out
}

test('init lays out each product\'s buckets beside specs/', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(TWO))
  await quiet(() => run(['init', dir, '--yes']))
  for (const b of ['backlog', 'in-progress', 'complete', 'cancelled']) {
    assert.ok(fs.existsSync(path.join(dir, 'specs', b)), `specs/${b}`)
    assert.ok(fs.existsSync(path.join(dir, TND, b)), `${TND}/${b}`)
  }
  assert.ok(!fs.existsSync(path.join(dir, TND, '.core')), 'no second .core')
})

test('init stays silent: no products.json lays out specs/ only', async () => {
  const dir = tmp()
  await quiet(() => run(['init', dir, '--yes']))
  assert.ok(fs.existsSync(path.join(dir, 'specs', 'backlog')))
  assert.ok(!fs.existsSync(path.join(dir, 'services')))
})

// ── spec-env resolve names the specs folder ─────────────────────────────────

test('spec-env resolve prints specs dir only for a product spec', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ worktree: { root: '../{repo}-wt', folderPattern: '{slug}' } }))
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(TWO))
  fs.mkdirSync(path.join(dir, TND, 'backlog', 'chore-skel'), { recursive: true })
  fs.writeFileSync(path.join(dir, TND, 'backlog', 'chore-skel', '00-overview.md'), '# s\n')
  try {
    const text = await quiet(() => run(['spec-env', 'resolve', 'chore-skel', '--dir', dir]))
    assert.match(text, /specs dir: {2}services\/tendering\/specs\/ {2}\(product tendering\)/)
    const json = JSON.parse(await quiet(() => run(['spec-env', 'resolve', 'chore-skel', '--dir', dir, '--json'])))
    assert.strictEqual(json.specsDir, TND)
    assert.strictEqual(json.product, 'tendering')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ── ideas, one file per product ─────────────────────────────────────────────

const NOW = new Date(2026, 0, 2, 9, 0, 0)

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
}

function ideaRepo(products = TWO) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-pidea-')))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Ada')
  git(dir, 'config', 'user.email', 'ada@example.invalid')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'README.md'), 'core\n')
  if (products) fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(products))
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  return dir
}

async function idea(argv, cwd) {
  let out = ''
  const code = await ideaCommand(argv, { cwd, now: NOW, out: { write: (s) => (out += s) } })
  return { code, out }
}

test('ideas: add goes to the default product, or the one named; list groups by code', async () => {
  const dir = ideaRepo()
  try {
    const a = await idea(['add', 'Reqs thing'], dir)
    assert.strictEqual(a.code, 0, a.out)
    assert.match(a.out, /to specs\/ideas\.md on main/)
    const b = await idea(['add', 'Tender thing', '--product', 'TND'], dir)
    assert.strictEqual(b.code, 0, b.out)
    assert.match(b.out, /to services\/tendering\/specs\/ideas\.md on main/)
    assert.match(git(dir, 'show', `main:${TND}/ideas.md`), /## tender-thing · /)

    const listed = await idea(['list'], dir)
    assert.match(listed.out, /ERQ · ereqs \(specs\/ideas\.md\)\n\s+reqs-thing/)
    assert.match(listed.out, /TND · tendering \(services\/tendering\/specs\/ideas\.md\)\n\s+tender-thing/)
    const json = JSON.parse((await idea(['list', '--json'], dir)).out)
    assert.deepStrictEqual(json.ideas.map((e) => `${e.code}:${e.id}`), ['ERQ:reqs-thing', 'TND:tender-thing'])

    const d = await idea(['drop', 'tender-thing'], dir)
    assert.strictEqual(d.code, 0, d.out)
    assert.match(d.out, /from services\/tendering\/specs\/ideas\.md/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('ideas stay silent: a product with no ideas.md yet lists nothing', async () => {
  const dir = ideaRepo()
  try {
    const listed = await idea(['list', '--count'], dir)
    assert.strictEqual(listed.code, 0)
    assert.strictEqual(listed.out.trim(), '0')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('ideas: an unknown product refuses and lands nothing', async () => {
  const dir = ideaRepo()
  try {
    const tip = git(dir, 'rev-parse', 'main')
    const r = await idea(['add', 'X', '--product', 'nope'], dir)
    assert.strictEqual(r.code, 1)
    assert.match(r.out, /unknown product "nope"/)
    assert.strictEqual(git(dir, 'rev-parse', 'main'), tip)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('ideas stay silent: no products.json keeps the single specs/ideas.md', async () => {
  const dir = ideaRepo(null)
  try {
    const r = await idea(['add', 'Plain'], dir)
    assert.match(r.out, /to specs\/ideas\.md on main/)
    assert.doesNotMatch(r.out, /product:/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
