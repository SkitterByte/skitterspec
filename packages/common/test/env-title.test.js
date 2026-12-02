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

// The code lookup reads every project Claude Code has run in on this
// machine. Point it at an empty transcripts root so no test reads, or pins
// against, the real machine.
process.env.CLAUDE_CONFIG_DIR = require('node:fs').mkdtempSync(
  require('node:path').join(require('node:os').tmpdir(), 'skitterspec-code-cfg-'),
)
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { run } = require('../src/cli.js')
const { makeRepo } = require('./helpers/repo.js')
const {
  titleFor,
  ticketOf,
  titlePrefix,
  labelOf,
  decideTitle,
  pruneTitles,
  sessionTitle,
  readTitles,
  writeTitles,
  titlesPath,
  markCleared,
  finishOf,
  tabOf,
  namedSpecOf,
  namedTitle,
  hasPrefix,
} = require('../src/env/title.js')

const CONFIG = { registry: '.spec-env/registry.json', session: { title: true } }

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-title-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

// ── the shapes ─────────────────────────────────────────────────────────────

test('a spec with phases reads 🔄 n/total spec · project, n the phases done', () => {
  assert.strictEqual(
    titleFor({ project: 'skitterspec', spec: 'feat-global-install', phases: { done: 1, total: 4 } }),
    '🔄 1/4 feat-global-install · skitterspec',
  )
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases: { done: 0, total: 3 } }), '🔄 0/3 feat-x · p')
})

test('a spec with every phase built reads total/total, apart from one still building its last', () => {
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases: { done: 3, total: 3 } }), '🔄 3/3 feat-x · p')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases: { done: 2, total: 3 } }), '🔄 2/3 feat-x · p')
})

test('a finished spec reads ✅ or ➖ before its name', () => {
  const phases = { done: 3, total: 3 }
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, finished: 'complete' }), '✅ feat-x · p')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, finished: 'cancelled' }), '➖ feat-x · p')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, finished: 'other' }), '🔄 3/3 feat-x · p')
})

test('a spec with no phases reads name · project', () => {
  assert.strictEqual(titleFor({ project: 'p', spec: 'epic-things', phases: { done: 0, total: 0 } }), 'epic-things · p')
  assert.strictEqual(titleFor({ project: 'p', spec: 'bump-deps', phases: null }), 'bump-deps · p')
})

test('outside a spec it reads label · project, cut to 40 characters', () => {
  assert.strictEqual(titleFor({ project: 'p', label: 'fix the  login\nbug' }), 'fix the login bug · p')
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
  const d = decideTitle({ wanted: '🔄 0/3 feat-x · p', current: undefined, entry: null })
  assert.strictEqual(d.title, '🔄 0/3 feat-x · p')
  assert.deepStrictEqual(d.entry.titles, ['🔄 0/3 feat-x · p'])
  assert.strictEqual(d.entry.handsOff, false)
})

test('an unchanged title answers null', () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'] }
  assert.strictEqual(decideTitle({ wanted: '🔄 0/3 feat-x · p', current: '🔄 0/3 feat-x · p', entry }).title, null)
})

test("the hook's own title moves on when the phase does", () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'] }
  const d = decideTitle({ wanted: '🔄 1/3 feat-x · p', current: '🔄 0/3 feat-x · p', entry })
  assert.strictEqual(d.title, '🔄 1/3 feat-x · p')
  assert.deepStrictEqual(d.entry.titles, ['🔄 0/3 feat-x · p', '🔄 1/3 feat-x · p'])
})

test('a change of spec retitles, and so does leaving one', () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'] }
  assert.strictEqual(
    decideTitle({ wanted: '🔄 0/2 feat-y · p', current: '🔄 0/3 feat-x · p', entry }).title,
    '🔄 0/2 feat-y · p',
  )
  assert.strictEqual(decideTitle({ wanted: 'hello · p', current: '🔄 0/3 feat-x · p', entry }).title, 'hello · p')
})

test('stays silent: a session renamed by hand is hands-off, across a phase change', () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'] }
  const renamed = decideTitle({ wanted: '🔄 0/3 feat-x · p', current: 'my own name', spec: 'feat-x', entry })
  assert.strictEqual(renamed.title, null)
  assert.strictEqual(renamed.entry.handsOff, true)
  assert.strictEqual(renamed.entry.handsOffSpec, 'feat-x')
  const moved = decideTitle({ wanted: '🔄 1/3 feat-x · p', current: 'my own name', spec: 'feat-x', entry: renamed.entry })
  assert.strictEqual(moved.title, null)
  assert.strictEqual(moved.entry.handsOff, true)
  assert.deepStrictEqual(moved.entry.titles, ['🔄 0/3 feat-x · p'], 'a title never set is never recorded')
})

test('hands-off lifts when the session moves to another spec, or into or out of one', () => {
  const off = (handsOffSpec) => ({ titles: ['🔄 0/3 feat-x · p'], handsOff: true, handsOffSpec })
  const other = decideTitle({ wanted: '🔄 0/2 feat-y · p', current: 'my own name', spec: 'feat-y', entry: off('feat-x') })
  assert.strictEqual(other.title, '🔄 0/2 feat-y · p')
  assert.strictEqual(other.entry.handsOff, false)
  assert.strictEqual(other.entry.handsOffSpec, undefined)
  assert.strictEqual(
    decideTitle({ wanted: 'hello · p', current: 'my own name', spec: null, entry: off('feat-x') }).title,
    'hello · p',
  )
  assert.strictEqual(
    decideTitle({ wanted: '🔄 0/3 feat-x · p', current: 'my own name', spec: 'feat-x', entry: off(null) }).title,
    '🔄 0/3 feat-x · p',
  )
})

test('stays silent: a hands-off record that never saw where it began adopts the spec it is in', () => {
  const legacy = { titles: ['🔄 0/3 feat-x · p'], handsOff: true }
  const d = decideTitle({ wanted: '🔄 0/2 feat-y · p', current: 'my own name', spec: 'feat-y', entry: legacy })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.handsOff, true)
  assert.strictEqual(d.entry.handsOffSpec, 'feat-y')
})

test('stays silent: a spec change with nothing to title it keeps hands-off and where it began', () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'], handsOff: true, handsOffSpec: 'feat-x' }
  const d = decideTitle({ wanted: null, current: 'my own name', spec: 'feat-y', entry })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.handsOff, true)
  assert.strictEqual(d.entry.handsOffSpec, 'feat-x')
})

