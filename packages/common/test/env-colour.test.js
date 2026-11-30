'use strict'

/**
 * A project's square in session titles (feat-session-title-idle, phase 3):
 * automatic, overridable on this machine, and never written over a
 * `local.json` it cannot read.
 */

const { test } = require('node:test')

// The square lookup reads every project Claude Code has run in on this
// machine. Point it at an empty transcripts root so no test reads, or pins
// against, the real machine.
process.env.CLAUDE_CONFIG_DIR = require('node:fs').mkdtempSync(
  require('node:path').join(require('node:os').tmpdir(), 'skitterspec-colour-cfg-'),
)
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { SQUARES, autoColour, colourFor, pickColour, ensureColour, writeColour, colourCommand } = require('../src/env/colour.js')
const { titleFor } = require('../src/env/title.js')
const { run } = require('../src/cli.js')
const { makeRepo } = require('./helpers/repo.js')

const CONFIG = { registry: '.spec-env/registry.json' }

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-colour-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}
const local = (dir) => path.join(dir, '.spec-env', 'local.json')

async function quiet(argv) {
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

test('the automatic square is one of eight, and the same every time for a name', () => {
  assert.strictEqual(SQUARES.length, 8)
  assert.ok(!SQUARES.includes('⬜'), '⬜ means "not started" in the phase index')
  for (const name of ['skitterspec', 'ereqs', 'a', 'x'.repeat(200)]) {
    assert.ok(SQUARES.includes(autoColour(name)), name)
    assert.strictEqual(autoColour(name), autoColour(name))
  }
  assert.strictEqual(autoColour('  skitterspec '), autoColour('skitterspec'))
})

test('stays silent: no project name, no square', () => {
  assert.strictEqual(autoColour(null), null)
  assert.strictEqual(autoColour('   '), null)
})

test('an override wins on this machine, and clearing it reverts to the automatic square', () => {
  const s = scratch()
  try {
    const auto = autoColour('p')
    const other = SQUARES.find((q) => q !== auto)
    assert.strictEqual(colourFor(s.dir, CONFIG, 'p'), auto)
    assert.strictEqual(writeColour(s.dir, CONFIG, other).ok, true)
    assert.strictEqual(colourFor(s.dir, CONFIG, 'p'), other)
    assert.strictEqual(writeColour(s.dir, CONFIG, null).ok, true)
    assert.strictEqual(colourFor(s.dir, CONFIG, 'p'), auto)
  } finally {
    s.cleanup()
  }
})

test('the override keeps the other keys in local.json', () => {
  const s = scratch()
  try {
    fs.mkdirSync(path.dirname(local(s.dir)), { recursive: true })
    fs.writeFileSync(local(s.dir), JSON.stringify({ ide: 'cursor' }))
    writeColour(s.dir, CONFIG, '🟩')
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(local(s.dir), 'utf8')), { ide: 'cursor', colour: '🟩' })
  } finally {
    s.cleanup()
  }
})

test('stays silent: anything but a square is refused and writes nothing', () => {
  const s = scratch()
  try {
    for (const bad of ['🟢', 'blue', '⬜', '']) {
      const w = writeColour(s.dir, CONFIG, bad)
      assert.strictEqual(w.ok, false, bad)
    }
    assert.ok(!fs.existsSync(local(s.dir)))
  } finally {
    s.cleanup()
  }
})

test('stays silent: an unreadable local.json reads as automatic and is not written over', () => {
  const s = scratch()
  try {
    fs.mkdirSync(path.dirname(local(s.dir)), { recursive: true })
    fs.writeFileSync(local(s.dir), '{ not json')
    assert.strictEqual(colourFor(s.dir, CONFIG, 'p'), autoColour('p'))
    assert.strictEqual(writeColour(s.dir, CONFIG, '🟩').ok, false)
    assert.strictEqual(fs.readFileSync(local(s.dir), 'utf8'), '{ not json')
    // A hand-written value that is not a square is unset, not trusted.
    fs.writeFileSync(local(s.dir), JSON.stringify({ colour: 'red' }))
    assert.strictEqual(colourFor(s.dir, CONFIG, 'p'), autoColour('p'))
  } finally {
    s.cleanup()
  }
})

