'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const SCRIPT = path.join(__dirname, 'session-stop-hook.cjs')
const { outputFor, entryFor, summary } = require('./session-stop-hook.cjs')

// The shape the hooks doc gives for Stop.
const STOP = {
  session_id: 's1',
  transcript_path: '/tmp/t.jsonl',
  cwd: '/work/repo-wt/session-title-idle',
  hook_event_name: 'Stop',
  stop_hook_active: false,
}
const PROMPT = { session_id: 's1', cwd: STOP.cwd, hook_event_name: 'UserPromptSubmit', prompt: 'say hi' }

function run(input, log) {
  return spawnSync(process.execPath, [SCRIPT], { input, encoding: 'utf8', env: { ...process.env, SPIKE_STOP_LOG: log } })
}

function withLog(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-spike-'))
  try {
    fn(path.join(dir, 'log.jsonl'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('a Stop answers with a Stop sessionTitle carrying its count', () => {
  assert.deepEqual(outputFor(STOP, 2), { hookSpecificOutput: { hookEventName: 'Stop', sessionTitle: 'spike stop 2' } })
})

test('a prompt answers nothing', () => {
  assert.equal(outputFor(PROMPT), null)
})

test('the summary keeps an applied title apart from an absent one', () => {
  const s = summary([entryFor(STOP, 1), entryFor({ ...PROMPT, session_title: 'spike stop 1' })])
  assert.match(s, /answered="spike stop 1"/)
  assert.match(s, /session_title="spike stop 1"/)
})

test('as a hook: counts Stops per session, prints only on Stop', () => {
  withLog((log) => {
    assert.equal(run(JSON.stringify(PROMPT), log).stdout, '')
    const one = run(JSON.stringify(STOP), log)
    const two = run(JSON.stringify(STOP), log)
    assert.equal(JSON.parse(one.stdout).hookSpecificOutput.sessionTitle, 'spike stop 1')
    assert.equal(JSON.parse(two.stdout).hookSpecificOutput.sessionTitle, 'spike stop 2')
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 3)
  })
})

test('stays silent on malformed input and on another event', () => {
  withLog((log) => {
    const bad = run('not json', log)
    assert.equal(bad.status, 0)
    assert.equal(bad.stdout, '')
    assert.equal(run(JSON.stringify({ ...STOP, hook_event_name: 'SessionStart' }), log).stdout, '')
    assert.equal(fs.existsSync(log), false)
  })
})