test('hands-off lifts when the session is renamed back to a title the hook set', () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'], handsOff: true }
  const d = decideTitle({ wanted: '🔄 1/3 feat-x · p', current: '🔄 0/3 feat-x · p', entry })
  assert.strictEqual(d.title, '🔄 1/3 feat-x · p')
  assert.strictEqual(d.entry.handsOff, false)
})

test('hands-off lifts when the custom title is gone altogether', () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'], handsOff: true }
  const d = decideTitle({ wanted: '🔄 0/3 feat-x · p', current: undefined, entry })
  assert.strictEqual(d.title, '🔄 0/3 feat-x · p')
  assert.strictEqual(d.entry.handsOff, false)
})

test('a title equal to the one wanted is adopted when the record lost the session', () => {
  const d = decideTitle({ wanted: '🔄 0/3 feat-x · p', current: '🔄 0/3 feat-x · p', entry: null })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.handsOff, false)
  assert.deepStrictEqual(d.entry.titles, ['🔄 0/3 feat-x · p'])
})

test('stays silent: nothing wanted leaves a hook-owned title as it is', () => {
  const entry = { titles: ['🔄 0/3 feat-x · p'] }
  assert.strictEqual(decideTitle({ wanted: null, current: '🔄 0/3 feat-x · p', entry }).title, null)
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
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'first thing' }), 'first thing · p')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'first thing · p', prompt: 'second thing' }), null)
    // Into a spec and out again: back to the name it started with.
    assert.strictEqual(
      sessionTitle({ ...ctx, current: 'first thing · p', spec: 'feat-x', phases: { done: 0, total: 2 }, prompt: 'go' }),
      '🔄 0/2 feat-x · p',
    )
    assert.strictEqual(sessionTitle({ ...ctx, current: '🔄 0/2 feat-x · p', prompt: 'later' }), 'first thing · p')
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
  const d = decideTitle({ wanted: 'hi · p', current: 'before clear', entry })
  assert.strictEqual(d.title, 'hi · p')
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
    assert.strictEqual(sessionTitle({ ...old, prompt: 'hi' }), 'hi · p')
    // A hand rename gets the prefix a prompt late, and is then left alone.
    assert.strictEqual(sessionTitle({ ...old, current: 'before clear', prompt: 'hello' }), 'before clear · p')
    assert.strictEqual(sessionTitle({ ...old, current: 'before clear · p', prompt: 'hello' }), null)
    // /clear: a new id, the old title carried onto it.
    assert.strictEqual(markCleared({ rootDir: s.dir, config: CONFIG, sessionId: 'new' }), true)
    const neu = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 'new' }
    assert.strictEqual(sessionTitle({ ...neu, current: 'before clear · p', prompt: 'hi again' }), 'hi again · p')
    assert.strictEqual(sessionTitle({ ...neu, current: 'hi again · p', prompt: 'more' }), null)
    // A /rename after the clear is the user's: prefixed once, then held.
    assert.strictEqual(sessionTitle({ ...neu, current: 'mine now', prompt: 'more' }), 'mine now · p')
    assert.strictEqual(sessionTitle({ ...neu, current: 'mine now · p', prompt: 'more' }), null)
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
    assert.strictEqual(sessionTitle({ ...ctx, current: 'before clear', prompt: 'go' }), '🔄 0/2 feat-x · p')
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

// ── state first, and the hand-back (feat-session-title-idle) ───────────────

test('an old-shape title the hook set is replaced on the next prompt', () => {
  const entry = { titles: ['p · feat-x · 2/3'], handsOff: false, label: null }
  const d = decideTitle({ wanted: '🔄 1/3 feat-x · p', current: 'p · feat-x · 2/3', spec: 'feat-x', entry })
  assert.strictEqual(d.title, '🔄 1/3 feat-x · p')
})

test('/rename . hands a hands-off session back as No spec', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'first thing' }), 'first thing · p')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'my name', prompt: 'more' }), 'my name · p')
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.handsOff, true)
    assert.strictEqual(sessionTitle({ ...ctx, current: '.', prompt: 'deploy the docs' }), 'No spec · p')
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.handsOff, false)
    // And it sticks, as the first prompt's label did.
    assert.strictEqual(sessionTitle({ ...ctx, current: 'No spec · p', prompt: 'later' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.label, 'No spec')
  } finally {
    s.cleanup()
  }
})

test('/rename . in a spec goes back to the spec title', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', spec: 'feat-x', phases: { done: 1, total: 2 } }
    assert.strictEqual(sessionTitle({ ...ctx, current: '.', prompt: 'go' }), '🔄 1/2 feat-x · p')
  } finally {
    s.cleanup()
  }
})

test('stays silent: a title that merely contains a dot is still a hand rename', () => {
  const d = decideTitle({ wanted: 'hi · p', current: 'v2.0 work', entry: { titles: ['hi · p'] } })
  assert.strictEqual(d.title, null)
  assert.strictEqual(d.entry.handsOff, true)
})

// ── finishing from the prompt (feat-session-title-idle phase 4) ───────────

test('a prompt that starts with /spec-complete or /spec-cancel is a finish', () => {
  assert.deepStrictEqual(finishOf('/spec-complete'), { finished: 'complete', name: null })
  assert.deepStrictEqual(finishOf('/spec-complete feat-x --keep-env'), { finished: 'complete', name: 'feat-x' })
  assert.deepStrictEqual(finishOf('/spec-cancel --why feat-y'), { finished: 'cancelled', name: 'feat-y' })
  for (const p of ['/spec-completed', 'should I /spec-complete now?', '/spec-cancelled', '', null]) {
    assert.strictEqual(finishOf(p), null, String(p))
  }
})

test('a finish shows ✅, and the next prompt outside a spec starts a fresh label', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    const inSpec = { ...ctx, spec: 'feat-x', phases: { done: 2, total: 2 } }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'morning' }), 'morning · p')
    assert.strictEqual(sessionTitle({ ...inSpec, current: 'morning · p', prompt: 'go' }), '🔄 2/2 feat-x · p')
    assert.strictEqual(
      sessionTitle({ ...inSpec, current: '🔄 2/2 feat-x · p', prompt: '/spec-complete', finished: 'complete' }),
      '✅ feat-x · p',
    )
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.finished, true)
    assert.strictEqual(sessionTitle({ ...ctx, current: '✅ feat-x · p', prompt: 'deploy the docs' }), 'deploy the docs · p')
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.finished, undefined)
  } finally {
    s.cleanup()
  }
})

