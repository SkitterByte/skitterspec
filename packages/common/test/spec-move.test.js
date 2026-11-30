'use strict'

/**
 * `skitterspec spec move <name> --product <key>` (feat-product-specs-dirs
 * phase 6): git mv into the same bucket of the target product's folder, and
 * the Product: header made to agree. Real git fixtures, since the move is a
 * rename git has to record.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { specMoveCommand, stampProduct } = require('../src/specmove.js')

const TND = 'services/tendering/specs'
const TWO = {
  products: { ereqs: { specsDir: 'specs', code: 'ERQ' }, tendering: { specsDir: TND, code: 'TND' } },
  defaultProduct: 'ereqs',
}

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
}

function repo({ products = TWO } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-move-')))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Ada')
  git(dir, 'config', 'user.email', 'ada@example.invalid')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  if (products) fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(products))
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'README.md'), 'core\n')
  return dir
}

function spec(dir, specsDir, bucket, name, overview) {
  const d = path.join(dir, ...specsDir.split('/'), bucket, name)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, '00-overview.md'), overview)
  fs.writeFileSync(path.join(d, '01-a.md'), '# Phase 1 — A ⬜\n')
  return d
}

function commitAll(dir) {
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'seed')
}

function move(argv, cwd) {
  let out = ''
  const code = specMoveCommand(argv, { cwd, out: { write: (s) => (out += s) } })
  return { code, out }
}

const OVERVIEW = '# Skeleton\n\n> **Type:** Chore\n> **Area:** services/tendering\n\n## Summary\n\nx\n'

test('moves a backlog spec into a product folder that does not exist yet, and inserts Product:', () => {
  const dir = repo()
  try {
    spec(dir, 'specs', 'backlog', 'chore-skeleton', OVERVIEW)
    commitAll(dir)
    const r = move(['chore-skeleton', '--product', 'tendering'], dir)
    assert.strictEqual(r.code, 0, r.out)
    assert.match(r.out, /from: {6}specs\/backlog\/chore-skeleton\//)
    assert.match(r.out, /to: {8}services\/tendering\/specs\/backlog\/chore-skeleton\//)
    assert.match(r.out, /git commit -m "chore\(spec\): move chore-skeleton to tendering" -- specs\/backlog\/chore-skeleton services\/tendering\/specs\/backlog\/chore-skeleton/)
    const moved = path.join(dir, TND, 'backlog', 'chore-skeleton')
    assert.ok(fs.existsSync(path.join(moved, '01-a.md')))
    assert.ok(!fs.existsSync(path.join(dir, 'specs', 'backlog', 'chore-skeleton')))
    assert.match(fs.readFileSync(path.join(moved, '00-overview.md'), 'utf8'), /> \*\*Area:\*\* services\/tendering\n> \*\*Product:\*\* tendering\n\n## Summary/)
    assert.match(git(dir, 'status', '--porcelain'), /^R {2}specs\/backlog\/chore-skeleton\/01-a\.md -> services\/tendering\/specs\/backlog\/chore-skeleton\/01-a\.md/m)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('moves an in-progress spec by code and rewrites an existing Product:', () => {
  const dir = repo()
  try {
    spec(dir, TND, 'in-progress', 'feat-x', '# X\n\n> **Product:** tendering\n> **Area:** a\n')
    commitAll(dir)
    const r = move(['feat-x', '--product', 'erq'], dir)
    assert.strictEqual(r.code, 0, r.out)
    const text = fs.readFileSync(path.join(dir, 'specs', 'in-progress', 'feat-x', '00-overview.md'), 'utf8')
    assert.match(text, /> \*\*Product:\*\* ereqs\n> \*\*Area:\*\* a/)
    assert.doesNotMatch(text, /tendering/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('an untracked spec moves on disk and says so', () => {
  const dir = repo()
  try {
    commitAll(dir)
    spec(dir, 'specs', 'backlog', 'feat-new', OVERVIEW)
    const r = move(['feat-new', '--product', 'tendering'], dir)
    assert.strictEqual(r.code, 0, r.out)
    assert.match(r.out, /not tracked by git — moved on disk/)
    assert.ok(fs.existsSync(path.join(dir, TND, 'backlog', 'feat-new', '00-overview.md')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

for (const [label, setup, argv, pattern] of [
  ['an unknown product', (d) => spec(d, 'specs', 'backlog', 'feat-a', OVERVIEW), ['feat-a', '--product', 'nope'], /unknown product "nope"/],
  ['the product it is already in', (d) => spec(d, 'specs', 'backlog', 'feat-a', OVERVIEW), ['feat-a', '--product', 'ereqs'], /already in product ereqs/],
  ['a spec this tree does not hold', () => {}, ['feat-missing', '--product', 'tendering'], /is not in this tree/],
  ['a name the target already holds', (d) => {
    spec(d, 'specs', 'backlog', 'feat-a', OVERVIEW)
    spec(d, TND, 'complete', 'feat-a', OVERVIEW)
  }, ['feat-a', '--product', 'tendering'], /more than one product here/],
  ['no --product', (d) => spec(d, 'specs', 'backlog', 'feat-a', OVERVIEW), ['feat-a'], /--product <key>/],
]) {
  test(`refuses ${label}, and moves nothing`, () => {
    const dir = repo()
    try {
      setup(dir)
      commitAll(dir)
      const before = git(dir, 'status', '--porcelain')
      const r = move(argv, dir)
      assert.strictEqual(r.code, 1, r.out)
      assert.match(r.out, pattern)
      assert.strictEqual(git(dir, 'status', '--porcelain'), before)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
}

test('refuses without products.json: there is nowhere to move it', () => {
  const dir = repo({ products: null })
  try {
    spec(dir, 'specs', 'backlog', 'feat-a', OVERVIEW)
    const r = move(['feat-a', '--product', 'x'], dir)
    assert.strictEqual(r.code, 1)
    assert.match(r.out, /no products are configured/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('stampProduct inserts after the header block, or before a body with none', () => {
  assert.strictEqual(stampProduct('# T\n\n> **A:** 1\n\nbody\n', 'p'), '# T\n\n> **A:** 1\n> **Product:** p\n\nbody\n')
  assert.strictEqual(stampProduct('# T\n\nbody\n', 'p'), '# T\n\n> **Product:** p\n\nbody\n')
})
