'use strict'

// feat-product-specs-dirs phase 3: the provider-neutral spec readers —
// provider-kit's listing, branch lookup and plan warnings, and sync-core's
// linked epic/incident and summary path — across product specs folders.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { makeSpecHelpers } = require('../src/specs.js')
const { linkedEpic, linkedIncident } = require('@skitterbyte/skitterspec-sync-core/src/normalize.js')
const { specRelPath, siblingRoots, projectRoots } = require('@skitterbyte/skitterspec-sync-core/src/specroots.js')

const TND = 'services/tendering/specs'
const BASE = {
  products: { ereqs: { specsDir: 'specs', code: 'ERQ' }, tendering: { specsDir: TND, code: 'TND' } },
  defaultProduct: 'ereqs',
}
const config = {
  fields: { identifier: 'github_identifier', url: 'github_url', issueId: 'github_issue_id', assigneeId: 'github_assignee_id', assigneeName: 'github_assignee_name' },
  snapshot: { overviewFile: '00-overview.md' },
}

function repo({ base = BASE } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-folders-'))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  if (base) fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(base))
  return dir
}

function spec(dir, specsDir, bucket, name, body = '') {
  const d = path.join(dir, ...specsDir.split('/'), bucket, name)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, '00-overview.md'), `${body}# ${name}\n`)
  return d
}

const helpers = makeSpecHelpers({ program: 'spec-sync' })

test('listSpecs reads every product folder and names each row\'s product', () => {
  const dir = repo()
  spec(dir, 'specs', 'backlog', 'feat-reqs', '---\ngithub_identifier: "#1"\n---\n')
  spec(dir, TND, 'in-progress', 'chore-skeleton')
  const rows = helpers.listSpecs(dir, config)
  assert.deepStrictEqual(rows, [
    { spec: 'chore-skeleton', bucket: 'in-progress', identifier: null, product: 'tendering' },
    { spec: 'feat-reqs', bucket: 'backlog', identifier: '#1', product: 'ereqs' },
  ])
})

test('listSpecs stays silent: a single-root row has no product key', () => {
  const dir = repo({ base: null })
  spec(dir, 'specs', 'backlog', 'feat-x')
  assert.deepStrictEqual(helpers.listSpecs(dir, config), [{ spec: 'feat-x', bucket: 'backlog', identifier: null }])
})

test('a spec under a product folder resolves by name', () => {
  const dir = repo()
  const d = spec(dir, TND, 'backlog', 'chore-skeleton')
  assert.strictEqual(helpers.resolveSnapshotDir('chore-skeleton', dir), d)
})

test('specFromBranch reads a {product} branch through branch.pattern', () => {
  const dir = repo()
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ branch: { pattern: '{type}/{product}/{slug}' } }))
  const d = spec(dir, TND, 'in-progress', 'chore-skeleton')
  assert.strictEqual(helpers.specFromBranch(dir, 'chore/tnd/skeleton').path, d)
  assert.strictEqual(helpers.specFromBranch(dir, 'chore/tnd/nothing'), null)
})

test('specFromBranch stays silent: the default <type>/<slug> split still works', () => {
  const dir = repo({ base: null })
  const d = spec(dir, 'specs', 'backlog', 'feat-x')
  assert.strictEqual(helpers.specFromBranch(dir, 'feat/x').path, d)
})

test('plan warnings name a Product: header the folder disagrees with', () => {
  const dir = repo()
  const d = spec(dir, TND, 'backlog', 'chore-skeleton', '> **Product:** ereqs\n\n')
  const lines = helpers.warningLines(d, config)
  assert.ok(lines.some((l) => /Product: ereqs — but the spec sits in tendering's folder/.test(l)), lines.join('\n'))
  const ok = spec(dir, TND, 'backlog', 'chore-ok', '> **Product:** TND\n\n')
  assert.deepStrictEqual(helpers.warningLines(ok, config), [])
})

test('a linked epic and incident are found in another product\'s folder', () => {
  const dir = repo()
  spec(dir, 'specs', 'backlog', 'epic-tender', '---\ngithub_identifier: "#9"\n---\n')
  spec(dir, 'specs', 'in-progress', 'incident-down', '---\ngithub_identifier: "#7"\n---\n')
  const member = spec(dir, TND, 'backlog', 'chore-skeleton', '> **Epic:** epic-tender\n> **Incident:** incident-down\n\n')
  assert.deepStrictEqual(linkedEpic(member, config), { name: 'epic-tender', identifier: '#9', found: true })
  assert.deepStrictEqual(linkedIncident(member, config), { name: 'incident-down', identifier: '#7', found: true })
})

test('specroots: the summary path is the product folder; single root unchanged', () => {
  const dir = repo()
  const d = spec(dir, TND, 'backlog', 'chore-skeleton')
  assert.strictEqual(specRelPath(d), `${TND}/backlog/chore-skeleton`)
  assert.deepStrictEqual(siblingRoots(d), [path.join(dir, TND), path.join(dir, 'specs')])
  assert.deepStrictEqual(projectRoots(dir).sort(), [path.join(dir, 'specs'), path.join(dir, TND)].sort())

  const plain = repo({ base: null })
  const p = spec(plain, 'specs', 'in-progress', 'feat-x')
  assert.strictEqual(specRelPath(p), 'specs/in-progress/feat-x')
  assert.deepStrictEqual(projectRoots(plain), [path.join(plain, 'specs')])
  // No project marker at all: the old shape, from the folder alone.
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-bare-'))
  const b = path.join(bare, 'specs', 'backlog', 'feat-y')
  fs.mkdirSync(b, { recursive: true })
  assert.strictEqual(specRelPath(b), 'specs/backlog/feat-y')
})