test('stays silent: a hands-off session shows no finish and keeps its label', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    const inSpec = { ...ctx, spec: 'feat-x', phases: { done: 2, total: 2 } }
    sessionTitle({ ...ctx, prompt: 'morning' })
    sessionTitle({ ...inSpec, current: 'morning · p', prompt: 'go' })
    assert.strictEqual(sessionTitle({ ...inSpec, current: 'mine', prompt: 'x' }), 'mine · p')
    assert.strictEqual(sessionTitle({ ...inSpec, current: 'mine · p', prompt: '/spec-complete', finished: 'complete' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.finished, undefined)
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
    assert.strictEqual(await title(['--dir', deep, '--session', 's1', '--prompt', 'go']), 'ACM 🔄 1/3 feat-alpha')
    // The phase is ticked off in the worktree, and the next prompt carries it.
    fs.writeFileSync(path.join(wt, 'specs/in-progress/feat-alpha/02-two.md'), phase('✅'))
    assert.strictEqual(
      await title(['--dir', wt, '--session', 's1', '--current', 'ACM 🔄 1/3 feat-alpha']),
      'ACM 🔄 2/3 feat-alpha',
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
    assert.strictEqual(await title(['--dir', alpha, '--session', 's1']), 'ACM 🔄 1/3 feat-alpha')
    assert.strictEqual(
      await title(['--dir', beta, '--session', 's1', '--current', 'ACM 🔄 1/3 feat-alpha']),
      'ACM 🔄 0/1 feat-beta',
    )
    assert.strictEqual(await title(['--dir', alpha, '--session', 's2']), 'ACM 🔄 1/3 feat-alpha')
    assert.strictEqual(await title(['--dir', alpha, '--session', 's2', '--current', 'my own name']), 'ACM · my own name')
    assert.strictEqual(await title(['--dir', alpha, '--session', 's2', '--current', 'ACM · my own name']), null)
    assert.strictEqual(
      await title(['--dir', beta, '--session', 's2', '--current', 'ACM · my own name']),
      'ACM 🔄 0/1 feat-beta',
    )
  } finally {
    repo.cleanup()
  }
})

test('stays silent about the spec: the primary checkout is not named after the only spec in flight', async () => {
  const repo = project()
  try {
    repo.addWorktree('feat-alpha')
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's1', '--prompt', 'look around']), 'ACM · look around')
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's3']), null, 'no spec and no prompt names nothing')
  } finally {
    repo.cleanup()
  }
})

test('spec-env title: the primary checkout on a spec branch is that spec (checkout mode)', async () => {
  const repo = project({ mode: 'checkout' })
  try {
    repo.git('switch', '-q', '-c', 'feat/beta')
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's1']), 'ACM 🔄 0/1 feat-beta')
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
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 'new', '--current', 'before clear', '--prompt', 'hi']), 'ACM · hi')
  } finally {
    repo.cleanup()
  }
})

test('spec-env title: /spec-complete marks ✅ only when every phase is done; /spec-cancel marks ➖', async () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    const t = (prompt, current) =>
      title(['--dir', wt, '--session', 's1', ...(current ? ['--current', current] : []), '--prompt', prompt])
    assert.strictEqual(await t('go'), 'ACM 🔄 1/3 feat-alpha')
    // Phases still open: the completion will refuse, so no ✅.
    assert.strictEqual(await t('/spec-complete', 'ACM 🔄 1/3 feat-alpha'), null)
    assert.strictEqual(await t('/spec-cancel', 'ACM 🔄 1/3 feat-alpha'), 'ACM ➖ feat-alpha')
    for (const f of ['02-two.md', '03-three.md']) fs.writeFileSync(path.join(wt, 'specs/in-progress/feat-alpha', f), phase('✅'))
    assert.strictEqual(await t('/spec-complete', 'ACM ➖ feat-alpha'), 'ACM ✅ feat-alpha')
    assert.strictEqual(await t('/spec-complete feat-alpha', 'ACM ✅ feat-alpha'), null)
    // A mention mid-sentence is not the run.
    assert.strictEqual(await t('is it time to /spec-complete?', 'ACM ✅ feat-alpha'), 'ACM 🔄 3/3 feat-alpha')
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

// ── /spec-tab (feat-spec-tab) ──────────────────────────────────────────────

test('a prompt that starts with /spec-tab names the session or hands it back', () => {
  assert.deepStrictEqual(tabOf('/spec-tab release prep'), { name: 'release prep', prefix: true })
  assert.deepStrictEqual(tabOf('  /spec-tab   two\n words '), { name: 'two words', prefix: true })
  assert.deepStrictEqual(tabOf('/spec-tab'), { name: null, prefix: true })
  assert.deepStrictEqual(tabOf('/spec-tab .'), { name: null, prefix: true })
  assert.deepStrictEqual(tabOf('/spec-tab --no-prefix release prep'), { name: 'release prep', prefix: false })
  assert.deepStrictEqual(tabOf('/spec-tab release prep --no-prefix'), { name: 'release prep', prefix: false })
  assert.deepStrictEqual(tabOf('/spec-tab --no-prefix'), { name: null, prefix: false })
  for (const p of ['/spec-table', 'what does /spec-tab do?', '/spec-tada', '', null]) {
    assert.strictEqual(tabOf(p), null, String(p))
  }
})

test('/spec-tab <name> is set on its prompt, held across a phase, and lifted by a move to another spec', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    const inX = { ...ctx, spec: 'feat-x', phases: { done: 0, total: 2 } }
    assert.strictEqual(sessionTitle({ ...inX, prompt: 'go' }), '🔄 0/2 feat-x · p')
    assert.strictEqual(sessionTitle({ ...inX, current: '🔄 0/2 feat-x · p', prompt: '/spec-tab release prep' }), 'release prep · p')
    const entry = readTitles(s.dir, CONFIG).sessions.s1
    assert.strictEqual(entry.handsOff, true)
    assert.strictEqual(entry.handsOffSpec, 'feat-x')
    assert.ok(!entry.titles.includes('release prep · p'))
    // The phase moves on: the name is the user's, so it stays.
    const later = { ...inX, phases: { done: 1, total: 2 }, current: 'release prep · p' }
    assert.strictEqual(sessionTitle({ ...later, prompt: 'next' }), null)
    // Asking for the name it already carries prints nothing.
    assert.strictEqual(sessionTitle({ ...later, prompt: '/spec-tab release prep' }), null)
    // Another spec: a name chosen for one piece of work is stale on the next.
    const inY = { ...ctx, spec: 'feat-y', phases: { done: 0, total: 1 }, current: 'release prep · p' }
    assert.strictEqual(sessionTitle({ ...inY, prompt: 'on to y' }), '🔄 0/1 feat-y · p')
  } finally {
    s.cleanup()
  }
})

