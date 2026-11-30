'use strict'

/**
 * The engine's lifecycle readers across product roots (feat-product-specs-dirs
 * phase 2), over a two-product fixture: `specs/` (ereqs, ERQ) and
 * `services/tendering/specs/` (tendering, TND). Each block pairs a cross-root
 * case with a stays-silent single-root case, so the byte-for-byte guarantee is
 * pinned beside every change.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { specRoots, IMPLICIT_ROOT, expandProductToken } = require('../src/products.js')
const { classifyDirtyTree } = require('../src/env/classify.js')
const { isNoise, isSpecDocOf } = require('../src/env/review.js')
const { indexSpecTree, epicStatus } = require('../src/env/epic.js')
const { workingTree, worktreeOverview } = require('../src/env/epicread.js')
const { specBranchDocs, refGlobs } = require('../src/env/specbranches.js')
const { readSpecState } = require('../src/env/specstate.js')
const { formatInFlight } = require('../src/env/inflight.js')
const { activeSpecs } = require('../src/gating.js')
const { specPath, lifecycleEvents, branchToSpec } = require('../src/tada/specs.js')
const { knownSpecs, specForTicket } = require('../src/tada/commits.js')
const { resolveSpec } = require('../src/env/resolve.js')
const { run } = require('../src/cli.js')

const TND = 'services/tendering/specs'
const TWO = {
  products: { ereqs: { specsDir: 'specs', code: 'ERQ' }, tendering: { specsDir: TND, code: 'TND' } },
  defaultProduct: 'ereqs',
}

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-prodeng-'))
}

function writeProducts(dir, value = TWO) {
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(value))
}

function mkSpec(dir, specsDir, bucket, name, overview = `# ${name}\n`, phases = {}) {
  const d = path.join(dir, ...specsDir.split('/'), bucket, name)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, '00-overview.md'), overview)
  for (const [f, text] of Object.entries(phases)) fs.writeFileSync(path.join(d, f), text)
  return d
}

function twoProducts() {
  const dir = tmp()
  writeProducts(dir)
  return { dir, roots: specRoots(dir) }
}

// ── classify: the spec's own documents, in any root ─────────────────────────

test('classify: a spec folder under a product root is owned; another spec is foreign', () => {
  const { roots } = twoProducts()
  const config = { specRoots: roots }
  const spec = { folder: 'chore-skeleton' }
  const { owned, foreign } = classifyDirtyTree(
    spec,
    [`${TND}/backlog/chore-skeleton/00-overview.md`, `specs/in-progress/chore-skeleton/01-a.md`, `${TND}/backlog/feat-other/00-overview.md`, 'src/x.js'],
    config,
  )
  assert.deepStrictEqual(owned, [`${TND}/backlog/chore-skeleton/00-overview.md`, 'specs/in-progress/chore-skeleton/01-a.md'])
  assert.deepStrictEqual(foreign, [`${TND}/backlog/feat-other/00-overview.md`, 'src/x.js'])
})

test('classify stays silent: no products, only specs/ is the spec’s', () => {
  const { owned, foreign } = classifyDirtyTree({ folder: 'feat-x' }, ['specs/backlog/feat-x/00-overview.md', `${TND}/backlog/feat-x/00-overview.md`], {})
  assert.deepStrictEqual(owned, ['specs/backlog/feat-x/00-overview.md'])
  assert.deepStrictEqual(foreign, [`${TND}/backlog/feat-x/00-overview.md`])
})

// ── review: what is bookkeeping, and what is the spec's own document ────────

test('review: a product root is bookkeeping, and holds the spec’s documents', () => {
  const { roots } = twoProducts()
  assert.strictEqual(isNoise(`${TND}/backlog/x/00-overview.md`, '', roots), true)
  assert.strictEqual(isNoise('services/tendering/src/a.js', '', roots), false)
  assert.strictEqual(isSpecDocOf(`${TND}/backlog/chore-skeleton/01-a.md`, 'chore-skeleton', '', roots), true)
  assert.strictEqual(isSpecDocOf(`${TND}/backlog/feat-other/01-a.md`, 'chore-skeleton', '', roots), false)
  // Single root: exactly the old rules.
  assert.strictEqual(isNoise(`${TND}/backlog/x/00-overview.md`), false)
  assert.strictEqual(isSpecDocOf('specs/backlog/feat-x/01-a.md', 'feat-x'), true)
})

// ── epic: members across two product folders ────────────────────────────────

test('epic status: an epic whose members sit in two product folders', () => {
  const { roots } = twoProducts()
  const files = {
    'specs/backlog/epic-tender/00-overview.md': '# epic\n> **Type:** Epic\n',
    'specs/complete/chore-shared/00-overview.md': '# a\n> **Epic:** epic-tender\n> **Waits on:** none\n',
    [`${TND}/backlog/chore-skeleton/00-overview.md`]: '# b\n> **Epic:** epic-tender\n> **Waits on:** chore-shared\n',
    [`${TND}/backlog/chore-skeleton/01-a.md`]: '# Phase 1 — a ⬜\n',
  }
  const index = indexSpecTree(Object.keys(files).join('\n'), roots)
  assert.strictEqual(index.get('chore-skeleton').dir, TND)
  assert.deepStrictEqual([...index.get('chore-skeleton').phases.values()], [`${TND}/backlog/chore-skeleton/01-a.md`])
  const status = epicStatus({
    epic: 'epic-tender',
    index,
    readFile: (p) => (p in files ? files[p] : null),
    candidates: Object.keys(files).filter((p) => p.endsWith('00-overview.md') && /Epic:/.test(files[p])),
    roots,
  })
  const members = Object.fromEntries(status.members.map((m) => [m.spec, m]))
  assert.deepStrictEqual(Object.keys(members).sort(), ['chore-shared', 'chore-skeleton'])
  assert.strictEqual(members['chore-skeleton'].waits[0].state, 'met', 'a wait across products is met off the base index')
})

test('epic index stays silent: a product folder is not a spec without products', () => {
  const index = indexSpecTree(`${TND}/backlog/chore-skeleton/00-overview.md\nspecs/backlog/feat-x/00-overview.md`)
  assert.deepStrictEqual([...index.keys()], ['feat-x'])
})

test('epic working tree reads every product folder', () => {
  const { dir } = twoProducts()
  mkSpec(dir, 'specs', 'backlog', 'epic-e', '# e\n')
  mkSpec(dir, TND, 'backlog', 'chore-m', '# m\n> **Epic:** epic-e\n')
  const t = workingTree(dir)
  assert.ok(t.index.has('chore-m'))
  assert.deepStrictEqual(t.candidates, [`${TND}/backlog/chore-m/00-overview.md`])
  const own = worktreeOverview(dir, 'chore-m')
  assert.strictEqual(own.specsDir, TND)
  assert.strictEqual(own.bucket, 'backlog')
})

// ── spec branches: a spec that lives only on its branch, in a product root ──

test('spec branches: a branch-only spec under a product root is found', () => {
  const products = JSON.stringify(TWO)
  const map = {
    'show main:specs/.core/products.json': products,
    'show refs/heads/chore/skeleton:specs/.core/products.json': products,
    'ls-tree -r --name-only main -- services/tendering/specs/complete services/tendering/specs/cancelled specs/complete specs/cancelled': '',
    'for-each-ref --format=%(refname) refs/heads/*/*': 'refs/heads/chore/skeleton',
    'for-each-ref --format=%(refname) refs/remotes/origin/*/*': '',
    'diff --name-only main...refs/heads/chore/skeleton -- services/tendering/specs specs': `${TND}/backlog/chore-skeleton/00-overview.md\n${TND}/backlog/chore-skeleton/01-a.md`,
    'ls-tree -r --name-only refs/heads/chore/skeleton -- services/tendering/specs specs': `${TND}/backlog/chore-skeleton/00-overview.md\n${TND}/backlog/chore-skeleton/01-a.md`,
    [`show refs/heads/chore/skeleton:${TND}/backlog/chore-skeleton/00-overview.md`]: '# s\n',
    [`show refs/heads/chore/skeleton:${TND}/backlog/chore-skeleton/01-a.md`]: '# Phase 1 ⬜\n',
  }
  const git = (argv) => (Object.prototype.hasOwnProperty.call(map, argv.join(' ')) ? map[argv.join(' ')] : null)
  const docs = specBranchDocs(git, {}, 'main')
  assert.strictEqual(docs.length, 1)
  assert.strictEqual(docs[0].folder, 'chore-skeleton')
  assert.strictEqual(docs[0].specsDir, TND)
  assert.strictEqual(docs[0].phases.length, 1)
})

