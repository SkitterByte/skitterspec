'use strict'

// feat-hub-followups phase 4: projects the skitterspec CLI has been run in
// are recorded, so the hub's board lists a project Claude Code never ran in.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const projects = require('../src/projects.js')
const { makeRepo, repoFor } = require('./helpers/repo.js')

const BIN = path.join(__dirname, '..', 'bin', 'skitterspec.js')
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p))

function project() {
  const dir = makeRepo({ name: 'skitterspec-registry-', prefix: '', config: { baseBranch: 'main', project: { name: 'reg-proj', category: 'work' } } }).dir
  fs.writeFileSync(path.join(dir, 'specs', '.core', '.skitterspec-manifest.json'), '{}\n')
  return dir
}

test('registry: a recorded project is listed once, however often it is recorded', () => {
  const t = tmp('registry-')
  const file = path.join(t, 'projects.json')
  const dir = project()
  try {
    assert.strictEqual(projects.record(dir, { file }), true)
    assert.strictEqual(projects.record(dir, { file }), false, 'the same day writes nothing')
    projects.record(path.join(dir, '.'), { file, now: new Date(Date.now() + 2 * 86400000) })
    assert.deepStrictEqual(projects.list({ file }), [fs.realpathSync.native(dir)])
  } finally {
    repoFor(dir).cleanup()
    fs.rmSync(t, { recursive: true, force: true })
  }
})

test('stays silent: a recorded folder that is missing, or no longer a project, is skipped and kept', () => {
  const t = tmp('registry-')
  const file = path.join(t, 'projects.json')
  const gone = path.join(t, 'unmounted-disk', 'proj')
  const plain = tmp('registry-plain-')
  try {
    projects.record(gone, { file })
    projects.record(plain, { file })
    assert.deepStrictEqual(projects.list({ file }), [])
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')).projects.map((p) => p.dir)
    assert.strictEqual(kept.length, 2, 'nothing is deleted on an absence')
  } finally {
    fs.rmSync(t, { recursive: true, force: true })
    fs.rmSync(plain, { recursive: true, force: true })
  }
})

test('stays silent: an unreadable registry lists nothing and recording never throws', () => {
  const t = tmp('registry-')
  const file = path.join(t, 'projects.json')
  try {
    fs.writeFileSync(file, '{not json')
    assert.deepStrictEqual(projects.list({ file }), [])
    assert.doesNotThrow(() => projects.record('/nowhere', { file: path.join(t, 'a-file', 'under', 'nothing') }))
  } finally {
    fs.rmSync(t, { recursive: true, force: true })
  }
})

test('registry: under the test runner it is off unless a file is named', () => {
  assert.strictEqual(projects.registryFile({ env: { NODE_TEST_CONTEXT: 'child-v8' } }), null)
  assert.strictEqual(projects.registryFile({ env: { NODE_TEST_CONTEXT: 'child-v8', SKITTERSPEC_PROJECTS_FILE: '/x/p.json' } }), path.resolve('/x/p.json'))
  assert.strictEqual(projects.registryFile({ env: {}, home: '/h' }), path.join('/h', '.skitterspec', 'projects.json'))
})

test('board: a project the CLI recorded is on --all-projects with no Claude Code session in it', () => {
  const t = tmp('registry-')
  const file = path.join(t, 'projects.json')
  const claude = tmp('registry-claude-') // no transcripts at all
  const here = project()
  const other = project()
  try {
    // The board lists specs in flight, so the recorded project needs one.
    fs.mkdirSync(path.join(other, 'specs', 'backlog', 'feat-registered'), { recursive: true })
    fs.writeFileSync(path.join(other, 'specs', 'backlog', 'feat-registered', '00-overview.md'), '# X\n')
    execFileSync('git', ['-C', other, 'add', '-A'])
    execFileSync('git', ['-C', other, 'commit', '-q', '-m', 'add feat-registered'])
    repoFor(other).addWorktree('feat-registered')
    const env = { ...process.env, CLAUDE_CONFIG_DIR: claude, SKITTERSPEC_PROJECTS_FILE: file }
    const before = JSON.parse(execFileSync('node', [BIN, 'status', '--board', '--all-projects', '--json', '--dir', here], { env }).toString())
    // A spec-env command in the other project is what records it.
    // (`resolve` with no spec in flight exits non-zero; the record is made first.)
    try {
      execFileSync('node', [BIN, 'spec-env', 'resolve'], { cwd: other, env, stdio: 'ignore' })
    } catch {
      // expected
    }
    const after = JSON.parse(execFileSync('node', [BIN, 'status', '--board', '--all-projects', '--json', '--dir', here], { env }).toString())
    const specs = (b) => Object.values(b.groups).flat().map((r) => r.spec)
    assert.ok(!specs(before).includes('feat-registered'), 'not listed before it was recorded')
    assert.ok(specs(after).includes('feat-registered'), 'listed once recorded')
    assert.strictEqual(specs(after).filter((s) => s === 'feat-registered').length, 1, 'listed once')
  } finally {
    for (const d of [here, other]) repoFor(d).cleanup()
    fs.rmSync(t, { recursive: true, force: true })
    fs.rmSync(claude, { recursive: true, force: true })
  }
})