test('bare /spec-tab outside a spec reads No spec, from a named session and from one never named', () => {
  const s = scratch()
  try {
    const named = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    assert.strictEqual(sessionTitle({ ...named, prompt: '/spec-tab mine' }), 'mine · p')
    assert.strictEqual(sessionTitle({ ...named, current: 'mine · p', prompt: '/spec-tab' }), 'No spec · p')
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.handsOff, false)
    assert.strictEqual(sessionTitle({ ...named, current: 'No spec · p', prompt: 'something else entirely' }), null)
    const plain = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's2', code: 'SKS' }
    assert.strictEqual(sessionTitle({ ...plain, prompt: 'first thing' }), 'SKS · first thing')
    assert.strictEqual(sessionTitle({ ...plain, current: 'SKS · first thing', prompt: '/spec-tab .' }), 'SKS · No spec')
  } finally {
    s.cleanup()
  }
})

test('bare /spec-tab in a spec goes back to the spec title', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', spec: 'feat-x', phases: { done: 1, total: 2 } }
    assert.strictEqual(sessionTitle({ ...ctx, current: 'my name', prompt: 'hello' }), 'my name · p')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'my name · p', prompt: '/spec-tab' }), '🔄 1/2 feat-x · p')
  } finally {
    s.cleanup()
  }
})

test('stays silent: a prompt that only mentions /spec-tab changes nothing', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'first thing' }), 'first thing · p')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'first thing · p', prompt: 'should I run /spec-tab here?' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.label, 'first thing')
    // A hand rename is still the user's when the next prompt only mentions it.
    assert.strictEqual(sessionTitle({ ...ctx, current: 'my name · p', prompt: 'is /spec-tab better?' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.handsOff, true)
  } finally {
    s.cleanup()
  }
})

test('stays silent: /spec-tab with session.title off, or with no session id, writes nothing', () => {
  const s = scratch()
  try {
    const off = { ...CONFIG, session: { title: false } }
    assert.strictEqual(sessionTitle({ rootDir: s.dir, config: off, project: 'p', sessionId: 's1', prompt: '/spec-tab x' }), null)
    assert.strictEqual(sessionTitle({ rootDir: s.dir, config: CONFIG, project: 'p', prompt: '/spec-tab x' }), null)
    assert.ok(!fs.existsSync(titlesPath(s.dir, CONFIG)))
  } finally {
    s.cleanup()
  }
})

test('a /clear and a finish still take a label from the prompt, not No spec', () => {
  const s = scratch()
  try {
    markCleared({ rootDir: s.dir, config: CONFIG, sessionId: 'new' })
    const neu = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 'new' }
    assert.strictEqual(sessionTitle({ ...neu, current: 'before clear', prompt: 'hi again' }), 'hi again · p')
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    const inSpec = { ...ctx, spec: 'feat-x', phases: { done: 2, total: 2 } }
    assert.strictEqual(sessionTitle({ ...inSpec, prompt: '/spec-complete', finished: 'complete' }), '✅ feat-x · p')
    assert.strictEqual(sessionTitle({ ...ctx, current: '✅ feat-x · p', prompt: 'what next' }), 'what next · p')
  } finally {
    s.cleanup()
  }
})

// A background task finishing reaches the hook as a prompt whose text is the
// harness's notification, not anything the user typed
// (bug-title-label-task-notification).
const NOTICE = '<task-notification>\n<task-id>bdfk28xb8</task-id>\n<status>completed</status>\n</task-notification>'

test('a task notification is never a label: after a finish, after a /clear, and as a first prompt', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    const inSpec = { ...ctx, spec: 'feat-x', phases: { done: 2, total: 2 } }
    assert.strictEqual(sessionTitle({ ...inSpec, prompt: '/spec-complete', finished: 'complete' }), '✅ feat-x · p')
    // The finished title stays through the notification, and the prompt after
    // it still starts the session afresh.
    assert.strictEqual(sessionTitle({ ...ctx, current: '✅ feat-x · p', prompt: NOTICE }), null)
    assert.strictEqual(sessionTitle({ ...ctx, current: '✅ feat-x · p', prompt: 'what next' }), 'what next · p')

    markCleared({ rootDir: s.dir, config: CONFIG, sessionId: 'new' })
    const neu = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 'new' }
    assert.strictEqual(sessionTitle({ ...neu, current: 'before clear', prompt: NOTICE }), null)
    assert.strictEqual(sessionTitle({ ...neu, current: 'before clear', prompt: 'hi again' }), 'hi again · p')

    const first = { ...ctx, sessionId: 'first' }
    assert.strictEqual(sessionTitle({ ...first, prompt: NOTICE }), null)
    assert.strictEqual(sessionTitle({ ...first, prompt: 'hello' }), 'hello · p')
  } finally {
    s.cleanup()
  }
})

test('a label a notification already left behind is dropped on the next prompt', () => {
  const s = scratch()
  try {
    const bad = '<task-notification> <task-id>bdfk28xb8</task…'
    writeTitles(s.dir, CONFIG, {
      s1: { titles: [`${bad} · p`], handsOff: false, label: bad, at: new Date().toISOString() },
    })
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', current: `${bad} · p` }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'carry on' }), 'carry on · p')
  } finally {
    s.cleanup()
  }
})

test('stays silent about notifications: a typed prompt that mentions one, and a notification in a spec', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1' }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'why did <task-notification> show up?' }), 'why did <task-notification> show up? · p')
    // In a spec the title never came from the label, so a wake still retitles.
    const inSpec = { ...ctx, sessionId: 's2', spec: 'feat-x', phases: { done: 1, total: 2 } }
    assert.strictEqual(sessionTitle({ ...inSpec, prompt: NOTICE }), '🔄 1/2 feat-x · p')
  } finally {
    s.cleanup()
  }
})

async function tabLine(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(['spec-env', 'title', ...argv])
  } finally {
    process.stdout.write = orig
  }
  return out.trim()
}

