'use strict'

/**
 * The session-title hook (feat-session-titles, phase 3): registered under
 * UserPromptSubmit, removed with the rest, and silent on every cannot-tell.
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
const { spawnSync } = require('node:child_process')

const { ensureHooks, removeHooks, HOOKS } = require('../src/env/hooks.js')
const { makeRepo } = require('./helpers/repo.js')
const { titleArgs, clearedArgs, eventOf, outputFor } = require('../assets/hooks/session-title.cjs')

const HOOK = path.join(__dirname, '..', 'assets', 'hooks', 'session-title.cjs')
const BIN = path.join(__dirname, '..', 'bin', 'skitterspec.js')

function tmp(prefix) {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
}
const settings = (dir, file = 'settings.json') => JSON.parse(fs.readFileSync(path.join(dir, '.claude', file), 'utf8'))

/* ---- the registration ------------------------------------------------------ */

test('the hook is one of ours, under UserPromptSubmit, with no matcher and a short timeout', () => {
  const h = HOOKS.find((k) => k.key === 'session-title')
  assert.ok(h)
  assert.strictEqual(h.event, 'UserPromptSubmit')
  assert.strictEqual(h.matcher, null)
  assert.ok(h.timeout <= 5)
})

test('the same script is registered on SessionStart for a /clear only', () => {
  const h = HOOKS.find((k) => k.key === 'session-title-clear')
  assert.ok(h)
  assert.strictEqual(h.event, 'SessionStart')
  assert.strictEqual(h.matcher, 'clear')
  assert.strictEqual(h.stem, '.claude/hooks/session-title')
  const dir = tmp('skitterspec-hooks-')
  ensureHooks(dir)
  const starts = settings(dir).hooks.SessionStart.filter((g) => /session-title\.cjs/.test(g.hooks[0].command))
  assert.deepStrictEqual(starts.map((g) => g.matcher), ['clear'])
  // Everything in that file was ours, the clear entry included, so removal
  // leaves nothing to keep (the caller deletes an emptied file).
  assert.strictEqual(removeHooks(dir, { dryRun: true }).emptied, true)
})

test('a clear start asks the engine to mark the session; other starts ask nothing', () => {
  assert.strictEqual(eventOf({ hook_event_name: 'SessionStart', source: 'clear' }), 'cleared')
  for (const source of ['startup', 'resume', 'compact', undefined]) {
    assert.strictEqual(eventOf({ hook_event_name: 'SessionStart', source }), null)
  }
  assert.strictEqual(eventOf({ hook_event_name: 'UserPromptSubmit' }), 'prompt')
  assert.deepStrictEqual(clearedArgs({ session_id: 'n1' }, '/w'), [
    'spec-env', 'title', '--dir', '/w', '--session', 'n1', '--cleared', '--json',
  ])
})

test('a fresh install registers it under UserPromptSubmit, idempotently', () => {
  const dir = tmp('skitterspec-hooks-')
  assert.strictEqual(ensureHooks(dir).reason, 'created')
  // UserPromptSubmit also carries the update-check hook (feat-update-detect),
  // so this asserts on session-title's own entry rather than on the count.
  const ours = (s) => s.hooks.UserPromptSubmit.filter((g) => /session-title\.cjs/.test(g.hooks[0].command))
  const entries = ours(settings(dir))
  assert.strictEqual(entries.length, 1)
  assert.strictEqual(entries[0].matcher, undefined)
  assert.strictEqual(ensureHooks(dir).reason, 'present')
  assert.strictEqual(ours(settings(dir)).length, 1)
})

test('a local install registers it in settings.local.json and not the shared file', () => {
  const dir = tmp('skitterspec-hooks-')
  ensureHooks(dir, { local: true })
  assert.match(settings(dir, 'settings.local.json').hooks.UserPromptSubmit[0].hooks[0].command, /session-title\.cjs/)
  assert.ok(!fs.existsSync(path.join(dir, '.claude', 'settings.json')))
})