test('ref globs: {product} adds the shape a spec in no product has', () => {
  assert.deepStrictEqual(refGlobs({ branch: { pattern: '{type}/{product}/{slug}' } }), ['*/*/*', '*/*'])
  assert.deepStrictEqual(refGlobs({}), ['*/*'])
})

// ── status: rows carry the product, grouped by code ─────────────────────────

test('spec state: the folder’s product, and a header that disagrees is reported', () => {
  const { dir } = twoProducts()
  mkSpec(dir, TND, 'in-progress', 'chore-skeleton', '# s\n> **Product:** ereqs\n')
  mkSpec(dir, 'specs', 'in-progress', 'feat-reqs', '# r\n> **Product:** ereqs\n')
  const s = readSpecState(dir, 'chore-skeleton')
  assert.strictEqual(s.product, 'tendering')
  assert.strictEqual(s.code, 'TND')
  assert.strictEqual(s.productMismatch, 'ereqs')
  const r = readSpecState(dir, 'feat-reqs')
  assert.strictEqual(r.code, 'ERQ')
  assert.ok(!('productMismatch' in r))
})

test('status groups rows by product code when there are two', () => {
  const rows = [
    { spec: 'feat-reqs', worktree: '/w/reqs', found: true, bucket: 'in-progress', phasesTotal: null, code: 'ERQ', product: 'ereqs' },
    { spec: 'chore-skeleton', worktree: '/w/skel', found: true, bucket: 'in-progress', phasesTotal: null, code: 'TND', product: 'tendering', productMismatch: 'ereqs' },
  ]
  const out = formatInFlight(rows, { dir: '/w' })
  assert.match(out, /ERQ {2}feat-reqs/)
  assert.match(out, /TND {2}chore-skeleton/)
  assert.ok(out.indexOf('ERQ') < out.indexOf('TND'))
  assert.match(out, /Product: header says ereqs, folder says tendering/)
})