test('spec-env title --tab says what /spec-tab asked for, and sets nothing', async () => {
  const repo = project()
  try {
    assert.strictEqual(await tabLine(['--dir', repo.dir, '--tab', 'release  prep']), "spec-tab: named: release prep (after the project's prefix)")
    assert.strictEqual(await tabLine(['--dir', repo.dir, '--tab', 'release prep --no-prefix']), 'spec-tab: named: release prep (no prefix)')
    assert.match(await tabLine(['--dir', repo.dir, '--tab', '']), /^spec-tab: handed back/)
    assert.match(await tabLine(['--dir', repo.dir, '--tab', '.']), /^spec-tab: handed back/)
    assert.match(await tabLine(['--dir', repo.dir, '--tab']), /^spec-tab: handed back/)
    assert.ok(!fs.existsSync(path.join(repo.dir, '.spec-env', 'titles.json')))
  } finally {
    repo.cleanup()
  }
})

test('spec-env title --tab says session titles are off, when they are', async () => {
  const repo = project({ session: { title: false } })
  try {
    assert.match(await tabLine(['--dir', repo.dir, '--tab', 'x']), /^spec-tab: session titles are off .*nothing changed$/)
  } finally {
    repo.cleanup()
  }
})

test('spec-env title: a /spec-tab prompt names the session, and a bare one hands it back', async () => {
  const repo = project()
  try {
    const at = ['--dir', repo.dir, '--session', 's1']
    assert.strictEqual(await title([...at, '--prompt', '/spec-tab release prep']), 'ACM · release prep')
    assert.strictEqual(await title([...at, '--current', 'ACM · release prep', '--prompt', 'carry on']), null)
    assert.strictEqual(await title([...at, '--current', 'ACM · release prep', '--prompt', '/spec-tab --no-prefix mine']), 'mine')
    // A --no-prefix name is not taken for a hand rename and prefixed after all.
    assert.strictEqual(await title([...at, '--current', 'mine', '--prompt', 'carry on']), null)
    assert.strictEqual(await title([...at, '--current', 'mine', '--prompt', '/spec-tab']), 'ACM · No spec')
  } finally {
    repo.cleanup()
  }
})

test('a name keeps the prefix: the code, else the project last; --no-prefix gives it bare', () => {
  assert.strictEqual(namedTitle({ name: 'release prep', project: 'p', code: 'SKS' }), 'SKS · release prep')
  assert.strictEqual(namedTitle({ name: 'release prep', project: 'p' }), 'release prep · p')
  assert.strictEqual(namedTitle({ name: 'release prep', project: 'p', code: 'SKS', prefix: false }), 'release prep')
  // No project to name: the name alone, never a dangling separator.
  assert.strictEqual(namedTitle({ name: 'release prep' }), 'release prep')
  // A typed name is never cut, unlike a label.
  const long = 'a name that runs well past the forty characters a label gets'
  assert.strictEqual(namedTitle({ name: long, code: 'SKS' }), `SKS · ${long}`)
})

test('/spec-tab --no-prefix names the session bare, and it is held like any name', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS' }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: '/spec-tab release prep' }), 'SKS · release prep')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'SKS · release prep', prompt: '/spec-tab --no-prefix release prep' }), 'release prep')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'release prep', prompt: 'more' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.handsOff, true)
  } finally {
    s.cleanup()
  }
})

// ── a hand rename gets the prefix (feat-spec-tab decision 11) ─────────────

test('a hand rename is prefixed a prompt late, with the code or the project, and stays the user\'s', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS' }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: 'first thing' }), 'SKS · first thing')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'mine', prompt: 'more' }), 'SKS · mine')
    const entry = readTitles(s.dir, CONFIG).sessions.s1
    assert.strictEqual(entry.handsOff, true)
    assert.ok(!entry.titles.includes('SKS · mine'))
    // Held from then on, and lifted by a move into a spec, as any name is.
    const inX = { ...ctx, spec: 'feat-x', phases: { done: 0, total: 2 } }
    assert.strictEqual(sessionTitle({ ...ctx, current: 'SKS · mine', prompt: 'more' }), null)
    assert.strictEqual(sessionTitle({ ...inX, current: 'SKS · mine', prompt: 'into x' }), 'SKS 🔄 0/2 feat-x')
  } finally {
    s.cleanup()
  }
})

test('stays silent: a rename that already carries the prefix is left exactly as typed', () => {
  assert.strictEqual(hasPrefix('SKS notes', { project: 'p', code: 'SKS' }), true)
  assert.strictEqual(hasPrefix('notes · p', { project: 'p' }), true)
  assert.strictEqual(hasPrefix('SKSnotes', { project: 'p', code: 'SKS' }), false)
  // No project and no code: nothing to prefix with, so nothing is.
  assert.strictEqual(hasPrefix('notes', {}), true)
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS' }
    sessionTitle({ ...ctx, prompt: 'first thing' })
    assert.strictEqual(sessionTitle({ ...ctx, current: 'SKS notes', prompt: 'more' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.handsOff, true)
  } finally {
    s.cleanup()
  }
})

// ── the ticket (feat-title-ticket) ─────────────────────────────────────────

test('the prefix is the code, the code and the ticket, or the ticket standing in for the code', () => {
  assert.strictEqual(titlePrefix({ code: 'SKS' }), 'SKS')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: '#132' }), 'SKS-132')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'SKS-29' }), 'SKS-29')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'ENG-29' }), 'SKS ENG-29')
  // Exact and case-sensitive: only `<code>-…` stands in.
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'sks-29' }), 'SKS sks-29')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'SKSX-29' }), 'SKS SKSX-29')
  // A bare number joins the code, with or without its `#`.
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: '132' }), 'SKS-132')
  // Azure Boards stamps `AB#1234`: its number joins the code like a bare one.
  assert.strictEqual(titlePrefix({ code: 'ERQ', ticket: 'AB#1234' }), 'ERQ-1234')
  // Neither a bare number nor a key: beside the code, as stamped.
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: '#12a' }), 'SKS #12a')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'GH#12' }), 'SKS GH#12')
  // Stays silent: only Azure's exact `AB#<digits>` joins, never a lookalike.
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'LAB#12' }), 'SKS LAB#12')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'ab#12' }), 'SKS ab#12')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'AB12' }), 'SKS AB12')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: 'AB#12a' }), 'SKS AB#12a')
  assert.strictEqual(titlePrefix({ code: 'SKS', ticket: '#' }), 'SKS #')
  // No code: nothing to join, so the id is shown as stamped.
  assert.strictEqual(titlePrefix({ ticket: '#132' }), '#132')
  assert.strictEqual(titlePrefix({ ticket: '132' }), '132')
  assert.strictEqual(titlePrefix({ ticket: 'AB#1234' }), 'AB#1234')
  assert.strictEqual(titlePrefix({}), null)
})

