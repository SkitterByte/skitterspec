'use strict'

// feat-product-specs-dirs phase 4: per-product placement in GitHub (a label,
// plus an optional board single-select), Linear (a project) and Jira (a
// component), through sync-core's `remote.placement` hook. Each provider:
// the hook answers from the spec's folder, a create carries the placement, a
// move swaps it and keeps the team's own labels/components, an unknown product
// refuses, and a config without `<provider>.products` sends nothing.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { swapProductValue, parseProducts, specSyncProductsFor } = require('../src/placement.js')

const gh = require('@skitterbyte/skitterspec-provider-github/src/cli-sync.js')
const { loadGithubConfig, CONFIG_FILE: GH_FILE } = require('@skitterbyte/skitterspec-provider-github/src/config.js')
const jira = require('@skitterbyte/skitterspec-provider-jira/src/cli-sync.js')
const { loadJiraConfig, CONFIG_FILE: JIRA_FILE } = require('@skitterbyte/skitterspec-provider-jira/src/config.js')
const linear = require('@skitterbyte/skitterspec-provider-linear/src/cli-sync.js')
const { loadLinearConfig, CONFIG_FILE: LINEAR_FILE } = require('@skitterbyte/skitterspec-provider-linear/src/config.js')

const TND = 'services/tendering/specs'
const BASE = {
  products: { ereqs: { specsDir: 'specs', code: 'ERQ' }, tendering: { specsDir: TND, code: 'TND' } },
  defaultProduct: 'ereqs',
}

function repo(file, providerConfig, { base = BASE, specsDir = TND, header = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'placement-'))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, file), JSON.stringify(providerConfig))
  if (base) fs.writeFileSync(path.join(dir, 'specs', '.core', 'products.json'), JSON.stringify(base))
  const spec = path.join(dir, ...specsDir.split('/'), 'in-progress', 'feat-demo')
  fs.mkdirSync(spec, { recursive: true })
  fs.writeFileSync(path.join(spec, '00-overview.md'), `# Demo\n\n${header ? `> **Product:** ${header}\n\n` : ''}## Problem\n\nBody.\n`)
  fs.writeFileSync(path.join(spec, '01-a.md'), '# Phase 1 — A ⬜\n\n**Goal:** a.\n')
  return { dir, spec }
}

// ── the shared helpers ──────────────────────────────────────────────────────

test('swapProductValue drops other products, adds this one, keeps the rest', () => {
  assert.deepStrictEqual(swapProductValue(['spec', 'eReqs', 'urgent'], ['ereqs', 'tendering'], 'tendering'), ['spec', 'urgent', 'tendering'])
  assert.strictEqual(swapProductValue(['spec', 'tendering'], ['ereqs', 'tendering'], 'Tendering'), null, 'already there: unchanged')
  assert.strictEqual(swapProductValue(null, ['ereqs'], 'ereqs'), null, 'an unread list is never overwritten')
})

test('parseProducts keeps entries with the required field, trimmed', () => {
  assert.deepStrictEqual(parseProducts({ a: { label: ' A ', option: 'Opt' }, b: { option: 'x' }, c: 'nope' }, { required: 'label', optional: ['option'] }), {
    a: { label: 'A', option: 'Opt' },
  })
})

// ── GitHub: a label, and a board option ─────────────────────────────────────

const GH = { github: { owner: 'o', repo: 'r', project: 1, products: { ereqs: { label: 'eReqs', option: 'eReqs' }, tendering: { label: 'Tendering', option: 'Tendering' } }, productField: 'Product' } }

function fakeGithub(existing = {}) {
  const calls = []
  return {
    calls,
    async createIssue(input) {
      calls.push(['createIssue', input])
      return { id: 'I1', identifier: '#1', url: 'u' }
    },
    async createSubIssue(parent, input) {
      calls.push(['createSubIssue', input])
      return { id: 'I2', identifier: '#2', url: 'u' }
    },
    async readIssue(ref) {
      return existing[ref] || null
    },
    async updateIssue(ref, updates) {
      calls.push(['updateIssue', ref, updates])
      return {}
    },
    async setFieldOption(issue, field, option) {
      calls.push(['setFieldOption', field, option])
      return { changed: true }
    },
  }
}

test('github: the hook answers the folder\'s label; a header cannot override it', () => {
  const { dir, spec } = repo(GH_FILE, GH, { header: 'ereqs' })
  const { config } = loadGithubConfig(dir)
  assert.strictEqual(config.remote.placement(spec), 'Tendering')
})

