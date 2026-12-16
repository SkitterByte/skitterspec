'use strict'

/**
 * The `claude` reviewer adapter (feat-auto-review-gate phase 1), against a
 * STUB `claude`: a shell script that records the arguments and stdin it was
 * given, then prints what the test asked for. The suite needs no login, no
 * network and no model.
 *
 * What is under test: the session is read-only by its argument list, the
 * prompt carries the diff, the phase and the criteria, findings become checks,
 * an explicit pass is clean, and every other silence is a review that did not
 * happen.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const claude = require('../src/env/reviewers/claude.js')
const { BUNDLED_ADAPTERS, runReviewer, runReviewers } = require('../src/env/reviewers.js')
const { readReviewer } = require('../src/env/config.js')

const posix = process.platform !== 'win32'

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-claude-rev-'))
}

// A worktree holding a spec folder with an overview and two phases, the first
// done and the second in progress.
function worktree() {
  const root = tmpdir()
  const spec = path.join(root, 'specs', 'in-progress', 'feat-x')
  fs.mkdirSync(spec, { recursive: true })
  fs.writeFileSync(
    path.join(spec, '00-overview.md'),
    '# X\n\n## Acceptance criteria\n\n- It adds (proven by `node --test add.test.js`).\n\n## Decisions\n\n1. Something.\n',
  )
  fs.writeFileSync(path.join(spec, '01-one.md'), '# Phase 1 — One ✅\n\n- [x] Done\n')
  fs.writeFileSync(path.join(spec, '02-two.md'), '# Phase 2 — Two 🔄\n\n- [ ] Add the adder\n')
  return { root, spec }
}

// A stub `claude` that writes its argv (one per line) and stdin beside itself,
// then prints `out` and exits `code`. `sleep` makes it outlive a timeout.
function stub({ out = '', code = 0, sleep = 0 } = {}) {
  const bin = tmpdir()
  const outFile = path.join(bin, 'out.txt')
  fs.writeFileSync(outFile, out)
  const script = [
    '#!/bin/sh',
    `for a in "$@"; do printf '%s\\n' "$a"; done > '${bin}/argv.txt'`,
    `cat > '${bin}/stdin.txt'`,
    sleep ? `sleep ${sleep}` : '',
    `cat '${outFile}'`,
    `exit ${code}`,
    '',
  ].join('\n')
  const file = path.join(bin, 'claude')
  fs.writeFileSync(file, script, { mode: 0o755 })
  return {
    file,
    argv: () => fs.readFileSync(path.join(bin, 'argv.txt'), 'utf8').split('\n').filter(Boolean),
    stdin: () => fs.readFileSync(path.join(bin, 'stdin.txt'), 'utf8'),
  }
}

const files = [{ path: 'src/add.js', patch: 'diff --git a/src/add.js b/src/add.js\n+module.exports = (a, b) => a + b\n' }]
const entry = (extra = {}) => ({ name: 'independent', use: 'claude', command: null, format: null, timeout: 10, ...extra })

function run(fake, wt, extra = {}, ctxExtra = {}) {
  return runReviewer(entry(extra), {
    worktree: wt.root,
    spec: 'feat-x',
    specDir: wt.spec,
    files,
    adapters: BUNDLED_ADAPTERS,
    claude: fake.file,
    ...ctxExtra,
  })
}

/* ==========================================================================
 * Read-only by construction
 * ========================================================================== */

test('the claude adapter is bundled beside coderabbit', () => {
  assert.equal(BUNDLED_ADAPTERS.claude, claude)
  assert.ok(BUNDLED_ADAPTERS.coderabbit)
})

test('the argument list gives the session read and search tools only, and no way to prompt', () => {
  const args = claude.claudeArgs()
  const tools = args[args.indexOf('--tools') + 1].split(',')
  assert.deepEqual(tools, ['Read', 'Grep', 'Glob'])
  for (const forbidden of ['Bash', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'MultiEdit']) {
    assert.ok(!tools.includes(forbidden), `${forbidden} must not be available`)
  }
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk')
  assert.ok(args.includes('--strict-mcp-config'), 'no MCP server may be reachable')
  assert.ok(!args.includes('--mcp-config'), 'and none is configured')
  assert.ok(!args.includes('bypassPermissions') && !args.includes('--dangerously-skip-permissions'))
  assert.ok(args.includes('-p'))
})

test('a model is passed through, and absent leaves the CLI default', () => {
  assert.ok(!claude.claudeArgs().includes('--model'))
  const args = claude.claudeArgs({ model: 'claude-opus-5-5' })
  assert.equal(args[args.indexOf('--model') + 1], 'claude-opus-5-5')
})

test('the stub really is started with that argument list, in the worktree', { skip: !posix }, async () => {
  const wt = worktree()
  const fake = stub({ out: 'NO_FINDINGS\n' })
  await run(fake, wt, { model: 'm1' })
  const argv = fake.argv()
  assert.deepEqual(argv.slice(0, argv.indexOf('--model')), claude.claudeArgs())
  assert.equal(argv[argv.indexOf('--model') + 1], 'm1')
})

/* ==========================================================================
 * The prompt
 * ========================================================================== */

test('the prompt names the diff file, carries the phase in progress and the criteria', { skip: !posix }, async () => {
  const wt = worktree()
  const fake = stub({ out: 'NO_FINDINGS\n' })
  await run(fake, wt)
  const prompt = fake.stdin()
  const diffRef = /THE DIFF: read (\S+)/.exec(prompt)
  assert.ok(diffRef, 'the diff is named by path')
  assert.match(diffRef[1], /^\.spec-env\/reviewers\/claude-/, 'under the gitignored .spec-env, never in the diff itself')
  assert.match(prompt, /Phase 2 — Two/, 'the first unfinished phase')
  assert.doesNotMatch(prompt, /Phase 1 — One/)
  assert.match(prompt, /proven by `node --test add\.test\.js`/)
  assert.doesNotMatch(prompt, /Something\./, 'only the criteria section, not the whole overview')
  assert.match(prompt, /NO_FINDINGS/)
  // The files it wrote are gone once the run settles.
  assert.ok(!fs.existsSync(path.join(wt.root, diffRef[1])))
})