test("an existing settings file gains it beside the project's own UserPromptSubmit hook", () => {
  const dir = tmp('skitterspec-hooks-')
  fs.mkdirSync(path.join(dir, '.claude'))
  const theirs = { hooks: [{ type: 'command', command: 'echo theirs' }] }
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ hooks: { UserPromptSubmit: [theirs] } }))
  assert.strictEqual(ensureHooks(dir).reason, 'added')
  assert.deepStrictEqual(settings(dir).hooks.UserPromptSubmit[0], theirs)
  assert.ok(settings(dir).hooks.UserPromptSubmit.some((g) => /session-title\.cjs/.test(g.hooks[0].command)))
  // And removing ours leaves theirs exactly as it was.
  removeHooks(dir)
  assert.deepStrictEqual(settings(dir).hooks.UserPromptSubmit, [theirs])
})

/* ---- the script ------------------------------------------------------------ */

test('the engine is handed the directory, the session and what the payload carries', () => {
  const base = { session_id: 's1' }
  assert.deepStrictEqual(titleArgs(base, '/w'), ['spec-env', 'title', '--dir', '/w', '--session', 's1', '--json'])
  assert.deepStrictEqual(titleArgs({ ...base, session_title: 'mine', prompt: '  hello  ' }, '/w').slice(7), [
    '--current',
    'mine',
    '--prompt',
    'hello',
  ])
  const long = titleArgs({ ...base, prompt: 'x'.repeat(5000) }, '/w')
  assert.strictEqual(long[long.length - 1].length, 200)
})

test('a title becomes the hook output; anything else becomes nothing', () => {
  assert.deepStrictEqual(outputFor('{"title":"p · feat-x · 1/2"}'), {
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: 'p · feat-x · 1/2' },
  })
  for (const stdout of ['{"title":null}', '{"title":""}', '{"title":3}', '{}', 'null', '', 'spec-env: isolation not enabled']) {
    assert.strictEqual(outputFor(stdout), null, stdout)
  }
})

function project(extra = {}) {
  return makeRepo({
    name: 'skitterspec-titlehook-',
    config: { baseBranch: 'main', project: { name: 'acme' }, ...extra },
    files: {
      'specs/in-progress/feat-alpha/00-overview.md': '# Alpha\n',
      'specs/in-progress/feat-alpha/01-one.md': '# Phase — one ✅\n',
      'specs/in-progress/feat-alpha/02-two.md': '# Phase — two 🔄\n',
    },
  })
}

function fire(cwd, payload, bin = BIN) {
  return spawnSync(process.execPath, [HOOK], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, SKITTERSPEC_BIN: bin },
    cwd,
  })
}

const prompt = (cwd, more = {}) => ({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd, prompt: 'go', ...more })

test('a prompt in a spec worktree titles the session, then says nothing until it changes', () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    const first = fire(wt, prompt(wt))
    assert.strictEqual(first.status, 0)
    assert.deepStrictEqual(JSON.parse(first.stdout), {
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: 'ACM 🔄 1/2 feat-alpha' },
    })
    const again = fire(wt, prompt(wt, { session_title: 'ACM 🔄 1/2 feat-alpha' }))
    assert.deepStrictEqual([again.status, again.stdout, again.stderr], [0, '', ''])
  } finally {
    repo.cleanup()
  }
})

// A session reaches its spec's worktree in the middle of a turn (`/spec`,
// `/spec-bug`), and no hook can retitle it there (bug-title-stale-after-spec).
// What ends the stale title is the next prompt, and a background task
// finishing is one: Claude Code hands its notification to this hook as a
// prompt, so a review verdict arriving through a wait retitles the session.
test('a background task finishing in a spec worktree retitles the session a prompt left stale', () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    const asked = fire(repo.dir, prompt(repo.dir, { prompt: 'write a spec' }))
    assert.strictEqual(JSON.parse(asked.stdout).hookSpecificOutput.sessionTitle, 'ACM · write a spec')
    const woke = fire(
      wt,
      prompt(wt, {
        prompt: '<task-notification>\n<task-id>b1od0bkba</task-id>\n<status>completed</status>\n</task-notification>',
        session_title: 'ACM · write a spec',
      }),
    )
    assert.deepStrictEqual(JSON.parse(woke.stdout), {
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: 'ACM 🔄 1/2 feat-alpha' },
    })
  } finally {
    repo.cleanup()
  }
})

