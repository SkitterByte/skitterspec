'use strict'

/**
 * The session title — a hook's answer on every prompt of every session, so
 * most of this file is the half that proves it stays quiet.
 *
 * `.claude/rules/negative-checks.md` rule 3 asks for a stays-silent test per
 * accusing check. Retitling a session overwrites a name, which makes every
 * non-null answer an accusation of sorts: "this title is mine to change". The
 * healthy-but-unusual inputs are a session the user renamed, a session with
 * no id, a project that switched it off, a record that will not parse, and a
 * directory that is no skitterspec project at all.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { run } = require('../src/cli.js')
const { makeRepo } = require('./helpers/repo.js')
const {
  titleFor,
  labelOf,
  decideTitle,
  pruneTitles,
  sessionTitle,
  readTitles,
  titlesPath,
  markCleared,
} = require('../src/env/title.js')

const CONFIG = { registry: '.spec-env/registry.json', session: { title: true } }

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-title-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

// ── the shapes ─────────────────────────────────────────────────────────────

test('a spec with phases reads project · spec · n/total, n the first unfinished', () => {
  assert.strictEqual(
    titleFor({ project: 'skitterspec', spec: 'feat-global-install', phases: { done: 1, total: 4 } }),
    'skitterspec · feat-global-install · 2/4',
  )
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases: { done: 0, total: 3 } }), 'p · feat-x · 1/3')
})

test('a spec with every phase done reads done', () => {
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases: { done: 3, total: 3 } }), 'p · feat-x · done')
})

test('a spec with no phases reads project · name', () => {
  assert.strictEqual(titleFor({ project: 'p', spec: 'epic-things', phases: { done: 0, total: 0 } }), 'p · epic-things')
  assert.strictEqual(titleFor({ project: 'p', spec: 'bump-deps', phases: null }), 'p · bump-deps')
})

test('outside a spec it reads project · label, cut to 40 characters', () => {
  assert.strictEqual(titleFor({ project: 'p', label: 'fix the  login\nbug' }), 'p · fix the login bug')
  const long = labelOf('a very long first prompt that goes on and on and on forever')
  assert.strictEqual(long.length, 40)
  assert.ok(long.endsWith('…'))
  assert.strictEqual(labelOf('x'.repeat(40)), 'x'.repeat(40))
})

test('stays silent: no project name, or nothing to put after it', () => {
  assert.strictEqual(titleFor({ project: null, spec: 'feat-x' }), null)
  assert.strictEqual(titleFor({ project: '  ', label: 'hello' }), null)
  assert.strictEqual(titleFor({ project: 'p' }), null)
  assert.strictEqual(titleFor({ project: 'p', label: '   ' }), null)
})

// ── whose title it is ──────────────────────────────────────────────────────

test('a session with no custom title is given one, and the record keeps it', () => {
  const d = decideTitle({ wanted: 'p · feat-x · 1/3', current: undefined, entry: null })
  assert.strictEqual(d.title, 'p · feat-x · 1/3')
  assert.deepStrictEqual(d.entry.titles, ['p · feat-x · 1/3'])
  assert.strictEqual(d.entry.handsOff, false)
})

test('an unchanged title answers null', () => {
  const entry = { titles: ['p · feat-x · 1/3'] }
  assert.strictEqual(decideTitle({ wanted: 'p · feat-x · 1/3', current: 'p · feat-x · 1/3', entry }).title, null)
})

test("the hook's own title moves on when the phase does", () => {
  const entry = { titles: ['p · feat-x · 1/3'] }
  const d = decideTitle({ wanted: 'p · feat-x · 2/3', current: 'p · feat-x · 1/3', entry })
  assert.strictEqual(d.title, 'p · feat-x · 2/3')
  assert.deepStrictEqual(d.entry.titles, ['p · feat-x · 1/3', 'p · feat-x · 2/3'])
})

test('a change of spec retitles, and so does leaving one', () => {
  const entry = { titles: ['p · feat-x · 1/3'] }
  assert.strictEqual(
    decideTitle({ wanted: 'p · feat-y · 1/2', current: 'p · feat-x · 1/3', entry }).title,
    'p · feat-y · 1/2',
  )
  assert.strictEqual(decideTitle({ wanted: 'p · hello', current: 'p · feat-x · 1/3', entry }).title, 'p · hello')
})

test('stays silent: a session renamed by hand is hands-off, across a phase change', () => {
  const entry = { titles: ['p · feat-x · 1/3'] }
  const renamed = decideTitle({ wanted: 'p · feat-x · 1/3', current: 'my own name', spec: 'feat-x', entry })
  assert.strictEqual(renamed.title, null)
  assert.strictEqual(renamed.entry.handsOff, true)
  assert.strictEqual(renamed.entry.handsOffSpec, 'feat-x')
  const moved = decideTitle({ wanted: 'p · feat-x · 2/3', current: 'my own name', spec: 'feat-x', entry: renamed.entry })
  assert.strictEqual(moved.title, null)
  assert.strictEqual(moved.entry.handsOff, true)
  assert.deepStrictEqual(moved.entry.titles, ['p · feat-x · 1/3'], 'a title never set is never recorded')
})

test('hands-off lifts when the session moves to another spec, or into or out of one', () => {
  const off = (handsOffSpec) => ({ titles: ['p · feat-x · 1/3'], handsOff: true, handsOffSpec })
  const other = decideTitle({ wanted: 'p · feat-y · 1/2', current: 'my own name', spec: 'feat-y', entry: off('feat-x') })
  assert.strictEqual(other.title, 'p · feat-y · 1/2')
  assert.strictEqual(other.entry.handsOff, false)
  assert.strictEqual(other.entry.handsOffSpec, undefined)
  assert.strictEqual(
    decideTitle({ wanted: 'p · hello', current: 'my own name', spec: null, entry: off('feat-x') }).title,
    'p · hello',
  )
  assert.strictEqual(
    decideTitle({ wanted: 'p · feat-x · 1/3', current: 'my own name', spec: 'feat-x', entry: off(null) }).title,
    'p · feat-x · 1/3',
  )
})

test('stays silent: a hands-off record that never saw where it began adopts the spec it is in', () => {
  const legacy = { titles: ['p · feat-x · 1/3'], handsOff: true }
  const d = decideTitle({ wanted: 'p · feat-y · 1/2', current: 'my own name', spec: 'feat-y', entry: legacy })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.handsOff, true)
  assert.strictEqual(d.entry.handsOffSpec, 'feat-y')
})

test('stays silent: a spec change with nothing to title it keeps hands-off and where it began', () => {
  const entry = { titles: ['p · feat-x · 1/3'], handsOff: true, handsOffSpec: 'feat-x' }
  const d = decideTitle({ wanted: null, current: 'my own name', spec: 'feat-y', entry })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.handsOff, true)
  assert.strictEqual(d.entry.handsOffSpec, 'feat-x')
})

test('hands-off lifts when the session is renamed back to a title the hook set', () => {
  const entry = { titles: ['p · feat-x · 1/3'], handsOff: true }
  const d = decideTitle({ wanted: 'p · feat-x · 2/3', current: 'p · feat-x · 1/3', entry })
  assert.strictEqual(d.title, 'p · feat-x · 2/3')
  assert.strictEqual(d.entry.handsOff, false)
})

test('hands-off lifts when the custom title is gone altogether', () => {
  const entry = { titles: ['p · feat-x · 1/3'], handsOff: true }
  const d = decideTitle({ wanted: 'p · feat-x · 1/3', current: undefined, entry })
  assert.strictEqual(d.title, 'p · feat-x · 1/3')
  assert.strictEqual(d.entry.handsOff, false)
})

test('a title equal to the one wanted is adopted when the record lost the session', () => {
  const d = decideTitle({ wanted: 'p · feat-x · 1/3', current: 'p · feat-x · 1/3', entry: null })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.handsOff, false)
  assert.deepStrictEqual(d.entry.titles, ['p · feat-x · 1/3'])
})

test('stays silent: nothing wanted leaves a hook-owned title as it is', () => {
  const entry = { titles: ['p · feat-x · 1/3'] }
  assert.strictEqual(decideTitle({ wanted: null, current: 'p · feat-x · 1/3', entry }).title, null)
})

// ── the record ─────────────────────────────────────────────────────────────

test('sessions not seen for 30 days are dropped; an undated one is kept', () => {
  const now = new Date('2026-06-30T00:00:00Z')
  const kept = pruneTitles(
    {
      old: { titles: [], at: '2026-05-01T00:00:00Z' },
      recent: { titles: [], at: '2026-06-20T00:00:00Z' },
      undated: { titles: [] },
    },
    now,
  )
  assert.deepStrictEqual(Object.keys(kept).sort(), ['recent', 'undated'])
})

test('the label is the first prompt, set once and then left', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'first thing' }), 'p · first thing')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'p · first thing', prompt: 'second thing' }), null)
    // Into a spec and out again: back to the name it started with.
    assert.strictEqual(
      sessionTitle({ ...ctx, current: 'p · first thing', spec: 'feat-x', phases: { done: 0, total: 2 }, prompt: 'go' }),
      'p · feat-x · 1/2',
    )
    assert.strictEqual(sessionTitle({ ...ctx, current: 'p · feat-x · 1/2', prompt: 'later' }), 'p · first thing')
  } finally {
    s.cleanup()
  }
})

test('stays silent: switched off, it answers null and writes nothing', () => {
  const s = scratch()
  try {
    const config = { ...CONFIG, session: { title: false } }
    assert.strictEqual(sessionTitle({ rootDir: s.dir, config, project: 'p', sessionId: 's1', prompt: 'hi' }), null)
    assert.ok(!fs.existsSync(titlesPath(s.dir, config)))
  } finally {
    s.cleanup()
  }
})

test('stays silent: no session id answers null and writes nothing', () => {
  const s = scratch()
  try {
    assert.strictEqual(sessionTitle({ rootDir: s.dir, config: CONFIG, project: 'p', prompt: 'hi' }), null)
    assert.ok(!fs.existsSync(titlesPath(s.dir, CONFIG)))
  } finally {
    s.cleanup()
  }
})

test('stays silent: an unreadable record answers null and is not written over', () => {
  const s = scratch()
  try {
    const file = titlesPath(s.dir, CONFIG)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    for (const body of ['{ not json', '[]', '{"sessions": 3}']) {
      fs.writeFileSync(file, body)
      assert.strictEqual(readTitles(s.dir, CONFIG).corrupt, true)
      assert.strictEqual(sessionTitle({ rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', prompt: 'hi' }), null)
      assert.strictEqual(fs.readFileSync(file, 'utf-8'), body)
    }
  } finally {
    s.cleanup()
  }
})

// ── after a /clear (feat-session-title-clear) ──────────────────────────────

test('a cleared session takes a carried title as the default, and the mark is spent', () => {
  const entry = { titles: [], handsOff: false, label: null, cleared: true }
  const d = decideTitle({ wanted: 'p · hi', current: 'before clear', entry })
  assert.strictEqual(d.title, 'p · hi')
  assert.strictEqual(d.entry.handsOff, false)
  assert.strictEqual(d.entry.cleared, undefined)
})

test('stays silent about the mark: nothing wanted keeps it for the next prompt', () => {
  const d = decideTitle({ wanted: null, current: 'before clear', entry: { titles: [], cleared: true } })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.cleared, true)
  assert.strictEqual(d.entry.handsOff, false)
})

test('a hand rename before /clear is replaced on the first prompt after it; a rename after is kept', () => {
  const s = scratch()
  try {
    const old = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 'old' }
    assert.strictEqual(sessionTitle({ ...old, prompt: 'hi' }), 'p · hi')
    assert.strictEqual(sessionTitle({ ...old, current: 'before clear', prompt: 'hello' }), null)
    // /clear: a new id, the old title carried onto it.
    assert.strictEqual(markCleared({ rootDir: s.dir, config: CONFIG, sessionId: 'new' }), true)
    const neu = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 'new' }
    assert.strictEqual(sessionTitle({ ...neu, current: 'before clear', prompt: 'hi again' }), 'p · hi again')
    assert.strictEqual(sessionTitle({ ...neu, current: 'p · hi again', prompt: 'more' }), null)
    // A /rename after the clear is the user's, exactly as before.
    assert.strictEqual(sessionTitle({ ...neu, current: 'mine now', prompt: 'more' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.new.handsOff, true)
  } finally {
    s.cleanup()
  }
})

test('a cleared session in a spec regains the spec title over a carried rename', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 'new', spec: 'feat-x', phases: { done: 0, total: 2 } }
    markCleared({ rootDir: s.dir, config: CONFIG, sessionId: 'new' })
    assert.strictEqual(sessionTitle({ ...ctx, current: 'before clear', prompt: 'go' }), 'p · feat-x · 1/2')
  } finally {
    s.cleanup()
  }
})

test('stays silent: markCleared writes nothing when off, with no id, or over an unreadable record', () => {
  const s = scratch()
  try {
    const off = { ...CONFIG, session: { title: false } }
    assert.strictEqual(markCleared({ rootDir: s.dir, config: off, sessionId: 'new' }), false)
    assert.strictEqual(markCleared({ rootDir: s.dir, config: CONFIG }), false)
    assert.ok(!fs.existsSync(titlesPath(s.dir, CONFIG)))
    const file = titlesPath(s.dir, CONFIG)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '{ not json')
    assert.strictEqual(markCleared({ rootDir: s.dir, config: CONFIG, sessionId: 'new' }), false)
    assert.strictEqual(fs.readFileSync(file, 'utf-8'), '{ not json')
  } finally {
    s.cleanup()
  }
})

// ── the verb ───────────────────────────────────────────────────────────────

async function title(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(['spec-env', 'title', ...argv, '--json'])
  } finally {
    process.stdout.write = orig
  }
  return JSON.parse(out).title
}

const phase = (mark) => `# Phase — a thing ${mark}\n`

function project(extra = {}) {
  return makeRepo({
    name: 'skitterspec-title-',
    config: { baseBranch: 'main', project: { name: 'acme' }, ...extra },
    files: {
      'specs/in-progress/feat-alpha/00-overview.md': '# Alpha\n',
      'specs/in-progress/feat-alpha/01-one.md': phase('✅'),
      'specs/in-progress/feat-alpha/02-two.md': phase('🔄'),
      'specs/in-progress/feat-alpha/03-three.md': phase('⬜'),
      'specs/in-progress/feat-beta/00-overview.md': '# Beta\n',
      'specs/in-progress/feat-beta/01-one.md': phase('⬜'),
    },
  })
}

test('spec-env title: a session in a spec worktree is named for its spec and phase', async () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    const deep = path.join(wt, 'src')
    fs.mkdirSync(deep, { recursive: true })
    assert.strictEqual(await title(['--dir', deep, '--session', 's1', '--prompt', 'go']), 'acme · feat-alpha · 2/3')
    // The phase is ticked off in the worktree, and the next prompt carries it.
    fs.writeFileSync(path.join(wt, 'specs/in-progress/feat-alpha/02-two.md'), phase('✅'))
    assert.strictEqual(
      await title(['--dir', wt, '--session', 's1', '--current', 'acme · feat-alpha · 2/3']),
      'acme · feat-alpha · 3/3',
    )
  } finally {
    repo.cleanup()
  }
})

test('spec-env title: moving to another spec retitles, a hand-renamed session too', async () => {
  const repo = project()
  try {
    const alpha = repo.addWorktree('feat-alpha')
    const beta = repo.addWorktree('feat-beta')
    assert.strictEqual(await title(['--dir', alpha, '--session', 's1']), 'acme · feat-alpha · 2/3')
    assert.strictEqual(
      await title(['--dir', beta, '--session', 's1', '--current', 'acme · feat-alpha · 2/3']),
      'acme · feat-beta · 1/1',
    )
    assert.strictEqual(await title(['--dir', alpha, '--session', 's2']), 'acme · feat-alpha · 2/3')
    assert.strictEqual(await title(['--dir', alpha, '--session', 's2', '--current', 'my own name']), null)
    assert.strictEqual(await title(['--dir', alpha, '--session', 's2', '--current', 'my own name']), null)
    assert.strictEqual(
      await title(['--dir', beta, '--session', 's2', '--current', 'my own name']),
      'acme · feat-beta · 1/1',
    )
  } finally {
    repo.cleanup()
  }
})

test('stays silent about the spec: the primary checkout is not named after the only spec in flight', async () => {
  const repo = project()
  try {
    repo.addWorktree('feat-alpha')
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's1', '--prompt', 'look around']), 'acme · look around')
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's3']), null, 'no spec and no prompt names nothing')
  } finally {
    repo.cleanup()
  }
})

test('spec-env title: the primary checkout on a spec branch is that spec (checkout mode)', async () => {
  const repo = project({ mode: 'checkout' })
  try {
    repo.git('switch', '-q', '-c', 'feat/beta')
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's1']), 'acme · feat-beta · 1/1')
  } finally {
    repo.cleanup()
  }
})

test('spec-env title --cleared answers null and marks the session', async () => {
  const repo = project()
  try {
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 'new', '--cleared']), null)
    const entry = JSON.parse(fs.readFileSync(path.join(repo.dir, '.spec-env', 'titles.json'), 'utf8')).sessions.new
    assert.strictEqual(entry.cleared, true)
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 'new', '--current', 'before clear', '--prompt', 'hi']), 'acme · hi')
  } finally {
    repo.cleanup()
  }
})

test('stays silent: session.title false', async () => {
  const repo = project({ session: { title: false } })
  try {
    const wt = repo.addWorktree('feat-alpha')
    assert.strictEqual(await title(['--dir', wt, '--session', 's1', '--prompt', 'go']), null)
    assert.ok(!fs.existsSync(path.join(repo.dir, '.spec-env', 'titles.json')))
  } finally {
    repo.cleanup()
  }
})

test('stays silent: a directory that is no skitterspec project', async () => {
  const s = scratch()
  try {
    assert.strictEqual(await title(['--dir', s.dir, '--session', 's1', '--prompt', 'go']), null)
  } finally {
    s.cleanup()
  }
})

test('stays silent: a project with no isolation config', async () => {
  const repo = makeRepo({ name: 'skitterspec-title-', config: null })
  try {
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's1', '--prompt', 'go']), null)
  } finally {
    repo.cleanup()
  }
})