test('github: a create carries the label and sets the board option', async () => {
  const { dir, spec } = repo(GH_FILE, GH)
  const { config } = loadGithubConfig(dir)
  const adapter = fakeGithub()
  const ops = gh.applyOps({ adapter, config, snapshotDir: spec })
  await ops.mintIssue({ title: 'Demo', issue: { placement: 'Tendering' } })
  await ops.mintSubIssue('#1', { name: 'A', goal: 'g', placement: 'Tendering' })
  assert.ok(adapter.calls[0][1].labels.includes('Tendering'))
  assert.ok(adapter.calls.some((c) => c[0] === 'createSubIssue' && c[1].labels.includes('Tendering')))
  assert.deepStrictEqual(adapter.calls.filter((c) => c[0] === 'setFieldOption').map((c) => c.slice(1)), [['Product', 'Tendering'], ['Product', 'Tendering']])
})

test('github: a move swaps the product label and keeps the team\'s labels', async () => {
  const { dir, spec } = repo(GH_FILE, GH)
  const { config } = loadGithubConfig(dir)
  const adapter = fakeGithub({ I2: { id: 'I2', labels: ['phase', 'eReqs', 'blocked'] } })
  const ops = gh.applyOps({ adapter, config, snapshotDir: spec })
  await ops.updateIssue({ id: 'I1', labels: ['spec', 'eReqs', 'customer'] }, { placement: 'Tendering' })
  await ops.updateSubIssue({ id: 'I2', placement: 'Tendering' })
  const updates = adapter.calls.filter((c) => c[0] === 'updateIssue')
  assert.deepStrictEqual(updates[0][2].labels, ['spec', 'customer', 'Tendering'])
  assert.deepStrictEqual(updates[1][2].labels, ['phase', 'blocked', 'Tendering'])
})

test('github stays silent: without github.products nothing is placed or sent', async () => {
  const { dir, spec } = repo(GH_FILE, { github: { owner: 'o', repo: 'r', project: 1 } })
  const { config } = loadGithubConfig(dir)
  assert.strictEqual(config.remote.placement(spec), undefined)
  const adapter = fakeGithub()
  await gh.applyOps({ adapter, config, snapshotDir: spec }).mintIssue({ title: 'Demo', issue: {} })
  assert.deepStrictEqual(adapter.calls.map((c) => c[0]), ['createIssue'])
})

test('github: a product github.products does not list refuses', () => {
  const { dir, spec } = repo(GH_FILE, { github: { owner: 'o', repo: 'r', project: 1, products: { ereqs: { label: 'eReqs' } } } })
  const { config } = loadGithubConfig(dir)
  assert.throws(() => config.remote.placement(spec), /unknown product "tendering" — .*github\.products has: ereqs/)
})

// ── Jira: a component ───────────────────────────────────────────────────────

const JIRA = { jira: { siteUrl: 'https://x.atlassian.net', projectKey: 'ER', products: { ereqs: { component: 'eReqs' }, tendering: { component: 'Tendering' } } } }

function fakeJira(existing = {}) {
  const calls = []
  return {
    calls,
    async createIssue(input) {
      calls.push(['createIssue', input])
      return { id: '1', identifier: 'ER-1', url: 'u' }
    },
    async createSubIssue(parent, input) {
      calls.push(['createSubIssue', input])
      return { id: '2', identifier: 'ER-2', url: 'u' }
    },
    async readIssue(ref) {
      return existing[ref] || null
    },
    async updateIssue(ref, updates) {
      calls.push(['updateIssue', ref, updates])
      return {}
    },
  }
}

test('jira: the hook answers the folder\'s component; a create carries it', async () => {
  const { dir, spec } = repo(JIRA_FILE, JIRA)
  const { config } = loadJiraConfig(dir)
  assert.strictEqual(config.remote.placement(spec), 'Tendering')
  const adapter = fakeJira()
  const ops = jira.applyOps({ adapter, config, snapshotDir: spec })
  await ops.mintIssue({ title: 'Demo', issue: { placement: 'Tendering' } })
  await ops.mintSubIssue('ER-1', { name: 'A', goal: 'g', placement: 'Tendering' })
  assert.deepStrictEqual(adapter.calls[0][1].extraFields, { components: [{ name: 'Tendering' }] })
  assert.deepStrictEqual(adapter.calls[1][1].extraFields, { components: [{ name: 'Tendering' }] })
})

