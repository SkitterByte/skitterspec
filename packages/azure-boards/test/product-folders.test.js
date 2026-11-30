'use strict'

// feat-product-specs-dirs phase 3: once a base `specs/.core/products.json`
// gives each product its own specs folder, a spec's FOLDER decides the Azure
// area its items are filed in, and its `Product:` header only cross-checks it.
// A project with `azure.products` and no products.json is covered, unchanged,
// by product-area.test.js.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { specSync } = require('../src/cli-sync.js')
const { CONFIG_FILE } = require('../src/config.js')

const ORG = 'https://dev.azure.com/acme'
const PROJECT = 'web'
const AREAS = { ereqs: { areaPath: 'web\\eReqs' }, tendering: { areaPath: 'web\\Tendering' } }
const BASE = {
  products: { ereqs: { specsDir: 'specs', code: 'ERQ' }, tendering: { specsDir: 'services/tendering/specs', code: 'TND' } },
  defaultProduct: 'ereqs',
}
const TND = path.join('services', 'tendering', 'specs')

function repo({ base = BASE, azure = { products: AREAS }, specsDir = TND, header = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'azure-folders-'))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify({ azure: { orgUrl: ORG, project: PROJECT, ...azure } }))
  if (base) fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(base))
  const spec = path.join(dir, specsDir, 'in-progress', 'feat-demo')
  fs.mkdirSync(spec, { recursive: true })
  fs.writeFileSync(path.join(spec, '00-overview.md'), `# Demo\n\n${header ? `> **Product:** ${header}\n\n` : ''}## Problem\n\nBody.\n`)
  fs.writeFileSync(path.join(spec, '01-outbox.md'), '# Phase 1 — Outbox 🔄\n\n**Goal:** a place.\n')
  return dir
}

class Sink {
  constructor() {
    this.text = ''
  }
  write(s) {
    this.text += s
  }
}

async function run(args, dir) {
  const out = new Sink()
  const err = new Sink()
  const code = await specSync(args, { cwd: dir, out, err, env: {} })
  return { code, out: out.text, err: err.text }
}

const plan = (dir) => run(['plan', 'feat-demo', '--skip-state-check', '--json'], dir)

test('a spec in a product folder is filed in that product\'s area with no header', async () => {
  const p = await plan(repo())
  assert.strictEqual(p.code, 0, p.out + p.err)
  assert.strictEqual(JSON.parse(p.out).issue.placement, 'web\\Tendering')
})

test('the folder wins over a disagreeing header, and the plan warns', async () => {
  const p = await plan(repo({ header: 'ereqs' }))
  assert.strictEqual(p.code, 0, p.out + p.err)
  assert.strictEqual(JSON.parse(p.out).issue.placement, 'web\\Tendering')
  assert.match(p.err, /Product: ereqs — but the spec sits in tendering's folder/)
})

test('stays silent: a matching header, by key or code, warns nothing', async () => {
  for (const header of ['tendering', 'TND']) {
    const p = await plan(repo({ header }))
    assert.strictEqual(p.code, 0, p.out + p.err)
    assert.doesNotMatch(p.err, /Product:/)
  }
})

test('stays silent: base products with no azure.products place nothing, as before', async () => {
  const p = await plan(repo({ azure: {} }))
  assert.strictEqual(p.code, 0, p.out + p.err)
  assert.strictEqual(JSON.parse(p.out).issue.placement, undefined)
})

test('a product folder with no azure.products entry refuses the plan', async () => {
  const p = await plan(repo({ azure: { products: { ereqs: AREAS.ereqs } } }))
  assert.notStrictEqual(p.code, 0)
  assert.match(p.out + p.err, /unknown product "tendering"/)
})

test('spec-sync products shows code and folder, and warns on a one-sided key', async () => {
  const dir = repo({ azure: { products: { ereqs: AREAS.ereqs, legacy: { areaPath: 'web\\Old' } } } })
  const r = await run(['products', '--json'], dir)
  assert.strictEqual(r.code, 0)
  const j = JSON.parse(r.out)
  const ereqs = j.products.find((p) => p.key === 'ereqs')
  assert.deepStrictEqual(ereqs, { key: 'ereqs', areaPath: 'web\\eReqs', code: 'ERQ', specsDir: 'specs' })
  assert.ok(j.warnings.some((w) => /azure\.products\.legacy is not a product/.test(w)))
  assert.ok(j.warnings.some((w) => /product tendering .* has no azure\.products entry/.test(w)))
})

test('spec-sync products stays silent without a base products.json', async () => {
  const r = await run(['products', '--json'], repo({ base: null, specsDir: 'specs' }))
  const j = JSON.parse(r.out)
  assert.ok(!('warnings' in j))
  assert.ok(!('code' in j.products[0]))
})