test('a named phase wins over the first unfinished one', { skip: !posix }, async () => {
  const wt = worktree()
  const fake = stub({ out: 'NO_FINDINGS\n' })
  await run(fake, wt, {}, { phase: 1 })
  assert.match(fake.stdin(), /Phase 1 — One/)
})

test('the diff file holds the render\'s patches', () => {
  assert.match(claude.diffText(files), /\+module\.exports = \(a, b\) => a \+ b/)
})

test('criteriaOf reads one section and stops at the next', () => {
  assert.equal(claude.criteriaOf('## Acceptance criteria\n\n- a\n- b\n\n## Next\n\n- c\n'), '- a\n- b')
  assert.equal(claude.criteriaOf('# none here\n'), '')
})

/* ==========================================================================
 * The answer
 * ========================================================================== */

test('findings map to checks: error is a flag, the rest confirm, each badged', { skip: !posix }, async () => {
  const wt = worktree()
  const out = [
    'Here is what I found:',
    '```json',
    '{"path":"src/add.js","line":1,"severity":"error","message":"Task says subtract."}',
    '{"path":"add.test.js","line":null,"severity":"warning","message":"No test for negatives."}',
    '```',
  ].join('\n')
  const fake = stub({ out })
  const { checks, outcome } = await run(fake, wt)
  assert.deepEqual(checks, [
    { level: 'flag', file: 'src/add.js', line: 1, note: 'Task says subtract.', source: 'independent' },
    { level: 'confirm', file: 'add.test.js', line: null, note: 'No test for negatives.', source: 'independent' },
  ])
  assert.equal(outcome.state, 'findings')
  assert.equal(outcome.count, 2)
})

test('an explicit pass is clean with no checks', { skip: !posix }, async () => {
  const wt = worktree()
  const { checks, outcome } = await run(stub({ out: 'NO_FINDINGS\n' }), wt)
  assert.deepEqual(checks, [])
  assert.equal(outcome.state, 'clean')
})

test('prose with no finding and no marker is failed, never clean', { skip: !posix }, async () => {
  const wt = worktree()
  const { checks, outcome } = await run(stub({ out: 'Looks good to me!\n' }), wt)
  assert.deepEqual(checks, [])
  assert.equal(outcome.state, 'failed')
  assert.match(outcome.detail, /NO_FINDINGS/)
})

test('an empty answer is failed, never clean', { skip: !posix }, async () => {
  const wt = worktree()
  const { outcome } = await run(stub({ out: '' }), wt)
  assert.equal(outcome.state, 'failed')
})

test('garbage JSON lines are failed', { skip: !posix }, async () => {
  const wt = worktree()
  const { outcome } = await run(stub({ out: '{not json\n{"path":"a"}\n' }), wt)
  assert.equal(outcome.state, 'failed')
})

test('a non-zero exit is failed, with stderr\'s reason', { skip: !posix }, async () => {
  const wt = worktree()
  const { outcome } = await run(stub({ out: 'NO_FINDINGS\n', code: 1 }), wt)
  assert.equal(outcome.state, 'failed')
})

test('a timeout is a timeout, never a pass', { skip: !posix }, async () => {
  const wt = worktree()
  const { checks, outcome } = await run(stub({ out: 'NO_FINDINGS\n', sleep: 5 }), wt, { timeout: 0.3 })
  assert.deepEqual(checks, [])
  assert.equal(outcome.state, 'timeout')
})

test('claude missing is missing, and names host.claude', { skip: !posix }, async () => {
  const wt = worktree()
  const absent = { file: path.join(tmpdir(), 'no-such-claude') }
  const { outcome } = await run(absent, wt)
  assert.equal(outcome.state, 'missing')
  assert.match(outcome.detail, /host\.claude/)
})

test('host.claude from the config reaches the adapter', { skip: !posix }, async () => {
  const wt = worktree()
  const fake = stub({ out: 'NO_FINDINGS\n' })
  const config = { review: { reviewers: [entry()] }, host: { claude: fake.file } }
  const { outcomes } = await runReviewers(config, { worktree: wt.root, spec: 'feat-x', specDir: wt.spec, files, adapters: BUNDLED_ADAPTERS })
  assert.equal(outcomes[0].state, 'clean')
  assert.ok(fake.argv().includes('--tools'))
})

/* ==========================================================================
 * The config entry
 * ========================================================================== */

test('the config entry keeps model, and defaults its timeout to five minutes', () => {
  const { entry: e } = readReviewer({ name: 'independent', use: 'claude', model: 'm1' })
  assert.deepEqual(e, { name: 'independent', use: 'claude', command: null, format: null, timeout: 300, model: 'm1' })
})

test('timeoutMs overrides the default, and wins over timeout', () => {
  assert.equal(readReviewer({ use: 'claude', timeoutMs: 60000 }).entry.timeout, 60)
  assert.equal(readReviewer({ use: 'claude', timeout: 30, timeoutMs: 90000 }).entry.timeout, 90)
  assert.equal(readReviewer({ use: 'claude', timeoutMs: 0 }).entry.timeout, 300)
})

test('coderabbit keeps its 180s default and gains no model key', () => {
  const { entry: e } = readReviewer({ use: 'coderabbit' })
  assert.equal(e.timeout, 180)
  assert.ok(!('model' in e))
})