test('jira: a move swaps the product component and keeps the team\'s', async () => {
  const { dir, spec } = repo(JIRA_FILE, JIRA)
  const { config } = loadJiraConfig(dir)
  const adapter = fakeJira({ 'ER-1': { components: ['eReqs', 'API'] }, 'ER-2': null })
  const ops = jira.applyOps({ adapter, config, snapshotDir: spec })
  await ops.updateIssue({ identifier: 'ER-1' }, { placement: 'Tendering' })
  await ops.updateSubIssue({ id: 'ER-2', placement: 'Tendering' })
  const updates = adapter.calls.filter((c) => c[0] === 'updateIssue')
  assert.deepStrictEqual(updates[0][2].extraFields.components, [{ name: 'API' }, { name: 'Tendering' }])
  assert.strictEqual(updates.length, 1, 'a sub-task whose components could not be read is left alone')
})

test('jira stays silent: without jira.products nothing is placed', () => {
  const { dir, spec } = repo(JIRA_FILE, { jira: { siteUrl: 'https://x.atlassian.net', projectKey: 'ER' } })
  assert.strictEqual(loadJiraConfig(dir).config.remote.placement(spec), undefined)
})

// ── Linear: a project ───────────────────────────────────────────────────────

const LIN = { linear: { teamId: 'T1', products: { ereqs: { projectId: 'P-ereqs' }, tendering: { projectId: 'P-tender' } } } }

test('linear: the hook answers the folder\'s project; stays silent without products', () => {
  const a = repo(LINEAR_FILE, LIN)
  assert.strictEqual(loadLinearConfig(a.dir).config.remote.placement(a.spec), 'P-tender')
  const b = repo(LINEAR_FILE, { linear: { teamId: 'T1' } })
  assert.strictEqual(loadLinearConfig(b.dir).config.remote.placement(b.spec), undefined)
})

test('linear: apply files the issue and its sub-issue in the product\'s project', async () => {
  const { dir } = repo(LINEAR_FILE, LIN)
  const log = []
  let seq = 0
  const adapter = {
    async listIssueStates() {
      return [{ id: 's1', name: 'Backlog' }, { id: 's2', name: 'In Progress' }, { id: 's3', name: 'Done' }, { id: 's4', name: 'Canceled' }]
    },
    async createIssue(input) {
      log.push(['createIssue', input])
      seq++
      return { id: `u${seq}`, identifier: `SKI-${seq}`, url: 'u', title: input.title, description: input.description }
    },
    async createSubIssue(parentId, input) {
      return adapter.createIssue({ ...input, parentId })
    },
    async updateIssue(id, input) {
      log.push(['updateIssue', id, input])
      return { id, ...input }
    },
    async readIssue() {
      return null
    },
  }
  const plan = {
    issue: { description: '# Demo', state: 'in-progress', placement: 'P-tender' },
    subIssues: { create: [{ ref: '01-a', name: 'A', goal: 'g', state: 'backlog', placement: 'P-tender' }], update: [] },
  }
  const planFile = path.join(dir, 'plan.json')
  fs.writeFileSync(planFile, JSON.stringify(plan))
  const code = await linear.specSync(['apply', 'feat-demo', '--plan', planFile], {
    cwd: dir,
    out: { write: () => {}, isTTY: true },
    err: { write: () => {} },
    env: { LINEAR_API_KEY: 'lin_api_test' },
    adapter,
  })
  assert.strictEqual(code, 0)
  assert.deepStrictEqual(log.filter((c) => c[0] === 'createIssue').map((c) => c[1].projectId), ['P-tender', 'P-tender'])
})

// ── spec-sync products ──────────────────────────────────────────────────────

test('spec-sync products lists placements beside base codes and warns one-sided keys', () => {
  const { dir } = repo(GH_FILE, GH)
  let text = ''
  specSyncProductsFor({ dir, products: { ereqs: { label: 'eReqs' }, old: { label: 'Old' } }, field: 'label', label: 'github.products', program: 'spec-sync', flags: { json: true }, out: { write: (s) => (text += s) } })
  const j = JSON.parse(text)
  assert.deepStrictEqual(j.products[0], { key: 'ereqs', label: 'eReqs', code: 'ERQ', specsDir: 'specs' })
  assert.ok(j.warnings.some((w) => /github\.products\.old is not a product/.test(w)))
  assert.ok(j.warnings.some((w) => /product tendering .* has no github\.products entry/.test(w)))
})