test('status stays silent: one product (or none) prints no code', () => {
  const dir = tmp()
  mkSpec(dir, 'specs', 'in-progress', 'feat-x')
  const s = readSpecState(dir, 'feat-x')
  assert.ok(!('product' in s) && !('code' in s), 'an unconfigured project’s state is unchanged')
  const out = formatInFlight([{ spec: 'feat-x', worktree: '/w/x', found: true, bucket: 'in-progress', phasesTotal: null, code: 'ERQ' }], { dir: '/w' })
  assert.match(out, /^ {2}feat-x {2}in-progress$/m)
})

// ── gating reads every root ─────────────────────────────────────────────────

test('gating: active specs from every product, finished ones left out', () => {
  const { dir } = twoProducts()
  mkSpec(dir, 'specs', 'backlog', 'feat-a')
  mkSpec(dir, TND, 'in-progress', 'chore-b')
  mkSpec(dir, TND, 'complete', 'chore-c')
  assert.deepStrictEqual(activeSpecs(dir).map((s) => `${s.bucket}/${s.folder}`).sort(), ['backlog/feat-a', 'in-progress/chore-b'])
})

test('gating stays silent: a product with no folder yet adds nothing', () => {
  const { dir } = twoProducts()
  assert.deepStrictEqual(activeSpecs(dir), [])
})

// ── tada: paths, lifecycle moves and tickets in a product root ──────────────

test('tada: a product root’s moves count, and a rename is a start', () => {
  const { roots } = twoProducts()
  assert.deepStrictEqual(specPath(`${TND}/in-progress/chore-s/01-a.md`, roots), { bucket: 'in-progress', name: 'chore-s', file: '01-a.md' })
  const events = lifecycleEvents(
    { sha: 'abc', files: [{ status: 'R', from: `${TND}/backlog/chore-s/00-overview.md`, path: `${TND}/in-progress/chore-s/00-overview.md` }] },
    () => null,
    [{ key: 'x', code: 'XXX', dir: 'products/x' }, ...roots],
  )
  assert.deepStrictEqual(events, [{ spec: 'chore-s', kind: 'started' }])
  // Single root: a `specs`-segment path is matched anywhere, as before.
  assert.deepStrictEqual(specPath('sub/specs/backlog/feat-x/00-overview.md'), { bucket: 'backlog', name: 'feat-x', file: '00-overview.md' })
  assert.strictEqual(specPath('products/x/backlog/feat-x/00-overview.md'), null)
})