test('with a square, a title drops the project name', () => {
  const phases = { done: 1, total: 4 }
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, colour: '🟦' }), '🟦🔄 1/4 feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, finished: 'complete', colour: '🟦' }), '🟦✅ feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, finished: 'cancelled', colour: '🟦' }), '🟦➖ feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'bump-deps', colour: '🟦' }), '🟦 bump-deps')
  assert.strictEqual(titleFor({ project: 'p', label: 'deploy the docs', colour: '🟦' }), '🟦 deploy the docs')
  assert.strictEqual(titleFor({ project: null, label: 'x', colour: '🟦' }), null)
})

test('spec-env colour sets, shows and clears the square; title uses it; session.colour false restores the name', async () => {
  const repo = makeRepo({ name: 'skitterspec-colour-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  const off = makeRepo({
    name: 'skitterspec-colour-off-',
    config: { baseBranch: 'main', project: { name: 'acme' }, session: { colour: false } },
  })
  try {
    const shown = JSON.parse(await quiet(['spec-env', 'colour', '--dir', repo.dir, '--json']))
    assert.strictEqual(shown.colour, autoColour('acme'))
    const set = JSON.parse(await quiet(['spec-env', 'colour', '🟪', '--dir', repo.dir, '--json']))
    assert.strictEqual(set.colour, '🟪')
    const title = JSON.parse(
      await quiet(['spec-env', 'title', '--dir', repo.dir, '--session', 's1', '--prompt', 'hello', '--json']),
    ).title
    assert.strictEqual(title, '🟪 hello')
    const cleared = JSON.parse(await quiet(['spec-env', 'colour', '--unset', '--dir', repo.dir, '--json']))
    assert.strictEqual(cleared.colour, autoColour('acme'))
    const refused = JSON.parse(await quiet(['spec-env', 'colour', 'blue', '--dir', repo.dir, '--json']))
    assert.strictEqual(refused.ok, false)
    process.exitCode = 0
    const plain = JSON.parse(
      await quiet(['spec-env', 'title', '--dir', off.dir, '--session', 's1', '--prompt', 'hello', '--json']),
    ).title
    assert.strictEqual(plain, 'hello · acme')
  } finally {
    repo.cleanup()
    off.cleanup()
  }
})

test('a /spec-colour prompt is read as the command; anything else is not', () => {
  assert.deepStrictEqual(colourCommand('/spec-colour 🟩'), { value: '🟩' })
  assert.deepStrictEqual(colourCommand('  /spec-colour --unset '), { value: null })
  assert.deepStrictEqual(colourCommand('/spec-colour'), { look: true })
  for (const p of ['/spec-colours 🟩', 'please /spec-colour 🟩', '/spec-colour 🟩 🟦', null, '']) {
    assert.strictEqual(colourCommand(p), null, String(p))
  }
})

