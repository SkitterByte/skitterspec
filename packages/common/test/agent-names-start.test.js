'use strict'

/**
 * A session is named when it starts (feat-agent-names-at-start). The hook
 * asks for the name in the background and never waits; the readers fall back
 * to the record while a beat has no name. The quiet cases matter as much: a
 * `/clear` or a compact asks nothing, and an unreadable record shows the id,
 * never a wrong name.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const HOOK = path.join(__dirname, '..', 'assets', 'hooks', 'agent-beat.cjs')
const beat = require(HOOK)
const { agentCommand } = require('../src/agentcmd.js')
const { agentName } = require('../src/env/agents.js')
const { namesOf, rosterOf } = require('../src/host/roster.js')
const { agentOf } = require('../src/hub/agents.js')

function scratch(prefix = 'skitterspec-names-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

test('a start or a resume asks for the name; a clear, a compact and other events do not', () => {
  const at = (over) => beat.wantsName({ hook_event_name: 'SessionStart', ...over })
  assert.strictEqual(at({ source: 'startup' }), true)
  assert.strictEqual(at({ source: 'resume' }), true)
  assert.strictEqual(at({}), true)
  assert.strictEqual(at({ source: 'clear' }), false)
  assert.strictEqual(at({ source: 'compact' }), false)
  assert.strictEqual(beat.wantsName({ hook_event_name: 'UserPromptSubmit' }), false)
})

test('startNaming starts `agent name` for the session, detached, and never throws', () => {
  const calls = []
  const spawnImpl = (file, args, opts) => (calls.push({ file, args, opts }), { unref() {} })
  const engineFor = () => ({ file: '/node', args: ['/engine.js'] })
  assert.strictEqual(beat.startNaming({ session_id: 's1', cwd: '/w' }, { spawnImpl, engineFor }), true)
  assert.deepStrictEqual(calls[0].args, ['/engine.js', 'agent', 'name', '--session', 's1', '--dir', '/w'])
  assert.strictEqual(calls[0].opts.detached, true)
  assert.strictEqual(calls[0].opts.cwd, '/w')
  assert.strictEqual(
    beat.startNaming({ session_id: 's1' }, { spawnImpl: () => { throw new Error('no spawn') }, engineFor }),
    false,
  )
})

test('the hook returns at once on a start, and the engine names the session behind it', { skip: process.platform === 'win32' }, async () => {
  const p = scratch()
  const hub = scratch()
  try {
    fs.mkdirSync(path.join(p.dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(p.dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ session: { title: 'agent' } }))
    // A slow stand-in for the engine: it records what it was asked, four
    // seconds later.
    //
    // NOT A STOPWATCH (bug-agent-names-start-timing). The hook's own node
    // start is most of its wall time, and under a loaded suite that alone
    // passed the old 900ms limit. What "did not wait" means is that the hook
    // was back before the engine was done, so that is what is asserted: the
    // marker is not there yet when the hook returns. A hook that waited would
    // find it written, however slow or fast the machine.
    const marker = path.join(hub.dir, 'asked.txt')
    const fake = path.join(hub.dir, 'engine.js')
    fs.writeFileSync(fake, `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(marker)}, process.argv.slice(2).join(' ')), 4000)\n`)
    const r = spawnSync(process.execPath, [HOOK], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: 's1', cwd: p.dir }),
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: hub.dir, CLAUDE_PROJECT_DIR: p.dir, SKITTERSPEC_HUB_DIR: hub.dir, SKITTERSPEC_BIN: fake },
    })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '')
    assert.ok(!fs.existsSync(marker), 'the hook returned only after the engine had finished; it must not wait on it')
    for (let i = 0; i < 100 && !fs.existsSync(marker); i++) await new Promise((res) => setTimeout(res, 100))
    assert.strictEqual(fs.readFileSync(marker, 'utf8'), `agent name --session s1 --dir ${p.dir}`)
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

test('agent name hands out the name by the title hook’s rule, and says so', () => {
  const s = scratch()
  try {
    let text = ''
    const out = (t) => (text += t)
    const nameFor = (session) => agentName({ stateDir: s.dir, code: 'SKS', sessionId: session })
    assert.strictEqual(agentCommand(['name', '--json'], { project: '/p', stateDir: s.dir, env: { CLAUDE_CODE_SESSION_ID: 's1' }, out, nameFor }), 0)
    assert.deepStrictEqual(JSON.parse(text), { session: 's1', name: 'SKS 1' })
    // the same session keeps its number; the next one takes the next
    text = ''
    agentCommand(['name'], { project: '/p', stateDir: s.dir, env: { CLAUDE_CODE_SESSION_ID: 's2' }, out, nameFor })
    assert.match(text, /agent: SKS 2\./)
    assert.deepStrictEqual([...namesOf(s.dir)], [['s1', 'SKS 1'], ['s2', 'SKS 2']])
  } finally {
    s.cleanup()
  }
})

test('stays silent: no session, agent mode off, or a failing record is no name and exit 0', () => {
  let text = ''
  const out = (t) => (text += t)
  assert.strictEqual(agentCommand(['name'], { project: '/p', stateDir: '/nowhere', env: {}, out }), 0)
  assert.match(text, /no name given now/)
  text = ''
  const boom = () => {
    throw new Error('locked')
  }
  assert.strictEqual(agentCommand(['name', '--json'], { project: '/p', stateDir: '/nowhere', env: { CLAUDE_CODE_SESSION_ID: 's1' }, out, nameFor: boom }), 0)
  assert.deepStrictEqual(JSON.parse(text), { session: 's1', name: null })
})

test('readers take the record’s name while a beat has none, and keep a beat’s own', () => {
  const names = new Map([['s1', 'SKS 3']])
  const now = new Date('2026-12-10T12:00:00Z')
  const b = { session: 's1', name: null, state: 'waiting', at: now.toISOString(), repo: '/r', pid: 1, machine: { id: 'm' } }
  const listed = rosterOf({ beats: [b], project: '/r', machineId: 'm', names, now, alive: () => true })
  assert.strictEqual(listed[0].name, 'SKS 3')
  assert.strictEqual(rosterOf({ beats: [{ ...b, name: 'SKS 1' }], project: '/r', machineId: 'm', names, now, alive: () => true })[0].name, 'SKS 1')
  assert.strictEqual(agentOf(b, now, { names }).name, 'SKS 3')
  assert.strictEqual(agentOf(b, now).name, null)
})

test('stays silent: a record that cannot be read gives no names, so the id shows', () => {
  const s = scratch()
  try {
    fs.writeFileSync(path.join(s.dir, 'agents.json'), '{not json')
    assert.deepStrictEqual([...namesOf(s.dir)], [])
    assert.deepStrictEqual([...namesOf(path.join(s.dir, 'missing'))], [])
  } finally {
    s.cleanup()
  }
})

test('agent name passes --dir to the namer, so a worktree’s own agent mode decides', () => {
  const seen = []
  const nameFor = (session, dir) => (seen.push([session, dir]), dir === '/wt' ? 'SKS 4' : null)
  let text = ''
  const out = (x) => (text += x)
  agentCommand(['name', '--dir', '/wt', '--json'], { project: '/p', stateDir: '/s', env: { CLAUDE_CODE_SESSION_ID: 's1' }, out, nameFor })
  assert.deepStrictEqual(seen, [['s1', '/wt']])
  assert.deepStrictEqual(JSON.parse(text), { session: 's1', name: 'SKS 4' })
})
