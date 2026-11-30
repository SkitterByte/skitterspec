'use strict'

// feat-product-specs-dirs phase 3: the GitHub provider finds, plans and lists
// a spec that sits in a product's own specs folder.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { specSync } = require('../src/cli-sync.js')
const { CONFIG_FILE } = require('../src/config.js')

const TND = path.join('services', 'tendering', 'specs')

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-folders-'))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify({ github: { owner: 'o', repo: 'r', project: 1 } }))
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'products.json'),
    JSON.stringify({ products: { ereqs: { specsDir: 'specs', code: 'ERQ' }, tendering: { specsDir: 'services/tendering/specs', code: 'TND' } }, defaultProduct: 'ereqs' }),
  )
  const spec = path.join(dir, TND, 'backlog', 'chore-skeleton')
  fs.mkdirSync(spec, { recursive: true })
  fs.writeFileSync(path.join(spec, '00-overview.md'), '---\ngithub_identifier: "#12"\n---\n\n# Skeleton\n\n## Problem\n\nBody.\n')
  fs.writeFileSync(path.join(spec, '01-a.md'), '# Phase 1 — A ⬜\n\n**Goal:** a.\n')
  fs.writeFileSync(path.join(dir, 'states.json'), JSON.stringify(['Backlog', 'In Progress', 'Done', 'Cancelled']))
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

test('linked lists a spec from a product folder', async () => {
  const dir = repo()
  const r = await run(['linked', '--json'], dir)
  assert.strictEqual(r.code, 0, r.out + r.err)
  assert.match(r.out, /chore-skeleton/)
  assert.match(r.out, /#12/)
})

test('plan resolves a spec in a product folder by its bare name', async () => {
  const dir = repo()
  const r = await run(['plan', 'chore-skeleton', '--workspace-states', path.join(dir, 'states.json'), '--json'], dir)
  assert.strictEqual(r.code, 0, r.out + r.err)
  const plan = JSON.parse(r.out)
  assert.ok(plan.subIssues, r.out)
})

test('ref answers for a spec in a product folder named outright', async () => {
  const dir = repo()
  const r = await run(['ref', 'chore-skeleton'], dir)
  assert.strictEqual(r.code, 0, r.out + r.err)
  assert.strictEqual(r.out.trim(), '#12')
})
