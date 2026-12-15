'use strict'

/**
 * The verdict envelope (feat-hub-relay-ready phase 2): what a pass was given
 * against (`phase`, `head`) and which press it is (`passId`).
 *
 * Two things it must do and one it must never do. A press delivered twice
 * gets one code. A pass for work that moved on is refused at claim and left
 * pending. And a pass with no envelope, or a spec whose state cannot be read,
 * claims exactly as it did before any of this existed.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { run } = require('../src/cli.js')
const {
  emptyPending,
  readPending,
  writePending,
  addPending,
  claimPending,
  readNotes,
  validateNotesBlob,
  passStale,
  pageEnvelope,
} = require('../src/env/review.js')
const { receivePass } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')

const blobOf = (over = {}) => ({ version: 1, spec: 'feat-alpha', accepted: [], unaccepted: [], comments: [], ...over })
const HEAD_A = 'a'.repeat(40)
const HEAD_B = 'b'.repeat(40)

// --- validation -------------------------------------------------------------

test('the envelope is optional, and read back when present', () => {
  const none = validateNotesBlob(blobOf(), 'feat-alpha')
  assert.deepStrictEqual([none.phase, none.head, none.passId], [null, null, null])
  const some = validateNotesBlob(blobOf({ phase: 2, head: HEAD_A, passId: 'k1-abc' }), 'feat-alpha')
  assert.deepStrictEqual([some.phase, some.head, some.passId], [2, HEAD_A, 'k1-abc'])
})

test('a malformed envelope field is refused by name, never dropped', () => {
  assert.throws(() => validateNotesBlob(blobOf({ phase: 'two' }), 'feat-alpha'), /phase "two" is not a phase number/)
  assert.throws(() => validateNotesBlob(blobOf({ phase: 0 }), 'feat-alpha'), /not a phase number/)
  assert.throws(() => validateNotesBlob(blobOf({ head: 'main' }), 'feat-alpha'), /head "main" is not a commit/)
  assert.throws(() => validateNotesBlob(blobOf({ passId: 'x'.repeat(121) }), 'feat-alpha'), /passId is not a press id/)
  assert.throws(() => validateNotesBlob(blobOf({ passId: '../etc' }), 'feat-alpha'), /passId is not a press id/)
})

// --- one press, one code ----------------------------------------------------

test('a press delivered twice gets its first code back and mints nothing', () => {
  let n = 0
  const mint = () => String(++n).padStart(6, '0')
  const first = addPending(emptyPending('feat-alpha'), { blob: blobOf(), at: 't1', render: 'R1', passId: 'p1' }, mint)
  const again = addPending(first.pending, { blob: blobOf(), at: 't2', render: 'R1', passId: 'p1' }, mint)
  assert.strictEqual(again.code, first.code)
  assert.strictEqual(again.repeat, 'waiting')
  assert.strictEqual(again.pending, first.pending, 'the store is unchanged')
  assert.strictEqual(n, 1)
})

test('a press already claimed is spent: a resend mints nothing and is no pass', () => {
  const held = addPending(emptyPending('feat-alpha'), { blob: blobOf(), at: 't1', render: 'R1', passId: 'p1' })
  const claimed = claimPending(held.pending, held.code)
  assert.deepStrictEqual(claimed.pending.spent, ['p1'])
  const resent = addPending(claimed.pending, { blob: blobOf(), at: 't2', render: 'R1', passId: 'p1' })
  assert.strictEqual(resent.repeat, 'spent')
  assert.strictEqual(resent.code, null)
  assert.strictEqual(resent.pending.passes.length, 0)
})

test('a press replaced by a later one from its page cannot come back late', () => {
  const a = addPending(emptyPending('feat-alpha'), { blob: blobOf({ verdict: 'commit' }), at: 't1', render: 'R1', passId: 'pa' })
  const b = addPending(a.pending, { blob: blobOf({ verdict: 'changes' }), at: 't2', render: 'R1', passId: 'pb' })
  const late = addPending(b.pending, { blob: blobOf({ verdict: 'commit' }), at: 't3', render: 'R1', passId: 'pa' })
  assert.strictEqual(late.repeat, 'spent')
  assert.strictEqual(late.pending.passes.length, 1)
  assert.strictEqual(late.pending.passes[0].blob.verdict, 'changes', 'the later press stands')
})

test('stays silent: a pass with no id supersedes and mints exactly as before', () => {
  const a = addPending(emptyPending('feat-alpha'), { blob: blobOf(), at: 't1', render: 'R1' })
  const b = addPending(a.pending, { blob: blobOf(), at: 't2', render: 'R1' })
  assert.strictEqual(b.repeat, null)
  assert.strictEqual(b.pending.passes.length, 1)
  assert.strictEqual('spent' in b.pending, false, 'no key a store never had')
  assert.strictEqual('passId' in b.pending.passes[0], false)
})

test('the spent list is capped, keeping the newest', () => {
  let pending = emptyPending('feat-alpha')
  for (let i = 0; i < 130; i++) {
    const held = addPending(pending, { blob: blobOf(), at: 't', render: `R${i}`, passId: `p${i}` })
    pending = claimPending(held.pending, held.code).pending
  }
  assert.strictEqual(pending.spent.length, 100)
  assert.strictEqual(pending.spent[99], 'p129')
  assert.strictEqual(pending.spent.includes('p0'), false)
})

// --- stale --------------------------------------------------------------------

test('a pass is stale only when a present phase or commit differs', () => {
  assert.strictEqual(passStale({ phase: 1, head: HEAD_A }, { phase: 1, head: HEAD_A }), null)
  assert.match(passStale({ phase: 1, head: HEAD_A }, { phase: 2, head: HEAD_A }).why, /given against phase 1, and the spec is now at phase 2/)
  assert.match(passStale({ phase: 1, head: HEAD_A }, { phase: 1, head: HEAD_B }).why, /commit aaaaaaaaaaaa.*commit bbbbbbbbbbbb/)
  assert.strictEqual(passStale({ head: HEAD_A.slice(0, 12) }, { head: HEAD_A }), null, 'an abbreviated sha is the same commit')
})

test('stays silent: every cannot-tell claims as before', () => {
  assert.strictEqual(passStale({ phase: null, head: null }, { phase: 2, head: HEAD_B }), null, 'an older page')
  assert.strictEqual(passStale({ phase: 1, head: HEAD_A }, { phase: null, head: null }), null, 'a spec it cannot read')
  assert.strictEqual(passStale(null, { phase: 1 }), null)
})

test('a page carries a head only when it reads the spec’s own worktree', () => {
  const headOf = () => `${HEAD_A}\n`
  assert.deepStrictEqual(pageEnvelope({ readFrom: '/w/alpha', worktreePath: '/w/alpha/', headOf, phase: 2 }), { head: HEAD_A, phase: 2 })
  assert.strictEqual(pageEnvelope({ readFrom: '/repo', worktreePath: '/w/alpha', headOf }).head, null, 'live: read from the primary checkout')
  assert.strictEqual(pageEnvelope({ readFrom: '/w/alpha', worktreePath: '/w/alpha', headOf: () => null }).head, null)
  assert.strictEqual(pageEnvelope({ readFrom: '/w/alpha', worktreePath: '/w/alpha', headOf: () => { throw new Error('x') } }).head, null)
})

test('a page’s phase is the one asked for, else the armed gate’s, else none', () => {
  const base = { readFrom: null, worktreePath: null }
  assert.strictEqual(pageEnvelope({ ...base, phase: 3, gate: { armed: true, phase: 2 } }).phase, 3)
  assert.strictEqual(pageEnvelope({ ...base, gate: { armed: true, phase: 2 } }).phase, 2)
  assert.strictEqual(pageEnvelope({ ...base, gate: { armed: false, phase: 2 } }).phase, null, 'a cleared gate names nothing')
  // `review arm --phase 2` records the flag as typed.
  assert.strictEqual(pageEnvelope({ ...base, gate: { armed: true, phase: '2' } }).phase, 2)
  assert.strictEqual(pageEnvelope({ ...base, phase: '3' }).phase, 3)
  assert.strictEqual(pageEnvelope({ ...base, gate: { armed: true, phase: 'two' } }).phase, null)
})

// --- the real receive and claim -------------------------------------------------

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-envelope-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, review: { reader: 'local', serve: 'never' } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\ntwo\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Stack:** worktree\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'app.js'), 'one\nTWO\n')
  return { dir, wt, spec: { folder: 'feat-alpha', branch: 'feat/alpha', worktreePath: wt } }
}

function cleanup(dir) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

async function runQuiet(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  return out
}

const review = (dir, ...extra) => runQuiet(['spec-env', 'review', 'feat-alpha', '--dir', dir, ...extra])
const outPath = (dir) => path.join(dir, '.spec-env', 'reviews', 'feat-alpha.html')

function hold(dir, blob, { render = 'R1', passId = null } = {}) {
  const out = outPath(dir)
  const { pending } = readPending(out, 'feat-alpha')
  const added = addPending(pending, { blob, at: '2020-01-01T00:00:00.000Z', render, passId })
  writePending(out, added.pending)
  return added.code
}

test('receive: a resent press answers with its first code, then spent once claimed', async () => {
  const { dir, spec } = scaffold()
  try {
    const { config } = loadEnvConfig(dir)
    const pass = blobOf({ generatedAt: 'R1', verdict: 'commit', passId: 'press-1' })
    const first = receivePass(dir, config, spec, pass)
    const again = receivePass(dir, config, spec, pass)
    assert.strictEqual(again.code, first.code)
    assert.strictEqual(again.state, 'waiting')
    assert.strictEqual(readPending(outPath(dir), 'feat-alpha').pending.passes.length, 1)

    await review(dir, '--claim', first.code)
    const late = receivePass(dir, config, spec, pass)
    assert.deepStrictEqual([late.code, late.state], [null, 'spent'])
    assert.strictEqual(readPending(outPath(dir), 'feat-alpha').pending.passes.length, 0, 'nothing to claim twice')
  } finally {
    cleanup(dir)
  }
})

test('claim: a pass for a commit the spec has moved past is refused and stays pending', async () => {
  const { dir } = scaffold()
  try {
    await review(dir)
    const code = hold(dir, blobOf({ verdict: 'commit', head: 'f'.repeat(40) }))
    const said = await review(dir, '--claim', code)
    assert.match(said, new RegExp(`pass ${code} not claimed — this pass was given against commit ffffffffffff`))
    assert.match(said, /It stays pending/)
    assert.match(said, new RegExp(`--drop ${code}`))
    assert.strictEqual(readPending(outPath(dir), 'feat-alpha').pending.passes[0].code, code)
    assert.strictEqual((readNotes(outPath(dir), 'feat-alpha').notes.decisions || []).length, 0, 'no verdict was taken')
  } finally {
    cleanup(dir)
  }
})

test('claim: a pass for an earlier phase than the armed gate is refused', async () => {
  const { dir, wt } = scaffold()
  try {
    await review(dir)
    await runQuiet(['spec-env', 'review', 'arm', 'feat-alpha', '--phase', '2', '--dir', dir])
    const code = hold(dir, blobOf({ verdict: 'commit', phase: 1, head: git(wt, 'rev-parse', 'HEAD') }))
    const said = await review(dir, '--claim', code)
    assert.match(said, /given against phase 1, and the spec is now at phase 2/)
    assert.strictEqual(readPending(outPath(dir), 'feat-alpha').pending.passes.length, 1)
  } finally {
    cleanup(dir)
  }
})

test('claim: a current pass claims, and its decision records the press id', async () => {
  const { dir, wt } = scaffold()
  try {
    await review(dir)
    await runQuiet(['spec-env', 'review', 'arm', 'feat-alpha', '--phase', '1', '--dir', dir])
    const code = hold(dir, blobOf({ verdict: 'commit', phase: 1, head: git(wt, 'rev-parse', 'HEAD'), passId: 'press-9' }), { passId: 'press-9' })
    const json = JSON.parse(await review(dir, '--claim', code, '--json'))
    assert.strictEqual(json.claimed.code, code)
    assert.strictEqual('passId' in json.claimed, false, 'the printed payload keeps its shape')
    const decisions = readNotes(outPath(dir), 'feat-alpha').notes.decisions
    assert.strictEqual(decisions[decisions.length - 1].passId, 'press-9')
  } finally {
    cleanup(dir)
  }
})

test('stays silent: a pass with no envelope claims exactly as before', async () => {
  const { dir } = scaffold()
  try {
    await review(dir)
    await runQuiet(['spec-env', 'review', 'arm', 'feat-alpha', '--phase', '3', '--dir', dir])
    const code = hold(dir, blobOf({ verdict: 'commit' }))
    const json = JSON.parse(await review(dir, '--claim', code, '--json'))
    assert.strictEqual(json.claimed.code, code)
    assert.strictEqual(json.verdict.honoured, true)
    assert.strictEqual('passId' in readNotes(outPath(dir), 'feat-alpha').notes.decisions[0], false)
  } finally {
    cleanup(dir)
  }
})

test('the page a phase ends on carries its phase and the worktree’s head', async () => {
  const { dir, wt } = scaffold()
  try {
    const json = JSON.parse(await review(dir, '--phase', '1', '--json'))
    const html = fs.readFileSync(outPath(dir), 'utf8')
    const head = git(wt, 'rev-parse', 'HEAD')
    assert.match(html, new RegExp(`"head":"${head}"`))
    assert.match(html, /"phase":1[,}]/)
    assert.ok(json, 'rendered')
  } finally {
    cleanup(dir)
  }
})

// bug-review-press-after-verdict: a verdict sent from the thread is claimed,
// the spec lands and is torn down, and a press on the review page rendered
// BEFORE that verdict still mints a pass. Nobody will ever claim it, so the
// page spins, then says it is still waiting to be picked up.
test('receive: a press from a page rendered before the claimed verdict mints nothing', async () => {
  const { dir, spec } = scaffold()
  try {
    const { config } = loadEnvConfig(dir)
    const rendered = new Date(Date.now() - 60_000).toISOString()
    // The thread's reply box sends the verdict, and the session claims it.
    const thread = receivePass(dir, config, spec, blobOf({ verdict: 'commit', passId: 'reply-1-abc' }))
    await review(dir, '--claim', thread.code)
    // The review page, rendered a minute before that claim, is pressed now.
    const late = receivePass(dir, config, spec, blobOf({ generatedAt: rendered, verdict: 'commit', passId: 'page-1' }))
    assert.deepStrictEqual([late.code, late.state], [null, 'decided'])
    assert.strictEqual(readPending(outPath(dir), 'feat-alpha').pending.passes.length, 0, 'no pass for nobody to claim')
  } finally {
    cleanup(dir)
  }
})

test('receive stays open: a page rendered after the last verdict takes a press as ever', async () => {
  const { dir, spec } = scaffold()
  try {
    const { config } = loadEnvConfig(dir)
    const thread = receivePass(dir, config, spec, blobOf({ verdict: 'commit', passId: 'reply-2-abc' }))
    await review(dir, '--claim', thread.code)
    const fresh = receivePass(dir, config, spec, blobOf({ generatedAt: new Date(Date.now() + 1000).toISOString(), verdict: 'commit', passId: 'page-2' }))
    assert.match(String(fresh.code), /^\d{6}$/)
    // A render with no timestamp (an older page) cannot be placed: take it.
    const old = receivePass(dir, config, spec, blobOf({ generatedAt: 'R1', verdict: 'commit', passId: 'page-3' }))
    assert.match(String(old.code), /^\d{6}$/)
  } finally {
    cleanup(dir)
  }
})