test('a linked spec carries its ticket joined to the code, in every shape', () => {
  const linked = { project: 'p', spec: 'feat-x', code: 'SKS', ticket: '#132' }
  assert.strictEqual(titleFor({ ...linked, phases: { done: 1, total: 4 } }), 'SKS-132 🔄 1/4 feat-x')
  const phases = { done: 4, total: 4 }
  assert.strictEqual(titleFor({ ...linked, phases, finished: 'complete' }), 'SKS-132 ✅ feat-x')
  assert.strictEqual(titleFor({ ...linked, phases, finished: 'cancelled' }), 'SKS-132 ➖ feat-x')
  assert.strictEqual(titleFor({ ...linked, spec: 'epic-things', phases: null }), 'SKS-132 · epic-things')
  // An id that starts with the code stands in for it; any other shows beside it.
  assert.strictEqual(titleFor({ ...linked, ticket: 'SKS-29', phases: { done: 1, total: 4 } }), 'SKS-29 🔄 1/4 feat-x')
  assert.strictEqual(titleFor({ ...linked, ticket: 'SKS-29', phases: null }), 'SKS-29 · feat-x')
  assert.strictEqual(titleFor({ ...linked, ticket: 'ENG-29', phases: { done: 1, total: 4 } }), 'SKS ENG-29 🔄 1/4 feat-x')
  assert.strictEqual(titleFor({ ...linked, code: 'ERQ', ticket: 'AB#1234', phases: { done: 1, total: 4 } }), 'ERQ-1234 🔄 1/4 feat-x')
})

test('without a code the ticket leads and the project still ends the title', () => {
  const linked = { project: 'skitterspec', spec: 'feat-x', ticket: '#132' }
  assert.strictEqual(titleFor({ ...linked, phases: { done: 1, total: 4 } }), '#132 🔄 1/4 feat-x · skitterspec')
  assert.strictEqual(titleFor({ ...linked, phases: { done: 4, total: 4 }, finished: 'complete' }), '#132 ✅ feat-x · skitterspec')
  assert.strictEqual(titleFor({ ...linked, phases: null }), '#132 · feat-x · skitterspec')
})

test('stays silent about the ticket: unlinked, over-long, blank, or in no spec reads as before', () => {
  const phases = { done: 1, total: 4 }
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', code: 'SKS', phases }), 'SKS 🔄 1/4 feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', code: 'SKS', phases, ticket: null }), 'SKS 🔄 1/4 feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', code: 'SKS', phases, ticket: '   ' }), 'SKS 🔄 1/4 feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', code: 'SKS', phases, ticket: 42 }), 'SKS 🔄 1/4 feat-x')
  // Half an id is worse than none: 17 characters is no ticket, 16 is one.
  assert.strictEqual(ticketOf('#' + '1'.repeat(16)), null)
  assert.strictEqual(ticketOf('#' + '1'.repeat(15)), '#' + '1'.repeat(15))
  assert.strictEqual(ticketOf(' AB  12 '), 'AB 12')
  assert.strictEqual(
    titleFor({ project: 'p', spec: 'feat-x', code: 'SKS', phases, ticket: 'x'.repeat(17) }),
    'SKS 🔄 1/4 feat-x',
  )
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, ticket: 'x'.repeat(17) }), '🔄 1/4 feat-x · p')
  // A title in no spec has no ticket to carry, whatever it is handed.
  assert.strictEqual(titleFor({ project: 'p', label: 'hello', code: 'SKS', ticket: '#132' }), 'SKS · hello')
  assert.strictEqual(titleFor({ project: 'p', label: 'hello', ticket: '#132' }), 'hello · p')
})

test('a title set before the ticket is replaced on the next prompt, and a spec linked mid-session gains it', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS', spec: 'feat-x' }
    const phases = { done: 0, total: 2 }
    assert.strictEqual(sessionTitle({ ...ctx, phases, prompt: 'go' }), 'SKS 🔄 0/2 feat-x')
    // The first push stamps the id; the next prompt carries it.
    assert.strictEqual(
      sessionTitle({ ...ctx, phases, ticket: '#132', current: 'SKS 🔄 0/2 feat-x', prompt: 'more' }),
      'SKS-132 🔄 0/2 feat-x',
    )
    assert.strictEqual(sessionTitle({ ...ctx, phases, ticket: '#132', current: 'SKS-132 🔄 0/2 feat-x' }), null)
    assert.strictEqual(
      sessionTitle({ ...ctx, phases: { done: 1, total: 2 }, ticket: '#132', current: 'SKS-132 🔄 0/2 feat-x' }),
      'SKS-132 🔄 1/2 feat-x',
    )
  } finally {
    s.cleanup()
  }
})

test('stays silent: a session named by hand keeps its name when its spec has a ticket', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS', spec: 'feat-x' }
    const phases = { done: 0, total: 2 }
    sessionTitle({ ...ctx, phases, prompt: 'go' })
    sessionTitle({ ...ctx, phases, current: 'SKS · mine', prompt: 'more' })
    assert.strictEqual(sessionTitle({ ...ctx, phases, ticket: '#132', current: 'SKS · mine', prompt: 'more' }), null)
  } finally {
    s.cleanup()
  }
})

const linkedOverview = (frontmatter) => `---\n${frontmatter}\n---\n\n# Alpha\n`

async function linkedTitle(overview, extra = {}) {
  const repo = project(extra)
  try {
    const wt = repo.addWorktree('feat-alpha')
    fs.writeFileSync(path.join(wt, 'specs/in-progress/feat-alpha/00-overview.md'), overview)
    return await title(['--dir', wt, '--session', 's1', '--prompt', 'go'])
  } finally {
    repo.cleanup()
  }
}

test('spec-env title: a linked spec carries the id its overview is stamped with', async () => {
  const github = linkedOverview('github_identifier: "#132"\ngithub_url: "https://example.invalid/132"')
  assert.strictEqual(await linkedTitle(github), 'ACM-132 🔄 1/3 feat-alpha')
  // The field the project names is the one read.
  assert.strictEqual(
    await linkedTitle(github, { branch: { pattern: '{type}/{slug}', identifierField: 'github_identifier' } }),
    'ACM-132 🔄 1/3 feat-alpha',
  )
  assert.strictEqual(await linkedTitle(linkedOverview('linear_identifier: ACM-29')), 'ACM-29 🔄 1/3 feat-alpha')
  assert.strictEqual(await linkedTitle(linkedOverview('linear_identifier: ENG-29')), 'ACM ENG-29 🔄 1/3 feat-alpha')
  // Git for Windows checks the frontmatter out CRLF.
  assert.strictEqual(await linkedTitle(github.replace(/\n/g, '\r\n')), 'ACM-132 🔄 1/3 feat-alpha')
})

