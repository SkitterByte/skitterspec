'use strict'

/**
 * `products.js` — the one place that knows where specs live — and the
 * resolver's cross-root lookup built on it.
 *
 * The first block pins the byte-for-byte guarantee: with no products.json,
 * every answer is exactly the single `specs` root the engine always used.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  IMPLICIT_ROOT,
  loadProducts,
  specRoots,
  specDir,
  matchSpecPath,
  findInRoots,
  listSpecFolders,
  productOf,
  productsCommand,
} = require('../src/products.js')
const { resolveSpec } = require('../src/env/resolve.js')

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-products-'))
}

function writeProducts(dir, value) {
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), text)
}

function mkSpec(dir, specsDir, bucket, name) {
  const d = path.join(dir, ...specsDir.split('/'), bucket, name)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, '00-overview.md'), `# ${name}\n`)
  return d
}

const TWO = {
  products: {
    ereqs: { specsDir: 'specs', code: 'ERQ' },
    tendering: { specsDir: 'services/tendering/specs', code: 'tnd' },
  },
  defaultProduct: 'ereqs',
}

function baseConfig() {
  return {
    worktree: { root: '../{repo}-wt', folderPattern: '{slug}' },
    branch: { pattern: '{type}/{slug}', identifierField: '' },
  }
}

function capture(fn) {
  let text = ''
  const code = fn({ write: (c) => (text += c) })
  return { code, text }
}

// ── No products.json: today's single root, exactly ──────────────────────────

test('no products.json: one implicit specs root, nothing configured', () => {
  const dir = tmp()
  const cfg = loadProducts(dir)
  assert.strictEqual(cfg.configured, false)
  assert.deepStrictEqual(cfg.products, [IMPLICIT_ROOT])
  assert.strictEqual(cfg.defaultProduct, null)
  assert.strictEqual(specDir(dir, null, 'backlog', 'feat-x'), path.join(dir, 'specs', 'backlog', 'feat-x'))
})

test('no products.json: matchSpecPath reads specs/<bucket>/<name> as before', () => {
  assert.deepStrictEqual(matchSpecPath('specs/in-progress/feat-x/01-a.md'), {
    product: null,
    code: null,
    specsDir: 'specs',
    bucket: 'in-progress',
    name: 'feat-x',
    rest: '01-a.md',
  })
  assert.strictEqual(matchSpecPath('specs/.core/env.config.json'), null)
  assert.strictEqual(matchSpecPath('specs/ideas.md'), null)
  assert.strictEqual(matchSpecPath('src/specs/backlog/x/y.md'), null)
})

test('no products.json: resolveSpec output carries no product fields', () => {
  const dir = tmp()
  mkSpec(dir, 'specs', 'backlog', 'feat-x')
  const r = resolveSpec('feat-x', dir, baseConfig())
  assert.strictEqual(r.bucket, 'backlog')
  assert.strictEqual(r.path, path.join(dir, 'specs', 'backlog', 'feat-x'))
  assert.ok(!('product' in r), 'a single-root resolution gains no product key')
  assert.ok(!('specsDir' in r))
})

test('no products.json: products command says none and exits 0', () => {
  const { code, text } = capture((out) => productsCommand(tmp(), { out }))
  assert.strictEqual(code, 0)
  assert.match(text, /products: none/)
})

// ── Configured ──────────────────────────────────────────────────────────────

test('two products: roots, codes upper-cased, default kept', () => {
  const dir = tmp()
  writeProducts(dir, TWO)
  const cfg = loadProducts(dir)
  assert.strictEqual(cfg.configured, true)
  assert.strictEqual(cfg.defaultProduct, 'ereqs')
  const byKey = Object.fromEntries(cfg.products.map((p) => [p.key, p]))
  assert.deepStrictEqual(byKey.tendering, { key: 'tendering', code: 'TND', dir: 'services/tendering/specs' })
  assert.deepStrictEqual(byKey.ereqs, { key: 'ereqs', code: 'ERQ', dir: 'specs' })
  // A null product is the default product; a code works as well as a key.
  assert.strictEqual(specDir(dir, null, 'backlog', 'x'), path.join(dir, 'specs', 'backlog', 'x'))
  assert.strictEqual(specDir(dir, 'tnd', 'complete'), path.join(dir, 'services', 'tendering', 'specs', 'complete'))
})

test('a single product needs no defaultProduct', () => {
  const dir = tmp()
  writeProducts(dir, { products: { only: { specsDir: 'product/specs', code: 'ONE' } } })
  assert.strictEqual(loadProducts(dir).defaultProduct, 'only')
})

test('matchSpecPath picks the product root and ignores non-bucket paths', () => {
  const dir = tmp()
  writeProducts(dir, TWO)
  const roots = specRoots(dir)
  const m = matchSpecPath('services/tendering/specs/backlog/chore-skeleton/00-overview.md', roots)
  assert.strictEqual(m.product, 'tendering')
  assert.strictEqual(m.code, 'TND')
  assert.strictEqual(m.bucket, 'backlog')
  assert.strictEqual(m.name, 'chore-skeleton')
  assert.strictEqual(matchSpecPath('specs/complete/feat-old/00-overview.md', roots).product, 'ereqs')
  assert.strictEqual(matchSpecPath('services/tendering/specs/ideas.md', roots), null)
  assert.strictEqual(matchSpecPath('services/tendering/src/index.js', roots), null)
})

test('nested roots: the longer specsDir wins the match', () => {
  const dir = tmp()
  writeProducts(dir, {
    products: { outer: { specsDir: 'specs', code: 'OUT' }, inner: { specsDir: 'specs/inner', code: 'INN' } },
    defaultProduct: 'outer',
  })
  const roots = specRoots(dir)
  assert.strictEqual(matchSpecPath('specs/inner/backlog/feat-a/x.md', roots).product, 'inner')
  assert.strictEqual(matchSpecPath('specs/backlog/feat-b/x.md', roots).product, 'outer')
})

test('cross-root lookup: a bare name resolves from either product', () => {
  const dir = tmp()
  writeProducts(dir, TWO)
  mkSpec(dir, 'specs', 'backlog', 'feat-reqs')
  mkSpec(dir, 'services/tendering/specs', 'in-progress', 'chore-skeleton')

  const r = resolveSpec('chore-skeleton', dir, baseConfig())
  assert.strictEqual(r.bucket, 'in-progress')
  assert.strictEqual(r.product, 'tendering')
  assert.strictEqual(r.specsDir, 'services/tendering/specs')
  assert.strictEqual(r.path, path.join(dir, 'services', 'tendering', 'specs', 'in-progress', 'chore-skeleton'))
  assert.strictEqual(r.branch, 'chore/skeleton')

  assert.strictEqual(resolveSpec('feat-reqs', dir, baseConfig()).product, 'ereqs')
  assert.strictEqual(productOf(dir, r.path), 'tendering')
  assert.deepStrictEqual(
    listSpecFolders(dir).map((f) => `${f.product}:${f.folder}`).sort(),
    ['ereqs:feat-reqs', 'tendering:chore-skeleton'],
  )
})

test('a name held by two products fails and names both', () => {
  const dir = tmp()
  writeProducts(dir, TWO)
  mkSpec(dir, 'specs', 'backlog', 'feat-dup')
  mkSpec(dir, 'services/tendering/specs', 'backlog', 'feat-dup')
  assert.throws(
    () => resolveSpec('feat-dup', dir, baseConfig()),
    (err) =>
      err.code === 'SPEC_AMBIGUOUS' &&
      /specs\/backlog\/feat-dup \(ereqs\)/.test(err.message) &&
      /services\/tendering\/specs\/backlog\/feat-dup \(tendering\)/.test(err.message) &&
      err.candidates.length === 2,
  )
})

test('stays silent: a product whose specsDir does not exist yet reads as empty', () => {
  const dir = tmp()
  writeProducts(dir, TWO)
  // Neither services/tendering/specs nor specs/<bucket> exists on disk.
  assert.deepStrictEqual(findInRoots(dir, 'feat-x'), [])
  assert.deepStrictEqual(listSpecFolders(dir), [])
  assert.throws(() => resolveSpec('feat-x', dir, baseConfig()), (err) => err.code === 'SPEC_NOT_FOUND')
})

test('products command lists each product and marks the default', () => {
  const dir = tmp()
  writeProducts(dir, TWO)
  const { code, text } = capture((out) => productsCommand(dir, { out }))
  assert.strictEqual(code, 0)
  assert.match(text, /ereqs\s+ERQ\s+specs\/\s+\(default\)/)
  assert.match(text, /tendering\s+TND\s+services\/tendering\/specs\//)
  const j = capture((out) => productsCommand(dir, { out, json: true }))
  const parsed = JSON.parse(j.text)
  assert.strictEqual(parsed.default, 'ereqs')
  assert.deepStrictEqual(parsed.products.map((p) => p.code), ['ERQ', 'TND'])
})

// ── Refusals: a malformed file is refused whole ─────────────────────────────

for (const [label, value, pattern] of [
  ['invalid JSON', '{ nope', /not valid JSON/],
  ['empty products', { products: {} }, /is empty/],
  ['duplicate code', { products: { a: { specsDir: 'a/specs', code: 'AAA' }, b: { specsDir: 'b/specs', code: 'aaa' } }, defaultProduct: 'a' }, /already used by a/],
  ['code not three letters', { products: { a: { specsDir: 'a/specs', code: 'AB' } } }, /three letters/],
  ['specsDir outside the project', { products: { a: { specsDir: '../elsewhere/specs', code: 'AAA' } } }, /inside the project/],
  ['absolute specsDir', { products: { a: { specsDir: '/abs/specs', code: 'AAA' } } }, /relative to the project/],
  ['specsDir in .core', { products: { a: { specsDir: 'specs/.core/x', code: 'AAA' } } }, /specs\/\.core/],
  ['shared specsDir', { products: { a: { specsDir: 'specs', code: 'AAA' }, b: { specsDir: 'specs/', code: 'BBB' } }, defaultProduct: 'a' }, /share specsDir/],
  ['specsDir inside a bucket', { products: { a: { specsDir: 'specs', code: 'AAA' }, b: { specsDir: 'specs/backlog/b', code: 'BBB' } }, defaultProduct: 'a' }, /inside products\.a's backlog/],
  ['missing default with two', { products: { a: { specsDir: 'a/specs', code: 'AAA' }, b: { specsDir: 'b/specs', code: 'BBB' } } }, /defaultProduct" is required/],
  ['unknown default', { products: { a: { specsDir: 'a/specs', code: 'AAA' } }, defaultProduct: 'z' }, /is not one of: a/],
]) {
  test(`refuses: ${label}`, () => {
    const dir = tmp()
    writeProducts(dir, value)
    assert.throws(() => loadProducts(dir), (err) => err.code === 'PRODUCTS_CONFIG_INVALID' && pattern.test(err.message))
    const { code, text } = capture((out) => productsCommand(dir, { out }))
    assert.strictEqual(code, 1)
    assert.match(text, /products: refused/)
  })
}

test('an unknown product key is refused, not filed under the default', () => {
  const dir = tmp()
  writeProducts(dir, TWO)
  assert.throws(() => specDir(dir, 'nope', 'backlog', 'x'), /unknown product "nope"/)
  assert.throws(() => specDir(tmp(), 'tendering', 'backlog', 'x'), /no products are configured/)
})
