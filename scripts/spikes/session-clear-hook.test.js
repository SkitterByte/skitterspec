'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const SCRIPT = path.join(__dirname, 'session-clear-hook.cjs')
const { outputFor, entryFor, summary } = require('./session-clear-hook.cjs')

// The shape the hooks doc gives for SessionStart.
const START = {
  session_id: 'new00000-0000',
  transcript_path: '/tmp/t.jsonl',
  cwd: '/work/repo-wt/session-title-clear',
  hook_event_name: 'SessionStart',
  source: 'clear',
}
const PROMPT = {
  session_id: 'old00000-0000',
  transcript_path: '/tmp/t.jsonl',
  cwd: '/work/repo-wt/session-title-clear',
  hook_event_name: 'UserPromptSubmit',
  prompt: 'say hi',
  session_title: 'before clear',
}

function run(input, log) {
  return spawnSync(process.execPath, [SCRIPT], { input, encoding: 'utf8', env: { ...process.env, SPIKE_CLEAR_LOG: log } })
}

function withLog(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clear-spike-'))
  try {
    fn(path.join(dir, 'log.jsonl'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('a clear answers with a SessionStart sessionTitle', () => {
  assert.deepEqual(outputFor(START), {
    hookSpecificOutput: { hookEventName: 'SessionStart', sessionTitle: 'spike clear · session-title-clear' },
  })
})

test('a prompt and a non-clear start answer nothing', () => {
  assert.equal(outputFor(PROMPT), null)
  assert.equal(outputFor({ ...START, source: 'startup' }), null)
})

test('the summary counts distinct session ids and keeps absent apart from set', () => {
  const s = summary([entryFor(PROMPT), entryFor(START), entryFor({ ...PROMPT, session_id: START.session_id, session_title: undefined })])
  assert.match(s, /distinct session ids: 2/)
  assert.match(s, /"before clear"/)
  assert.match(s, /\(absent\)/)
})

test('as a hook: logs both events, prints only on a clear', () => {
  withLog((log) => {
    const prompt = run(JSON.stringify(PROMPT), log)
    const start = run(JSON.stringify(START), log)
    assert.equal(prompt.status, 0)
    assert.equal(prompt.stdout, '')
    assert.equal(JSON.parse(start.stdout).hookSpecificOutput.sessionTitle, 'spike clear · session-title-clear')
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 2)
  })
})

test('stays silent on malformed input and on another event', () => {
  withLog((log) => {
    const bad = run('not json', log)
    assert.equal(bad.status, 0)
    assert.equal(bad.stdout, '')
    const other = run(JSON.stringify({ ...PROMPT, hook_event_name: 'Stop' }), log)
    assert.equal(other.stdout, '')
    assert.equal(fs.existsSync(log), false)
  })
})
