'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const SCRIPT = path.join(__dirname, 'session-tool-hook.cjs')
const { modeOf, oscTitle, outputFor, entryFor, summary } = require('./session-tool-hook.cjs')

// The shape the hooks doc gives for PostToolUse.
const TOOL = {
  session_id: 's1',
  transcript_path: '/tmp/t.jsonl',
  cwd: '/work/repo-wt/title-stale-after-spec',
  hook_event_name: 'PostToolUse',
  tool_name: 'Bash',
  tool_input: { command: 'sleep 20' },
  tool_response: { stdout: '' },
}
const PROMPT = { session_id: 's1', cwd: TOOL.cwd, hook_event_name: 'UserPromptSubmit', prompt: 'say hi' }

function run(input, log, mode) {
  const env = { ...process.env, SPIKE_TOOL_LOG: log }
  delete env.SPIKE_TOOL_MODE
  if (mode) env.SPIKE_TOOL_MODE = mode
  return spawnSync(process.execPath, [SCRIPT], { input, encoding: 'utf8', env })
}

function withLog(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-spike-'))
  try {
    fn(path.join(dir, 'log.jsonl'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('osc mode answers a terminal title sequence carrying its count', () => {
  assert.deepEqual(outputFor(TOOL, 2), { terminalSequence: '\u001b]0;spike osc 2\u0007' })
  assert.equal(oscTitle('x'), '\u001b]0;x\u0007')
})

test('name mode answers a PostToolUse sessionTitle carrying its count', () => {
  assert.deepEqual(outputFor(TOOL, 3, 'name'), {
    hookSpecificOutput: { hookEventName: 'PostToolUse', sessionTitle: 'spike name 3' },
  })
})

test('the mode is osc unless name is asked for', () => {
  assert.equal(modeOf({}), 'osc')
  assert.equal(modeOf({ SPIKE_TOOL_MODE: 'name' }), 'name')
  assert.equal(modeOf({ SPIKE_TOOL_MODE: 'other' }), 'osc')
})

test('a prompt answers nothing', () => {
  assert.equal(outputFor(PROMPT), null)
  assert.equal(outputFor(PROMPT, 1, 'name'), null)
})

test('the summary keeps an applied name apart from an absent one, and shows the cwd', () => {
  const s = summary([entryFor(TOOL, 1, 'name'), entryFor({ ...PROMPT, session_title: 'spike name 1' })])
  assert.match(s, /answered="spike name 1"/)
  assert.match(s, /session_title="spike name 1"/)
  assert.match(s, /session_title=\(absent\)/)
  assert.match(s, /cwd=title-stale-after-spec/)
})

test('as a hook: counts tool calls per session, prints only on PostToolUse, in the mode set', () => {
  withLog((log) => {
    assert.equal(run(JSON.stringify(PROMPT), log).stdout, '')
    const one = run(JSON.stringify(TOOL), log)
    const two = run(JSON.stringify(TOOL), log, 'name')
    assert.deepEqual(JSON.parse(one.stdout), { terminalSequence: '\u001b]0;spike osc 1\u0007' })
    assert.equal(JSON.parse(two.stdout).hookSpecificOutput.sessionTitle, 'spike name 2')
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 3)
  })
})

test('stays silent on malformed input and on another event', () => {
  withLog((log) => {
    const bad = run('not json', log)
    assert.equal(bad.status, 0)
    assert.equal(bad.stdout, '')
    assert.equal(run(JSON.stringify({ ...TOOL, hook_event_name: 'Stop' }), log).stdout, '')
    assert.equal(fs.existsSync(log), false)
  })
})
