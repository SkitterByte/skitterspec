'use strict'

/**
 * `spec-env wait happened|check` and the wait fields of `spec-env resume
 * --json` (feat-wait-reminders), through the real CLI over a real repo.
 * Dates are computed from today, never written in.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { run } = require('../src/cli.js')
const { addDays } = require('../src/env/resume.js')
const { localDay } = require('../src/tada/window.js')

const TODAY = localDay(new Date())

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

async function cli(argv) {
  const orig = process.stdout.write
  const code = process.exitCode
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
  const exit = process.exitCode
  process.exitCode = code
  return { out, exit }
}

function write(dir, rel, text) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}

const SPEC = 'specs/in-progress/feat-x'

function scaffold({ overview = '', phase2 = '' } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-wait-')))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  write(dir, 'specs/.core/env.config.json', JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, guards: { baseIsLandingZone: true } }))
  write(dir, '.gitignore', '/.spec-env/\n')
  write(dir, `${SPEC}/00-overview.md`, `# X\n\n> **Type:** Feature\n${overview}\n## Summary\n\nBody.\n`)
  write(dir, `${SPEC}/01-one.md`, '# Phase 1 ✅\n')
  write(dir, `${SPEC}/02-two.md`, `# Phase 2 ⬜\n\n> **Status:** Not started\n${phase2}\n## Tasks\n`)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  return dir
}

const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8')
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true })

test('happened --on D turns (after Nd) into (until D+N) on the phase line, keeping kind and text', async () => {
  const dir = scaffold({ phase2: '> **Blocked on:** deploy: Prod release carrying phase 1 (after 5d, check ' + addDays(TODAY, 9) + ')\n' })
  try {
    const on = addDays(TODAY, -2)
    const { out, exit } = await cli(['spec-env', 'wait', 'happened', 'feat-x', '--phase', '2', '--on', on, '--dir', dir])
    assert.strictEqual(exit, undefined, out)
    const line = `> **Blocked on:** deploy: Prod release carrying phase 1 (until ${addDays(on, 5)})`
    assert.match(out, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.ok(read(dir, `${SPEC}/02-two.md`).includes(`${line}\n`))
  } finally {
    cleanup(dir)
  }
})

test('happened with no --on counts from today', async () => {
  const dir = scaffold({ overview: '> **Blocked on:** release: LSC 4.2 (after 3d)\n' })
  try {
    const { out } = await cli(['spec-env', 'wait', 'happened', 'feat-x', '--json', '--dir', dir])
    const r = JSON.parse(out)
    assert.strictEqual(r.ok, true)
    assert.strictEqual(r.where, 'spec')
    assert.strictEqual(r.line, `> **Blocked on:** release: LSC 4.2 (until ${addDays(TODAY, 3)})`)
  } finally {
    cleanup(dir)
  }
})

test('check --in Nd sets the check date, and --on replaces it', async () => {
  const dir = scaffold({ overview: '> **Blocked on:** deploy: Prod (after 5d)\n' })
  try {
    await cli(['spec-env', 'wait', 'check', 'feat-x', '--in', '3d', '--dir', dir])
    assert.ok(read(dir, `${SPEC}/00-overview.md`).includes(`> **Blocked on:** deploy: Prod (after 5d, check ${addDays(TODAY, 3)})\n`))
    const on = addDays(TODAY, 10)
    await cli(['spec-env', 'wait', 'check', 'feat-x', '--on', on, '--dir', dir])
    assert.ok(read(dir, `${SPEC}/00-overview.md`).includes(`> **Blocked on:** deploy: Prod (after 5d, check ${on})\n`))
  } finally {
    cleanup(dir)
  }
})

test('every refusal exits 1 and writes nothing', async () => {
  const dir = scaffold({ overview: '> **Blocked on:** waiting on ops\n' })
  const before = [read(dir, `${SPEC}/00-overview.md`), read(dir, `${SPEC}/02-two.md`)]
  try {
    for (const argv of [
      ['happened', 'feat-x'], // no (after Nd) to start
      ['happened', 'feat-x', '--phase', '2'], // phase has no Blocked on:
      ['happened', 'feat-x', '--phase', '7'], // no such phase
      ['check', 'feat-x', '--on', '2026-02-31'], // not a calendar date
      ['check', 'feat-x', '--in', 'soon'],
      ['check', 'feat-x'], // neither --in nor --on
      ['check', 'feat-x', '--in', '3d', '--on', TODAY],
      ['later', 'feat-x'],
    ]) {
      const { out, exit } = await cli(['spec-env', 'wait', ...argv, '--dir', dir])
      assert.strictEqual(exit, 1, `${argv.join(' ')}: ${out}`)
      assert.match(out, /refused/, argv.join(' '))
    }
    assert.deepStrictEqual([read(dir, `${SPEC}/00-overview.md`), read(dir, `${SPEC}/02-two.md`)], before)
  } finally {
    cleanup(dir)
  }
})

test('resume --json reports kind, provenBy and state for each blocker', async () => {
  const dir = scaffold({
    overview: `> **Blocked on:** deploy: Prod (after 5d)\n> **Proven by:** five days of traces\n`,
    phase2: `> **Blocked on:** manual: ops sign-off (until ${addDays(TODAY, -1)})\n`,
  })
  try {
    const { out } = await cli(['spec-env', 'resume', 'feat-x', '--json', '--dir', dir])
    const r = JSON.parse(out)
    assert.deepStrictEqual(
      r.blockers.map((b) => [b.where, b.kind, b.provenBy, b.state]),
      [
        ['spec', 'deploy', 'five days of traces', 'ask'],
        [2, 'manual', null, 'due'],
      ],
    )
    assert.strictEqual(r.blocking.where, 'spec')
  } finally {
    cleanup(dir)
  }
})

// STAYS SILENT: an example of the grammar in the body is not the spec's wait.
test('resume reports no blocker for a fenced example in the body', async () => {
  const dir = scaffold()
  try {
    write(dir, `${SPEC}/00-overview.md`, '# X\n\n> **Type:** Feature\n\n## Solution\n\n```\n> **Blocked on:** deploy: Prod (after 5d)\n```\n')
    const r = JSON.parse((await cli(['spec-env', 'resume', 'feat-x', '--json', '--dir', dir])).out)
    assert.deepStrictEqual(r.blockers, [])
    assert.strictEqual(r.blocking, null)
  } finally {
    cleanup(dir)
  }
})

test('wait due lists ask and due waits from in-progress specs, due first, and exits 0', async () => {
  const dir = scaffold({ overview: '> **Blocked on:** deploy: Prod (after 5d)\n' })
  try {
    write(dir, 'specs/in-progress/feat-y/00-overview.md', `# Y\n\n> **Blocked on:** soak (until ${TODAY})\n`)
    write(dir, 'specs/in-progress/feat-y/01-one.md', '# Phase 1 ⬜\n')
    write(dir, 'specs/backlog/feat-z/00-overview.md', `# Z\n\n> **Blocked on:** never started (until ${TODAY})\n`)
    write(dir, 'specs/backlog/feat-z/01-one.md', '# Phase 1 ⬜\n')
    const { out, exit } = await cli(['spec-env', 'wait', 'due', '--json', '--dir', dir])
    assert.strictEqual(exit, undefined)
    const r = JSON.parse(out)
    assert.deepStrictEqual(r.waits.map((w) => [w.spec, w.state]), [['feat-y', 'due'], ['feat-x', 'ask']])
    assert.match(r.line, /^2 waits to look at: feat-y is due — soak · \/spec-resume feat-y/)
  } finally {
    cleanup(dir)
  }
})

// STAYS SILENT: nothing due is no output and a zero exit.
test('stays silent: wait due prints nothing when every wait is still waiting', async () => {
  const dir = scaffold({ overview: `> **Blocked on:** deploy: Prod (until ${addDays(TODAY, 4)})\n` })
  try {
    const { out, exit } = await cli(['spec-env', 'wait', 'due', '--dir', dir])
    assert.strictEqual(exit, undefined)
    assert.strictEqual(out, '')
  } finally {
    cleanup(dir)
  }
})
