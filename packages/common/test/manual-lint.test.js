'use strict'

// feat-run-self-checks phase 2: a manual step says why it needs a person, and
// `spec-env manual --lint` reports the ones that do not. Advisory, always.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const manual = require('../src/env/manual.js')

const F = '```'
const phase = (mark, steps) => `# Phase 1 — Thing ${mark.split(' ')[0]}\n\n> Spec: [00-overview.md](00-overview.md) · **Status:** ${mark === '✅' ? 'Done' : mark === '✅ open' ? 'Done · steps open' : mark === '➖' ? 'Cancelled' : 'Not started'}\n\n## Tasks\n\n- [x] Build it\n\n## Manual steps\n\n${steps}\n`

const JUSTIFIED = `- [ ] Check it on a phone\n  - Where: the hub\n  - Why a person: only a person can judge how it reads\n    on a real screen\n  - Blocks: phase 3\n`
const BARE = `- [ ] Run the listing\n\n  ${F}sh\n  ls\n  ${F}\n`
const KILL = `- [ ] Kill it\n  - Why a person: none really\n\n  ${F}sh\n  pkill -n -f "claude -p"\n  ${F}\n`
const DONE = `- [x] Already done\n`

function spec(files) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'manual-lint-')))
  fs.writeFileSync(path.join(dir, '00-overview.md'), '# X\n')
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text)
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

test('a step carries its reason and the phase it blocks', () => {
  const [s] = manual.guideSteps(phase('⬜', JUSTIFIED).split('\n'))
  assert.strictEqual(s.whyPerson, 'only a person can judge how it reads on a real screen')
  assert.strictEqual(s.blocks, 3)
  assert.strictEqual(s.where, 'the hub')
})

test('Blocks: with anything but a phase number blocks nothing', () => {
  for (const v of ['nothing', 'the release', '']) {
    const [s] = manual.guideSteps(phase('⬜', `- [ ] Step\n  - Blocks: ${v}\n`).split('\n'))
    assert.strictEqual(s.blocks, null, v)
  }
})

test('lint: an open step with no reason is listed, and so is a kill by name', () => {
  const f = spec({ '01-a.md': phase('⬜', BARE + '\n' + KILL), '02-b.md': phase('✅ open', BARE), '03-old.md': phase('✅', BARE) })
  try {
    const steps = manual.openSteps(f.dir)
    assert.deepStrictEqual(steps.map((s) => [s.phase, s.n, s.done]), [[1, 1, false], [1, 2, false], [2, 1, true]])
    const lint = manual.lintSteps(steps)
    assert.deepStrictEqual(lint.unjustified.map((s) => `${s.phase}.${s.n}`), ['1.1', '2.1'])
    assert.deepStrictEqual(lint.globalKill.map((s) => `${s.phase}.${s.n}`), ['1.2'])
    const text = manual.formatLint('feat-x', steps)
    assert.match(text, /^manual --lint: feat-x — 3 open step\(s\), 2 with no "Why a person:" line \(advisory\)/)
    assert.match(text, /phase 1 step 2: Kill it\n {4}its script uses pkill or killall/)
  } finally {
    f.cleanup()
  }
})

test('lint stays silent: a justified step, a ticked step, a cancelled phase and no section', () => {
  const f = spec({
    '01-a.md': phase('⬜', JUSTIFIED + '\n' + DONE),
    '02-b.md': phase('➖', BARE),
    '03-c.md': '# Phase 3 — None ⬜\n\n## Tasks\n\n- [ ] a\n',
  })
  try {
    const steps = manual.openSteps(f.dir)
    assert.strictEqual(steps.length, 1)
    assert.deepStrictEqual(manual.lintSteps(steps), { unjustified: [], globalKill: [] })
    assert.match(manual.formatLint('feat-x', steps), /1 open step\(s\), each says why it needs a person/)
    assert.match(manual.formatLint('feat-x', []), /no open manual steps/)
  } finally {
    f.cleanup()
  }
})

test('lint: a folder that cannot be read is cannot-tell, not clean', () => {
  assert.strictEqual(manual.openSteps('/nonexistent/spec'), null)
  assert.match(manual.formatLint('feat-x', null), /could not be read, so nothing was checked/)
})

test('deferred: a phase marked steps open is listed once no unfinished phase owes any', () => {
  const f = spec({ '01-a.md': phase('✅ open', JUSTIFIED), '02-b.md': phase('⬜', BARE) })
  try {
    assert.strictEqual(manual.manualSteps(f.dir).phase.n, 2, 'the unfinished phase is asked for first')
    fs.writeFileSync(path.join(f.dir, '02-b.md'), phase('✅', DONE))
    const found = manual.manualSteps(f.dir)
    assert.strictEqual(found.phase.n, 1)
    assert.strictEqual(found.phase.deferred, true)
    assert.strictEqual(found.steps.length, 1)
    const g = manual.guide(f.dir)
    assert.deepStrictEqual(g.map((p) => [p.n, p.deferred, p.steps.length]), [[1, true, 1]])
  } finally {
    f.cleanup()
  }
})

test('deferred stays silent: a done phase with no marker owes nothing, ticked or not', () => {
  const f = spec({ '01-a.md': phase('✅', BARE), '02-b.md': phase('✅ open', DONE) })
  try {
    assert.deepStrictEqual(manual.manualSteps(f.dir), { phase: null, steps: [] })
    assert.deepStrictEqual(manual.guide(f.dir), [])
  } finally {
    f.cleanup()
  }
})