test('spec-env title stays silent about the ticket: no frontmatter, no id, or an over-long one', async () => {
  assert.strictEqual(await linkedTitle('# Alpha\n'), 'ACM 🔄 1/3 feat-alpha')
  assert.strictEqual(await linkedTitle(linkedOverview('title: Alpha')), 'ACM 🔄 1/3 feat-alpha')
  assert.strictEqual(await linkedTitle(linkedOverview('github_identifier: ""')), 'ACM 🔄 1/3 feat-alpha')
  assert.strictEqual(
    await linkedTitle(linkedOverview(`github_identifier: "${'9'.repeat(40)}"`)),
    'ACM 🔄 1/3 feat-alpha',
  )
})

test('spec-env title: /spec-complete <name> shows the named spec with its own ticket', async () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    const beta = repo.addWorktree('feat-beta')
    fs.writeFileSync(
      path.join(beta, 'specs/in-progress/feat-beta/00-overview.md'),
      linkedOverview('github_identifier: "#7"'),
    )
    fs.writeFileSync(path.join(beta, 'specs/in-progress/feat-beta/01-one.md'), phase('✅'))
    assert.strictEqual(
      await title(['--dir', wt, '--session', 's1', '--prompt', '/spec-complete feat-beta']),
      'ACM-7 ✅ feat-beta',
    )
  } finally {
    repo.cleanup()
  }
})

// ── the ticket on a name (feat-title-ticket phase 2) ───────────────────────

test('a name given in a linked spec carries the ticket in its prefix; --no-prefix drops it all', () => {
  assert.strictEqual(namedTitle({ name: 'release prep', project: 'p', code: 'SKS', ticket: '#132' }), 'SKS-132 · release prep')
  assert.strictEqual(namedTitle({ name: 'release prep', project: 'p', code: 'SKS', ticket: 'SKS-29' }), 'SKS-29 · release prep')
  assert.strictEqual(namedTitle({ name: 'release prep', project: 'p', code: 'SKS', ticket: 'ENG-29' }), 'SKS ENG-29 · release prep')
  assert.strictEqual(namedTitle({ name: 'release prep', project: 'p', ticket: '#132' }), '#132 · release prep · p')
  assert.strictEqual(namedTitle({ name: 'release prep', ticket: '#132' }), '#132 · release prep')
  assert.strictEqual(
    namedTitle({ name: 'release prep', project: 'p', code: 'SKS', ticket: '#132', prefix: false }),
    'release prep',
  )
  // An id too long to show is no ticket here either.
  assert.strictEqual(namedTitle({ name: 'x', code: 'SKS', ticket: '9'.repeat(40) }), 'SKS · x')
})

test('/spec-tab <name> in a linked spec reads code, ticket, name, and is held across a phase', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS', spec: 'feat-x', ticket: '#132' }
    const phases = { done: 0, total: 2 }
    assert.strictEqual(sessionTitle({ ...ctx, phases, prompt: 'go' }), 'SKS-132 🔄 0/2 feat-x')
    assert.strictEqual(
      sessionTitle({ ...ctx, phases, current: 'SKS-132 🔄 0/2 feat-x', prompt: '/spec-tab release prep' }),
      'SKS-132 · release prep',
    )
    assert.strictEqual(
      sessionTitle({ ...ctx, phases: { done: 1, total: 2 }, current: 'SKS-132 · release prep', prompt: 'more' }),
      null,
    )
    assert.strictEqual(
      sessionTitle({ ...ctx, phases, current: 'SKS-132 · release prep', prompt: '/spec-tab --no-prefix mine' }),
      'mine',
    )
    assert.strictEqual(sessionTitle({ ...ctx, phases, current: 'mine', prompt: 'more' }), null)
    // Handed back, it is the spec's title again, ticket included.
    assert.strictEqual(sessionTitle({ ...ctx, phases, current: 'mine', prompt: '/spec-tab' }), 'SKS-132 🔄 0/2 feat-x')
  } finally {
    s.cleanup()
  }
})

test('/spec-tab <name> with an id that stands in for the code, and with no code', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', spec: 'feat-x', phases: { done: 0, total: 2 } }
    assert.strictEqual(
      sessionTitle({ ...ctx, sessionId: 's1', code: 'SKS', ticket: 'SKS-29', prompt: '/spec-tab mine' }),
      'SKS-29 · mine',
    )
    assert.strictEqual(
      sessionTitle({ ...ctx, sessionId: 's1', code: 'SKS', ticket: 'SKS-29', current: 'SKS-29 · mine', prompt: 'more' }),
      null,
    )
    assert.strictEqual(sessionTitle({ ...ctx, sessionId: 's2', ticket: '#132', prompt: '/spec-tab mine' }), '#132 · mine · p')
    assert.strictEqual(
      sessionTitle({ ...ctx, sessionId: 's2', ticket: '#132', current: '#132 · mine · p', prompt: 'more' }),
      null,
    )
  } finally {
    s.cleanup()
  }
})

test('a hand rename in a linked spec is given the ticket prefix a prompt late, once', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS', spec: 'feat-x', ticket: '#132' }
    const phases = { done: 0, total: 2 }
    sessionTitle({ ...ctx, phases, prompt: 'go' })
    assert.strictEqual(sessionTitle({ ...ctx, phases, current: 'mine', prompt: 'more' }), 'SKS-132 · mine')
    assert.strictEqual(sessionTitle({ ...ctx, phases, current: 'SKS-132 · mine', prompt: 'more' }), null)
    assert.strictEqual(readTitles(s.dir, CONFIG).sessions.s1.handsOff, true)
  } finally {
    s.cleanup()
  }
})