test('tada: known specs and a ticket’s spec come from every root', () => {
  const { roots } = twoProducts()
  const git = (argv) => {
    const key = argv.join(' ')
    if (key.startsWith('ls-tree')) return `${TND}/backlog/chore-s/00-overview.md\nspecs/complete/feat-r/00-overview.md`
    if (key.startsWith('grep')) return `main:${TND}/backlog/chore-s/00-overview.md`
    return null
  }
  assert.deepStrictEqual(knownSpecs(git, ['main'], roots).sort(), ['chore-s', 'feat-r'])
  assert.strictEqual(specForTicket(git, ['main'], '#29', roots), 'chore-s')
})

// ── {product} in branch.pattern ─────────────────────────────────────────────

test('{product}: the code, lower-cased; gone with its separator for no product', () => {
  assert.strictEqual(expandProductToken('{type}/{product}/{slug}', 'TND'), '{type}/tnd/{slug}')
  assert.strictEqual(expandProductToken('{type}/{product}/{slug}', null), '{type}/{slug}')
  assert.strictEqual(expandProductToken('{product}-{type}/{slug}', null), '{type}/{slug}')
  assert.strictEqual(expandProductToken('{type}/{slug}', 'TND'), '{type}/{slug}')

  const { dir } = twoProducts()
  mkSpec(dir, TND, 'backlog', 'chore-skeleton')
  mkSpec(dir, 'specs', 'backlog', 'feat-reqs')
  const config = { worktree: { root: '../{repo}-wt', folderPattern: '{slug}' }, branch: { pattern: '{type}/{product}/{slug}', identifierField: '' } }
  assert.strictEqual(resolveSpec('chore-skeleton', dir, config).branch, 'chore/tnd/skeleton')
  assert.strictEqual(resolveSpec('feat-reqs', dir, config).branch, 'feat/erq/reqs')

  const toSpec = branchToSpec('{type}/{product}/{slug}')
  assert.strictEqual(toSpec('chore/tnd/skeleton'), 'chore-skeleton')
  assert.strictEqual(toSpec('feat/reqs'), 'feat-reqs')
})

test('{product} stays silent: the default pattern’s branches are unchanged', () => {
  const { dir } = twoProducts()
  mkSpec(dir, TND, 'backlog', 'chore-skeleton')
  const config = { worktree: { root: '../{repo}-wt', folderPattern: '{slug}' }, branch: { pattern: '{type}/{slug}', identifierField: '' } }
  assert.strictEqual(resolveSpec('chore-skeleton', dir, config).branch, 'chore/skeleton')
})

// ── up --product: a name another product holds is refused ───────────────────

async function runQuiet(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  const before = process.exitCode
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  const code = process.exitCode
  process.exitCode = before
  return { out, code }
}

function isolated() {
  const { dir } = twoProducts()
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ worktree: { root: '../{repo}-wt', folderPattern: '{slug}' } }))
  return dir
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

test('up --product refuses a name another product already holds', async () => {
  const dir = isolated()
  try {
    mkSpec(dir, 'specs', 'backlog', 'chore-skeleton')
    const { out, code } = await runQuiet(['spec-env', 'up', 'chore-skeleton', '--dir', dir, '--docs', '--product', 'tendering'])
    assert.match(out, /already exists in product ereqs/)
    assert.strictEqual(code, 1)
  } finally {
    cleanup(dir)
  }
})

test('up --product refuses an unknown product', async () => {
  const dir = isolated()
  try {
    const { out, code } = await runQuiet(['spec-env', 'up', 'chore-new', '--dir', dir, '--docs', '--product', 'nope'])
    assert.match(out, /unknown product "nope"/)
    assert.strictEqual(code, 1)
  } finally {
    cleanup(dir)
  }
})

test('up --product on a new name plans the authoring lane and names the folder', async () => {
  const dir = isolated()
  try {
    const { out } = await runQuiet(['spec-env', 'up', 'chore-new', '--dir', dir, '--docs', '--product', 'TND'])
    assert.match(out, /to provision, run:/)
    assert.match(out, /write to: {2}services\/tendering\/specs\/backlog\/chore-new\/ {2}\(product tendering\)/)
  } finally {
    cleanup(dir)
  }
})

test('up without --product is unchanged: no write-to line', async () => {
  const dir = isolated()
  try {
    const { out } = await runQuiet(['spec-env', 'up', 'chore-new', '--dir', dir, '--docs'])
    assert.match(out, /to provision, run:/)
    assert.doesNotMatch(out, /write to:/)
  } finally {
    cleanup(dir)
  }
})

test('implicit root sanity', () => {
  assert.deepStrictEqual(IMPLICIT_ROOT, { key: null, code: null, dir: 'specs' })
})