test('the /spec-colour prompt applies the square to its own title, and is never the label', async () => {
  const repo = makeRepo({ name: 'skitterspec-colour-cmd-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  try {
    const title = (prompt, current) =>
      quiet(['spec-env', 'title', '--dir', repo.dir, '--session', 's1', ...(current ? ['--current', current] : []), '--prompt', prompt, '--json']).then(
        (o) => JSON.parse(o).title,
      )
    assert.strictEqual(await title('hello'), `${autoColour('acme')} hello`)
    assert.strictEqual(await title('/spec-colour 🟪', `${autoColour('acme')} hello`), '🟪 hello')
    // A refused value changes nothing, and a look changes nothing either.
    assert.strictEqual(await title('/spec-colour blue', '🟪 hello'), null)
    assert.strictEqual(await title('/spec-colour', '🟪 hello'), null)
    assert.strictEqual(colourFor(repo.dir, { registry: '.spec-env/registry.json' }, 'acme'), '🟪')
  } finally {
    repo.cleanup()
  }
})

test('stays silent: a first prompt that is /spec-colour sets the square but no label', async () => {
  const repo = makeRepo({ name: 'skitterspec-colour-first-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  try {
    const out = JSON.parse(await quiet(['spec-env', 'title', '--dir', repo.dir, '--session', 's1', '--prompt', '/spec-colour 🟦', '--json']))
    assert.strictEqual(out.title, null)
    assert.strictEqual(colourFor(repo.dir, { registry: '.spec-env/registry.json' }, 'acme'), '🟦')
  } finally {
    repo.cleanup()
  }
})

test('a pick skips the squares other projects hold, starting from the name\'s own', () => {
  const own = autoColour('p')
  const next = SQUARES[(SQUARES.indexOf(own) + 1) % SQUARES.length]
  assert.strictEqual(pickColour('p', []), own)
  assert.strictEqual(pickColour('p', [own]), next)
  // A full house repeats the name's own rather than failing.
  assert.strictEqual(pickColour('p', SQUARES), own)
  assert.strictEqual(pickColour(null, []), null)
})

test('two projects whose names share a square get different ones, pinned for good', () => {
  const a = scratch()
  const b = scratch()
  try {
    // Two names with the same automatic square.
    const names = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa']
    let pair = null
    for (const x of names) for (const y of names) if (!pair && x !== y && autoColour(x) === autoColour(y)) pair = [x, y]
    assert.ok(pair, 'two names share a square')
    const first = ensureColour(a.dir, CONFIG, pair[0], () => [])
    const second = ensureColour(b.dir, CONFIG, pair[1], () => [{ name: pair[0], colour: first }])
    assert.notStrictEqual(first, second)
    // Pinned: a new project holding the square later does not move it.
    assert.strictEqual(ensureColour(b.dir, CONFIG, pair[1], () => [{ name: 'new', colour: second }]), second)
  } finally {
    a.cleanup()
    b.cleanup()
  }
})

test('stays silent: a lookup that throws counts as no other projects; a broken local.json is not written', () => {
  const s = scratch()
  try {
    assert.strictEqual(ensureColour(s.dir, CONFIG, 'p', () => { throw new Error('no root') }), autoColour('p'))
    fs.writeFileSync(local(s.dir), '{ not json')
    assert.strictEqual(ensureColour(s.dir, CONFIG, 'q', () => []), autoColour('q'))
    assert.strictEqual(fs.readFileSync(local(s.dir), 'utf8'), '{ not json')
  } finally {
    s.cleanup()
  }
})

test('the machine-wide lookup finds another project from the transcripts and skips its square', async () => {
  const other = makeRepo({ name: 'skitterspec-colour-other-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  const mine = makeRepo({ name: 'skitterspec-colour-mine-', config: { baseBranch: 'main', project: { name: 'acme-two' } } })
  const saved = process.env.CLAUDE_CONFIG_DIR
  try {
    const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-colour-root-'))
    const proj = path.join(cfg, 'projects', 'other')
    fs.mkdirSync(proj, { recursive: true })
    fs.writeFileSync(path.join(proj, 's.jsonl'), JSON.stringify({ cwd: other.dir }) + '\n')
    fs.mkdirSync(path.join(other.dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(other.dir, 'specs', '.core', '.skitterspec-manifest.json'), '{}')
    process.env.CLAUDE_CONFIG_DIR = cfg
    // The other project holds this one's own square, so this one moves on.
    await quiet(['spec-env', 'colour', autoColour('acme-two'), '--dir', other.dir])
    process.exitCode = 0
    const out = JSON.parse(await quiet(['spec-env', 'colour', '--dir', mine.dir, '--json']))
    assert.deepStrictEqual(out.others.map((o) => [o.name, o.colour, o.pinned]), [['acme', autoColour('acme-two'), true]])
    assert.notStrictEqual(out.colour, autoColour('acme-two'))
    assert.deepStrictEqual(out.shared, [])
  } finally {
    process.env.CLAUDE_CONFIG_DIR = saved
    other.cleanup()
    mine.cleanup()
  }
})