test('stays silent: a tool call, the end of a turn and a notification set nothing', () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    for (const hook_event_name of ['PostToolUse', 'Stop', 'Notification']) {
      const r = fire(wt, { hook_event_name, session_id: 's1', cwd: wt })
      assert.deepStrictEqual([r.status, r.stdout, r.stderr], [0, '', ''], hook_event_name)
    }
    assert.ok(!fs.existsSync(path.join(repo.dir, '.spec-env', 'titles.json')))
  } finally {
    repo.cleanup()
  }
})

test('a session renamed by hand gets the prefix once, then keeps its name in silence', () => {
  const repo = project()
  try {
    const wt = repo.addWorktree('feat-alpha')
    fire(wt, prompt(wt))
    const first = fire(wt, prompt(wt, { session_title: 'my own name' }))
    assert.deepStrictEqual(JSON.parse(first.stdout), {
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: 'ACM · my own name' },
    })
    const r = fire(wt, prompt(wt, { session_title: 'ACM · my own name' }))
    assert.deepStrictEqual([r.status, r.stdout, r.stderr], [0, '', ''])
  } finally {
    repo.cleanup()
  }
})

test('after /clear, a hand rename carried onto the new id is replaced by the next prompt', () => {
  const repo = project()
  try {
    const dir = repo.dir
    fire(dir, prompt(dir, { prompt: 'hi' }))
    fire(dir, prompt(dir, { prompt: 'hello', session_title: 'before clear' }))
    const start = fire(dir, { hook_event_name: 'SessionStart', source: 'clear', session_id: 's2', cwd: dir, session_title: 'before clear' })
    assert.deepStrictEqual([start.status, start.stdout, start.stderr], [0, '', ''])
    const next = fire(dir, prompt(dir, { session_id: 's2', prompt: 'hi again', session_title: 'before clear' }))
    assert.deepStrictEqual(JSON.parse(next.stdout), {
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: 'ACM · hi again' },
    })
  } finally {
    repo.cleanup()
  }
})

test('stays silent: a start that is not a clear writes nothing', () => {
  const repo = project()
  try {
    for (const source of ['startup', 'resume', 'compact']) {
      const r = fire(repo.dir, { hook_event_name: 'SessionStart', source, session_id: 's2', cwd: repo.dir })
      assert.deepStrictEqual([r.status, r.stdout, r.stderr], [0, '', ''], source)
    }
    assert.ok(!fs.existsSync(path.join(repo.dir, '.spec-env', 'titles.json')))
  } finally {
    repo.cleanup()
  }
})

test('stays silent: garbage stdin, another event, no session id, switched off, no engine', () => {
  const repo = project()
  const off = project({ session: { title: false } })
  try {
    const wt = repo.addWorktree('feat-alpha')
    const cases = [
      [wt, 'not json'],
      [wt, { hook_event_name: 'PreToolUse', session_id: 's1', cwd: wt }],
      [wt, { hook_event_name: 'UserPromptSubmit', cwd: wt, prompt: 'go' }],
      [off.dir, prompt(off.dir)],
    ]
    for (const [cwd, payload] of cases) {
      const r = fire(cwd, payload)
      assert.deepStrictEqual([r.status, r.stdout, r.stderr], [0, '', ''], JSON.stringify(payload))
    }
    assert.ok(!fs.existsSync(path.join(repo.dir, '.spec-env', 'titles.json')))
    const none = fire(wt, prompt(wt), path.join(wt, 'no-such-engine'))
    assert.deepStrictEqual([none.status, none.stdout, none.stderr], [0, '', ''])
  } finally {
    repo.cleanup()
    off.cleanup()
  }
})

test('stays silent: a directory that is no skitterspec project', () => {
  const dir = tmp('skitterspec-titlehook-plain-')
  const r = fire(dir, prompt(dir))
  assert.deepStrictEqual([r.status, r.stdout, r.stderr], [0, '', ''])
})
