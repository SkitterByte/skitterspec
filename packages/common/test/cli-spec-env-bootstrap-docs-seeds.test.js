'use strict'

/**
 * `docs.seedFiles` — the gitignored runtime a `--docs` worktree needs to
 * COMMIT, when `setup` is what would normally have produced it
 * (bug-docs-worktree-hook-runtime).
 *
 * The case is a husky repo: `core.hooksPath=.husky` is shared by every
 * worktree, `.husky/pre-commit` sources the gitignored `.husky/_/husky.sh`
 * that `pnpm install` generates, and `--docs` skips `pnpm install`. So the
 * hook fires in the documents worktree and cannot find its runtime, and the
 * spec's committing verdict is refused.
 *
 * Real git throughout: the thing under test is whether `git commit` succeeds.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const { run } = require('../src/cli.js')

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
}
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' })

/**
 * A primary checkout shaped like a husky v8 repo after `pnpm install`, plus a
 * real `git worktree add` for `feat-x` at the path the config resolves it to.
 */
function huskyRepo({ config = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-docseed-')))
  const write = (rel, content, mode) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), content, mode ? { mode } : undefined)
  }
  write(
    'specs/.core/env.config.json',
    JSON.stringify({ worktree: { root: '../{repo}-wt', folderPattern: '{slug}' }, ...config }),
  )
  write('specs/backlog/feat-x/00-overview.md', '# X\n\n> **Type:** Feature\n')
  write('.husky/pre-commit', '#!/usr/bin/env sh\n. "$(dirname -- "$0")/_/husky.sh"\n', 0o755)
  // What husky's `prepare` generates: gitignored by its own inner .gitignore.
  write('.husky/_/.gitignore', '*\n')
  write('.husky/_/husky.sh', '#!/usr/bin/env sh\n', 0o755)
  write('.gitignore', 'node_modules/\n')

  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'core.hooksPath', '.husky')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')

  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'x')
  git(dir, 'worktree', 'add', '-q', wt, '-b', 'feat/x')
  return { dir, wt, folder: 'feat-x' }
}

function cleanup(env) {
  fs.rmSync(env.dir, { recursive: true, force: true })
  fs.rmSync(path.dirname(env.wt), { recursive: true, force: true })
}

async function runQuiet(argv) {
  const orig = process.stdout.write
  const origErr = process.stderr.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  process.stderr.write = () => true
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
    process.stderr.write = origErr
  }
  const code = process.exitCode || 0
  process.exitCode = 0
  return { out, code }
}

// The spec author's commit, as the committing verdict makes it.
function commitSpec(wt) {
  fs.writeFileSync(path.join(wt, 'specs/backlog/feat-x/00-overview.md'), '# X, written\n')
  git(wt, 'add', '--', 'specs/backlog/feat-x/00-overview.md')
  return spawnSync('git', ['commit', '-m', 'docs(spec): add feat-x', '--', 'specs/backlog/feat-x/00-overview.md'], {
    cwd: wt,
    env: GIT_ENV,
    encoding: 'utf8',
  })
}

test('the hook runtime is missing from a bare --docs worktree (the repro)', () => {
  const env = huskyRepo()
  try {
    const res = commitSpec(env.wt)
    assert.notStrictEqual(res.status, 0, 'the commit is refused without the runtime')
    assert.match(res.stderr, /husky\.sh/)
  } finally {
    cleanup(env)
  }
})

test('docs.seedFiles links the hook runtime, and the spec commits', async () => {
  const env = huskyRepo({ config: { docs: { seedFiles: ['.husky/_'] } } })
  try {
    const { out, code } = await runQuiet(['spec-env', 'bootstrap', env.folder, '--dir', env.dir, '--docs'])
    assert.strictEqual(code, 0, out)
    assert.ok(fs.lstatSync(path.join(env.wt, '.husky/_')).isSymbolicLink(), out)
    const res = commitSpec(env.wt)
    assert.strictEqual(res.status, 0, res.stderr)
  } finally {
    cleanup(env)
  }
})

test('a docs seed leaves the worktree clean — a linked directory is not untracked', async () => {
  // `.husky/_` is ignored by a .gitignore INSIDE it, which git never reads
  // through a symlink; the link itself would show as untracked and make
  // `git worktree remove` refuse at teardown.
  const env = huskyRepo({ config: { docs: { seedFiles: ['.husky/_'] } } })
  try {
    await runQuiet(['spec-env', 'bootstrap', env.folder, '--dir', env.dir, '--docs'])
    assert.strictEqual(git(env.wt, 'status', '--porcelain'), '')
  } finally {
    cleanup(env)
  }
})

test('the flagless bootstrap unlinks docs seeds before setup, so setup builds its own', async () => {
  // A linked node_modules left in place would have `pnpm install` write
  // through it into the primary checkout's.
  const env = huskyRepo({
    config: {
      docs: { seedFiles: ['.husky/_', 'node_modules'] },
      setup: ['test ! -L node_modules && test ! -L .husky/_ && touch setup-saw-no-links'],
    },
  })
  fs.mkdirSync(path.join(env.dir, 'node_modules'))
  fs.writeFileSync(path.join(env.dir, 'node_modules', 'keep'), '')
  try {
    await runQuiet(['spec-env', 'bootstrap', env.folder, '--dir', env.dir, '--docs'])
    assert.ok(fs.lstatSync(path.join(env.wt, 'node_modules')).isSymbolicLink())
    const { out, code } = await runQuiet(['spec-env', 'bootstrap', env.folder, '--dir', env.dir])
    assert.strictEqual(code, 0, out)
    assert.ok(fs.existsSync(path.join(env.wt, 'setup-saw-no-links')), out)
    assert.ok(fs.existsSync(path.join(env.dir, 'node_modules', 'keep')), 'the primary is untouched')
    assert.match(out, /unlinked node_modules/)
  } finally {
    cleanup(env)
  }
})

test('stays silent: the flagless bootstrap keeps a real directory at a docs seed path', async () => {
  // Only a link to the primary checkout's own path is ours to remove. A real
  // node_modules is somebody's install.
  const env = huskyRepo({ config: { docs: { seedFiles: ['node_modules'] }, setup: ['true'] } })
  fs.mkdirSync(path.join(env.wt, 'node_modules'))
  fs.writeFileSync(path.join(env.wt, 'node_modules', 'mine'), '')
  try {
    const { out, code } = await runQuiet(['spec-env', 'bootstrap', env.folder, '--dir', env.dir])
    assert.strictEqual(code, 0, out)
    assert.ok(fs.existsSync(path.join(env.wt, 'node_modules', 'mine')))
    assert.doesNotMatch(out, /unlinked/)
  } finally {
    cleanup(env)
  }
})

test('stays silent: no docs key plans exactly as before', async () => {
  const env = huskyRepo({ config: { setup: ['true'] } })
  try {
    for (const flags of [['--docs'], []]) {
      const { out } = await runQuiet(['spec-env', 'bootstrap', env.folder, '--dir', env.dir, '--plan', '--json', ...flags])
      const plan = JSON.parse(out)
      assert.deepStrictEqual(
        plan.steps.map((s) => s.kind),
        flags.length ? [] : ['setup'],
      )
    }
  } finally {
    cleanup(env)
  }
})