test('stays silent: a name that already starts with the code or the ticket prefix is not prefixed again', () => {
  const linked = { project: 'p', code: 'SKS', ticket: '#132' }
  assert.strictEqual(hasPrefix('SKS-132 · mine', linked), true)
  assert.strictEqual(hasPrefix('SKS · mine', linked), true)
  assert.strictEqual(hasPrefix('SKS-29 · mine', { project: 'p', code: 'SKS', ticket: 'SKS-29' }), true)
  assert.strictEqual(hasPrefix('SKS-29', { project: 'p', code: 'SKS', ticket: 'SKS-29' }), true)
  assert.strictEqual(hasPrefix('#132 · mine · p', { project: 'p', ticket: '#132' }), true)
  assert.strictEqual(hasPrefix('mine', linked), false)
  // A tab named in the earlier `SKS #132 · x` shape starts with the code.
  assert.strictEqual(hasPrefix('SKS #132 · x', linked), true)
  assert.strictEqual(hasPrefix('SKS-1325 · x', linked), false)
  assert.strictEqual(hasPrefix('SKS-29x', { project: 'p', code: 'SKS', ticket: 'SKS-29' }), false)
  const s = scratch()
  try {
    // Named before the spec was linked: the old prefix is left as typed.
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS', spec: 'feat-x' }
    const phases = { done: 0, total: 2 }
    assert.strictEqual(sessionTitle({ ...ctx, phases, prompt: '/spec-tab mine' }), 'SKS · mine')
    assert.strictEqual(sessionTitle({ ...ctx, phases, ticket: '#132', current: 'SKS · mine', prompt: 'more' }), null)
    assert.strictEqual(sessionTitle({ ...ctx, phases, ticket: 'SKS-29', current: 'SKS · mine', prompt: 'more' }), null)
  } finally {
    s.cleanup()
  }
})

test('stays silent: a named tab outside a spec takes no ticket, whatever it is handed', () => {
  const s = scratch()
  try {
    const ctx = { rootDir: s.dir, config: CONFIG, project: 'p', sessionId: 's1', code: 'SKS', ticket: '#132' }
    assert.strictEqual(sessionTitle({ ...ctx, prompt: '/spec-tab release prep' }), 'SKS · release prep')
    assert.strictEqual(sessionTitle({ ...ctx, current: 'SKS · release prep', prompt: 'more' }), null)
    assert.strictEqual(sessionTitle({ ...ctx, sessionId: 's2', prompt: 'first' }), 'SKS · first')
    assert.strictEqual(sessionTitle({ ...ctx, sessionId: 's2', current: 'mine', prompt: 'more' }), 'SKS · mine')
  } finally {
    s.cleanup()
  }
})

test('spec-env title: /spec-tab in a linked spec worktree names it with the ticket, and --tab says so', async () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    fs.writeFileSync(
      path.join(wt, 'specs/in-progress/feat-alpha/00-overview.md'),
      linkedOverview('github_identifier: "#132"'),
    )
    const at = ['--dir', wt, '--session', 's1']
    assert.strictEqual(await title([...at, '--prompt', '/spec-tab release prep']), 'ACM-132 · release prep')
    assert.strictEqual(await title([...at, '--current', 'ACM-132 · release prep', '--prompt', 'carry on']), null)
    assert.strictEqual(
      await tabLine(['--dir', wt, '--tab', 'release prep']),
      "spec-tab: named: release prep (after the project's prefix, with ticket #132)",
    )
    assert.strictEqual(await tabLine(['--dir', wt, '--tab', 'release prep --no-prefix']), 'spec-tab: named: release prep (no prefix)')
    // An unlinked spec's worktree says nothing about a ticket.
    const beta = repo.addWorktree('feat-beta')
    assert.strictEqual(
      await tabLine(['--dir', beta, '--tab', 'release prep']),
      "spec-tab: named: release prep (after the project's prefix)",
    )
  } finally {
    repo.cleanup()
  }
})

// ── a spec named on the prompt (bug-title-names-spec) ──────────────────────

test('spec-env title: a /spec-* command naming a spec titles the session after it, by name or ticket alike', async () => {
  const repo = project()
  try {
    repo.addWorktree('feat-alpha')
    fs.writeFileSync(
      path.join(repo.dir, 'specs/in-progress/feat-beta/00-overview.md'),
      linkedOverview('github_identifier: "#983"'),
    )
    const t = (session, prompt, current) =>
      title(['--dir', repo.dir, '--session', session, ...(current ? ['--current', current] : []), '--prompt', prompt])
    // Fresh session, on the base branch in the primary checkout: name and ticket agree.
    assert.strictEqual(await t('byName', '/spec-review feat-beta'), 'ACM-983 🔄 0/1 feat-beta')
    assert.strictEqual(await t('byRef', '/spec-review #983'), 'ACM-983 🔄 0/1 feat-beta')
    assert.strictEqual(await t('bare', '/spec-review 983'), 'ACM-983 🔄 0/1 feat-beta')
    // A handed-back session (`No spec`) takes the named spec too — the second tab.
    assert.strictEqual(await t('handed', '/spec-tab .'), 'ACM · No spec')
    assert.strictEqual(await t('handed', '/spec-review 983', 'ACM · No spec'), 'ACM-983 🔄 0/1 feat-beta')
    // It stays on that spec for the prompts after, until something moves it.
    assert.strictEqual(await t('handed', 'is it still on main?', 'ACM-983 🔄 0/1 feat-beta'), null)
    assert.strictEqual(await t('handed', '/spec-tab', 'ACM-983 🔄 0/1 feat-beta'), 'ACM · No spec')
  } finally {
    repo.cleanup()
  }
})

test('stays silent: a /spec-* argument that names no spec leaves the title as before', async () => {
  const repo = project()
  try {
    const t = (prompt, current) =>
      title(['--dir', repo.dir, '--session', 's1', ...(current ? ['--current', current] : []), '--prompt', prompt])
    assert.strictEqual(await t('/spec-review feat-nope'), 'ACM · /spec-review feat-nope')
    // `/spec` takes a description, never a spec: the label stays the first prompt's.
    assert.strictEqual(await t('/spec add a login page', 'ACM · /spec-review feat-nope'), null)
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's2', '--prompt', '/spec-review #4040']), 'ACM · /spec-review #4040')
  } finally {
    repo.cleanup()
  }
})

test('namedSpecOf reads the spec a lifecycle command names, and nothing else', () => {
  assert.strictEqual(namedSpecOf('/spec-review #983'), '#983')
  assert.strictEqual(namedSpecOf('  /spec-review feat-x please'), 'feat-x')
  assert.strictEqual(namedSpecOf('/spec-next --auto feat-x'), 'feat-x')
  assert.strictEqual(namedSpecOf('/spec-resume 983 the deploy is out'), '983')
  for (const p of ['/spec-review', '/spec add a page', '/spec-bug it broke', '/spec-complete feat-x', '/spec-tab x', 'run /spec-review 9', '/spec-reviewing x', null]) {
    assert.strictEqual(namedSpecOf(p), null, String(p))
  }
})
