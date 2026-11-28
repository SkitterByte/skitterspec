'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const SCRIPT = path.join(__dirname, 'session-title-hook.cjs')
const { buildOutput, entryFor, summary } = require('./session-title-hook.cjs')

// The shape the hooks doc gives for UserPromptSubmit.
const PAYLOAD = {
  session_id: 'abc12345-0000',
  transcript_path: '/tmp/t.jsonl',
  cwd: '/work/repo-wt/session-titles',
  hook_event_name: 'UserPromptSubmit',
  prompt: 'build the next phase',
}

function run(input, log) {
  return spawnSync(process.execPath, [SCRIPT], {
    input,
    encoding: 'utf8',
    env: { ...process.env, SPIKE_TITLE_LOG: log, SKITTERSPEC_BIN: process.execPath },
  })
}

test('answers with the nested sessionTitle shape', () => {
  assert.deepEqual(buildOutput(PAYLOAD, 3), {
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: 'spike 3 · session-titles' },
  })
})

test('an absent session_title is logged as absent, not as empty', () => {
  const engine = { ms: 1, spec: null }
  assert.equal(entryFor(PAYLOAD, 1, engine).hasSessionTitle, false)
  const renamed = entryFor({ ...PAYLOAD, session_title: 'mine' }, 2, engine)
  assert.equal(renamed.hasSessionTitle, true)
  assert.equal(renamed.sessionTitle, 'mine')
  assert.match(summary([entryFor(PAYLOAD, 1, engine), renamed]), /\(absent\)[\s\S]*"mine"/)
})

test('as a hook: logs each prompt and counts per session', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'title-spike-'))
  const log = path.join(dir, 'log.jsonl')
  try {
    const first = run(JSON.stringify(PAYLOAD), log)
    const second = run(JSON.stringify(PAYLOAD), log)
    assert.equal(first.status, 0)
    assert.equal(JSON.parse(first.stdout).hookSpecificOutput.sessionTitle, 'spike 1 · session-titles')
    assert.equal(JSON.parse(second.stdout).hookSpecificOutput.sessionTitle, 'spike 2 · session-titles')
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('stays silent on malformed input and on another event', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'title-spike-'))
  const log = path.join(dir, 'log.jsonl')
  try {
    const bad = run('not json', log)
    assert.equal(bad.status, 0)
    assert.equal(bad.stdout, '')
    const other = run(JSON.stringify({ ...PAYLOAD, hook_event_name: 'Stop' }), log)
    assert.equal(other.status, 0)
    assert.equal(other.stdout, '')
    assert.equal(fs.existsSync(log), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
