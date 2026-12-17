'use strict'

// feat-hub-hosted-agents phase 2: the host runs the person's own claude CLI,
// one session per spec, under a policy, with fixed verbs only.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const verbs = require('../src/host/verbs.js')
const policy = require('../src/host/policy.js')
const bridge = require('../src/host/bridge.js')
const approve = require('../src/host/approve.js')
const session = require('../src/host/session.js')
const { createHost, placeFor, sameSecret } = require('../src/host/server.js')
const { hostStateDir } = require('../src/host/command.js')

// ---- verbs -------------------------------------------------------------------

test('verbs: a spec and a known verb; an idea for spec', () => {
  assert.deepStrictEqual(verbs.parseRun('feat-x', 'next'), { ok: true, verb: 'next', target: 'feat-x' })
  assert.deepStrictEqual(verbs.parseRun('idea:a1b2', 'spec'), { ok: true, verb: 'spec', target: 'idea:a1b2' })
})

test('verbs: unknown verbs, prototype keys and free text are refused', () => {
  assert.strictEqual(verbs.parseRun('feat-x', 'deploy').ok, false)
  assert.strictEqual(verbs.parseRun('feat-x', 'constructor').ok, false)
  assert.strictEqual(verbs.parseRun('feat-x; rm -rf /', 'next').ok, false)
  assert.strictEqual(verbs.parseRun('../etc', 'next').ok, false)
  assert.strictEqual(verbs.parseRun('feat-x', 'spec').ok, false, 'spec takes an idea, not a spec')
  assert.strictEqual(verbs.parseRun('idea:x y', 'spec').ok, false)
})

test('verbs: start and next take a run flag, checked against a fixed set (feat-run-canary)', () => {
  assert.deepStrictEqual(verbs.parseRun('feat-x', 'start', { auto: true, then: 'pause' }), { ok: true, verb: 'start', target: 'feat-x', run: { auto: true, then: 'pause' } })
  assert.deepStrictEqual(verbs.parseRun('feat-x', 'next', { auto: true }), { ok: true, verb: 'next', target: 'feat-x', run: { auto: true, then: null } })
  // No flags asked, or both undefined (as the route passes them): no run, same shape as before.
  assert.deepStrictEqual(verbs.parseRun('feat-x', 'start', { auto: undefined, then: undefined }), { ok: true, verb: 'start', target: 'feat-x' })
  assert.strictEqual(verbs.parseRun('feat-x', 'complete', { auto: true }).ok, false, 'complete takes no run flag')
  assert.strictEqual(verbs.parseRun('feat-x', 'start', { auto: 'yes' }).ok, false)
  assert.strictEqual(verbs.parseRun('feat-x', 'start', { then: 'pause' }).ok, false, 'then needs auto')
  assert.strictEqual(verbs.parseRun('feat-x', 'start', { auto: true, then: 'pause; push' }).ok, false)
  assert.strictEqual(verbs.promptFor('start', 'feat-x', { auto: true, then: 'pause' }), '/spec-start feat-x --auto --then pause')
  assert.strictEqual(verbs.promptFor('next', 'feat-x', { auto: true, then: null }), '/spec-next --auto')
})

test('session: a .js stand-in for claude runs through node', () => {
  assert.deepStrictEqual(session.commandFor('/s/stub.js', ['-p']), { file: process.execPath, args: ['/s/stub.js', '-p'] })
  assert.deepStrictEqual(session.commandFor('claude', ['-p']), { file: 'claude', args: ['-p'] })
})

test('verbs: prompts are fixed by the verb', () => {
  assert.strictEqual(verbs.promptFor('start', 'feat-x'), '/spec-start feat-x')
  assert.strictEqual(verbs.promptFor('next', 'feat-x'), '/spec-next')
  assert.strictEqual(verbs.promptFor('spec', 'idea:k9'), '/spec idea:k9')
  assert.strictEqual(verbs.promptFor('complete', 'feat-x'), '/spec-complete feat-x')
})

// ---- policy ------------------------------------------------------------------

const W = path.resolve('/wt/feat-x')

test('policy: Bash and edits inside the worktree run without asking', () => {
  assert.strictEqual(policy.decide('Bash', { command: 'pnpm test' }, { worktree: W }).action, 'allow')
  assert.strictEqual(policy.decide('Write', { file_path: path.join(W, 'a.js') }, { worktree: W }).action, 'allow')
  assert.strictEqual(policy.decide('Edit', { file_path: 'rel/b.js' }, { worktree: W }).action, 'allow')
})

test('policy: an edit outside the worktree, or with no worktree, is asked', () => {
  assert.strictEqual(policy.decide('Write', { file_path: path.resolve('/wt/feat-x-2/a.js') }, { worktree: W }).action, 'ask')
  assert.strictEqual(policy.decide('Write', { file_path: path.join(W, '..', 'x.js') }, { worktree: W }).action, 'ask')
  assert.strictEqual(policy.decide('Write', { file_path: '/repo/a.js' }, { worktree: null }).action, 'ask')
})

test('policy: a worktree reached through a symlink is still inside, and a sibling still is not', { skip: process.platform === 'win32' && 'symlinks need privileges' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'policy-link-'))
  const realWt = path.join(root, 'real', 'feat-x')
  fs.mkdirSync(path.join(realWt, 'src'), { recursive: true })
  fs.mkdirSync(path.join(root, 'real', 'feat-y'), { recursive: true })
  fs.symlinkSync(path.join(root, 'real'), path.join(root, 'link'))
  const linked = path.join(root, 'link', 'feat-x')
  // The host records the linked path; the CLI reports the resolved one, for a
  // file that exists and for one about to be written.
  assert.strictEqual(policy.decide('Edit', { file_path: path.join(realWt, 'src') }, { worktree: linked }).action, 'allow')
  assert.strictEqual(policy.decide('Write', { file_path: path.join(realWt, 'src', 'new.js') }, { worktree: linked }).action, 'allow')
  assert.strictEqual(policy.decide('Write', { file_path: path.join(realWt, 'new', 'dir', 'a.js') }, { worktree: linked }).action, 'allow')
  assert.strictEqual(policy.decide('Write', { file_path: path.join(root, 'real', 'feat-y', 'a.js') }, { worktree: linked }).action, 'ask')
  assert.strictEqual(policy.decide('Write', { file_path: path.join(root, 'real', 'feat-x-2', 'a.js') }, { worktree: linked }).action, 'ask')
})

test('approve: a start session with no worktree yet finds it at the first edit, and keeps it', async () => {
  const calls = []
  const exec = async (args) => (calls.push(args.join(' ')), { status: 0, stdout: JSON.stringify({ ok: true, spec: 'feat-x', worktree: W }) })
  let asked = 0
  const h = approve.makeHandler({ spec: 'feat-x', verb: 'start', worktree: null }, { exec, exists: () => true, askOnPage: async () => { asked++; return {} } })
  assert.strictEqual((await h({ tool_name: 'Edit', input: { file_path: path.join(W, 'a.js') } })).behavior, 'allow')
  assert.strictEqual((await h({ tool_name: 'Write', input: { file_path: path.join(W, 'b.js') } })).behavior, 'allow')
  assert.deepStrictEqual(calls, ['spec-env resolve feat-x --json'], 'resolved once')
  assert.strictEqual(asked, 0)
})

test('approve: a worktree the engine cannot name, or not on disk yet, still asks', async () => {
  for (const [stdout, onDisk] of [['{"ok":false,"reason":"none"}', true], ['not json', true], [JSON.stringify({ ok: true, worktree: W }), false]]) {
    let asked = 0
    const h = approve.makeHandler({ spec: 'feat-x', verb: 'start', worktree: null }, { exec: async () => ({ status: 0, stdout }), exists: () => onDisk, askOnPage: async () => { asked++; return {} } })
    await h({ tool_name: 'Edit', input: { file_path: path.join(W, 'a.js') } })
    assert.strictEqual(asked, 1, stdout)
  }
})

test('policy: a scratch file in the temp folder is written without asking, unless it is in the project', () => {
  const tmpd = path.resolve('/tmp-x')
  const opts = { worktree: W, scratch: [tmpd], project: path.join(tmpd, 'project') }
  assert.strictEqual(policy.decide('Write', { file_path: path.join(tmpd, 'tmp.abc', 'rows.json') }, opts).action, 'allow')
  assert.strictEqual(policy.decide('Write', { file_path: path.join(tmpd, 'project', 'src', 'a.js') }, opts).action, 'ask', 'the project is never scratch')
  assert.strictEqual(policy.decide('Write', { file_path: 'rows.json' }, { worktree: null, scratch: [tmpd] }).action, 'ask', 'a relative path is not placed')
  assert.strictEqual(policy.decide('Write', { file_path: path.resolve('/etc/x') }, opts).action, 'ask')
})

test('policy: a push is refused, except under a finishing verb, where it is asked', () => {
  assert.strictEqual(policy.decide('Bash', { command: 'git push -u origin feat/x' }, { worktree: W, verb: 'next' }).action, 'deny')
  assert.strictEqual(policy.decide('Bash', { command: 'gh pr create' }, { worktree: W, verb: 'start' }).action, 'deny')
  assert.strictEqual(policy.decide('Bash', { command: 'git push -u origin feat/x' }, { worktree: W, verb: 'pr' }).action, 'ask')
})

test('policy: landing and the finishing skills belong to the finishing verbs', () => {
  assert.strictEqual(policy.decide('Bash', { command: 'skitterspec spec-env integrate feat-x' }, { verb: 'next' }).action, 'deny')
  assert.strictEqual(policy.decide('Bash', { command: 'skitterspec spec-env integrate feat-x' }, { verb: 'complete' }).action, 'allow')
  assert.strictEqual(policy.decide('Skill', { skill: 'spec-complete' }, { verb: 'next' }).action, 'deny')
  assert.strictEqual(policy.decide('Skill', { skill: 'spec-complete' }, { verb: 'complete' }).action, 'allow')
  assert.strictEqual(policy.decide('Skill', { skill: 'spec-next' }, { verb: 'next' }).action, 'allow')
})

test('policy: guard-lifting skills are never run by a session', () => {
  for (const s of ['allow-base', 'allow-project', 'spec-skip', 'spec-auto', 'spec-cancel']) {
    assert.strictEqual(policy.decide('Skill', { skill: s }, { verb: 'complete' }).action, 'deny', s)
  }
})

test('policy: a session\'s own wait is refused with the end-your-turn note', () => {
  const d = policy.decide('Bash', { command: 'skitterspec spec-env review wait feat-x --since T' }, { worktree: W })
  assert.strictEqual(d.action, 'deny')
  assert.match(d.message, /host waits/)
  assert.strictEqual(policy.decide('Bash', { command: 'skitterspec spec-env ask wait feat-x --since T' }, { worktree: W }).action, 'deny')
  assert.strictEqual(policy.decide('Bash', { command: 'skitterspec spec-env review gate feat-x --json' }, { worktree: W }).action, 'allow', 'reading the gate is not waiting')
})

test('policy: host.permissions deny wins; a pattern that will not compile grants nothing', () => {
  assert.strictEqual(policy.decide('Bash', { command: 'rm -rf build' }, { worktree: W, permissions: { deny: ['^rm '] } }).action, 'deny')
  assert.strictEqual(policy.decide('Bash', { command: 'git push' }, { worktree: W, verb: 'next', permissions: { allow: ['('] } }).action, 'deny')
})

test('policy: AskUserQuestion always goes to the page', () => {
  assert.strictEqual(policy.decide('AskUserQuestion', { questions: [] }, { worktree: W }).action, 'ask')
})

// ---- approve (the permission prompt tool) -------------------------------------

test('approve: an allowed call never reaches the page', async () => {
  let asked = 0
  const h = approve.makeHandler({ spec: 'feat-x', verb: 'next', worktree: W }, { askOnPage: async () => { asked++; return {} } })
  const d = await h({ tool_name: 'Bash', input: { command: 'node --test' } })
  assert.deepStrictEqual(d, { behavior: 'allow', updatedInput: { command: 'node --test' } })
  assert.strictEqual(asked, 0)
})

test('approve: a question is answered from the page, keyed by its text', async () => {
  const h = approve.makeHandler({ spec: 'feat-x', verb: 'next', worktree: W }, { askOnPage: async (spec, q) => ({ option: q.options[1].value, label: q.options[1].label }) })
  const input = { questions: [{ question: 'Which colour?', header: 'Colour', multiSelect: false, options: [{ label: 'Teal', description: 'Recommended' }, { label: 'Amber', description: '' }] }] }
  const d = await h({ tool_name: 'AskUserQuestion', input })
  assert.strictEqual(d.behavior, 'allow')
  assert.deepStrictEqual(d.updatedInput.answers, { 'Which colour?': 'Amber' })
})

test('approve: a prompt asked on the page follows the answer, and "for this session" stops asking', async () => {
  const answers = [{ option: 'deny', answer: 'not there' }, { option: 'allow-tool' }]
  let asked = 0
  const h = approve.makeHandler({ spec: 'feat-x', verb: 'next', worktree: W }, { askOnPage: async () => { asked++; return answers.shift() } })
  const outside = { file_path: '/elsewhere/a.js' }
  const first = await h({ tool_name: 'Write', input: outside })
  assert.strictEqual(first.behavior, 'deny')
  assert.match(first.message, /not there/)
  assert.strictEqual((await h({ tool_name: 'Write', input: outside })).behavior, 'allow')
  assert.strictEqual((await h({ tool_name: 'Write', input: outside })).behavior, 'allow')
  assert.strictEqual(asked, 2)
})

test('approve: speaks enough MCP for claude to call the tool', async () => {
  const { PassThrough } = require('node:stream')
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  approve.serve(async () => ({ behavior: 'allow', updatedInput: { x: 1 } }), { stdin, stdout })
  const lines = []
  stdout.on('data', (d) => lines.push(...String(d).trim().split('\n').map((l) => JSON.parse(l))))
  stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n')
  stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n')
  stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'approve', arguments: { tool_name: 'Write', input: {} } } }) + '\n')
  await new Promise((r) => setTimeout(r, 20))
  assert.strictEqual(lines.find((l) => l.id === 1).result.serverInfo.name, 'skitterspec-host')
  assert.strictEqual(lines.find((l) => l.id === 2).result.tools[0].name, 'approve')
  assert.deepStrictEqual(JSON.parse(lines.find((l) => l.id === 3).result.content[0].text), { behavior: 'allow', updatedInput: { x: 1 } })
})

test('approve: when the page cannot be reached, the prompt is denied, never allowed', async () => {
  const { PassThrough } = require('node:stream')
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  approve.serve(async () => { throw new Error('engine gone') }, { stdin, stdout })
  let line = null
  stdout.on('data', (d) => (line = JSON.parse(String(d).trim().split('\n')[0])))
  stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { arguments: { tool_name: 'Write', input: {} } } }) + '\n')
  await new Promise((r) => setTimeout(r, 20))
  assert.strictEqual(JSON.parse(line.result.content[0].text).behavior, 'deny')
})

// ---- the CLI session -------------------------------------------------------

test('session: claude runs headless with the approval tool, and never --bare', () => {
  const a = session.claudeArgs({ mcpConfig: '/s/m.json' })
  assert.ok(a.includes('-p'))
  assert.deepStrictEqual(a.slice(a.indexOf('--input-format'), a.indexOf('--input-format') + 2), ['--input-format', 'stream-json'])
  assert.strictEqual(a[a.indexOf('--permission-prompt-tool') + 1], 'mcp__skitterspec_host__approve')
  assert.strictEqual(a[a.indexOf('--permission-mode') + 1], 'default')
  assert.ok(!a.includes('--bare'))
  assert.ok(!a.includes('--dangerously-skip-permissions'))
  assert.deepStrictEqual(session.claudeArgs({ mcpConfig: 'm', resume: 'abc' }).slice(-2), ['--resume', 'abc'])
})

test('session: the approval server is run by node, not a shim', () => {
  const c = session.mcpConfigFor('/s/a.json').mcpServers.skitterspec_host
  assert.strictEqual(c.command, process.execPath)
  assert.match(c.args[0], /approve\.js$/)
})

test('bridge: the engine runs through node on every platform', () => {
  assert.deepStrictEqual(bridge.engineCommand('/x/bin/skitterspec.js'), { file: process.execPath, args: ['/x/bin/skitterspec.js'] })
})

function fakeClaude(lines) {
  const { PassThrough } = require('node:stream')
  const EventEmitter = require('node:events')
  const spawned = []
  const impl = (file, args, opts) => {
    const child = new EventEmitter()
    child.stdin = new PassThrough()
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    const got = []
    child.stdin.on('data', (d) => got.push(String(d)))
    child.stdin.on('finish', () => setImmediate(() => child.emit('close', 0)))
    spawned.push({ file, args, opts, got })
    setImmediate(() => child.stdout.write(lines.map((l) => JSON.stringify(l)).join('\n') + '\n'))
    return child
  }
  return { impl, spawned }
}

test('session: records the session id, writes the transcript, ends when told to', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-sess-'))
  const fake = fakeClaude([{ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'none' }, { type: 'result', subtype: 'success' }])
  try {
    const r = await session.runSession({ cwd: dir, prompt: '/spec-next', stateDir: path.join(dir, 'state'), spec: 'feat-x', approveConfig: { spec: 'feat-x' }, transcript: path.join(dir, 't.jsonl'), spawnImpl: fake.impl })
    assert.strictEqual(r.sessionId, 's-1')
    assert.strictEqual(fake.spawned[0].file, 'claude')
    assert.strictEqual(fake.spawned[0].opts.cwd, dir)
    assert.match(fake.spawned[0].got.join(''), /"content":"\/spec-next"/)
    assert.strictEqual(fs.readFileSync(path.join(dir, 't.jsonl'), 'utf8').trim().split('\n').length, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- the daemon ----------------------------------------------------------------

test('place: next needs a worktree; start and resume may use the primary checkout; spec always does', () => {
  const there = { exists: () => true }
  assert.deepStrictEqual(placeFor('next', '/p', { ok: true, worktree: '/w' }, there), { ok: true, cwd: '/w', worktree: '/w' })
  // resolve names the worktree a spec would have before it has one: a start
  // stands in the primary checkout until it exists, and next refuses.
  const absent = { exists: () => false }
  assert.deepStrictEqual(placeFor('start', '/p', { ok: true, worktree: '/w' }, absent), { ok: true, cwd: '/p', worktree: null })
  assert.strictEqual(placeFor('next', '/p', { ok: true, worktree: '/w' }, absent).ok, false)
  assert.strictEqual(placeFor('next', '/p', { ok: true, worktree: null }).ok, false)
  assert.deepStrictEqual(placeFor('start', '/p', { ok: true, worktree: null }), { ok: true, cwd: '/p', worktree: null })
  assert.deepStrictEqual(placeFor('spec', '/p', null), { ok: true, cwd: '/p', worktree: null })
  assert.strictEqual(placeFor('resume', '/p', null).ok, false)
})

test('control: the secret is compared in full; empty never matches', () => {
  assert.strictEqual(sameSecret('abc', 'abc'), true)
  assert.strictEqual(sameSecret('abd', 'abc'), false)
  assert.strictEqual(sameSecret('', ''), false)
})

async function daemon(opts = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-d-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c0ntrol', engine: '/e.js' }))
  const started = []
  let finish
  const host = createHost(stateDir, {
    existsImpl: () => true, // the resolved worktrees are fakes
    exec: async () => ({ stdout: JSON.stringify({ ok: true, worktree: '/wt/x' }) }),
    runSessionImpl: (o) => { started.push(o); return new Promise((r) => (finish = r)) },
  })
  const server = http.createServer(host.handler)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  const req = (method, route, body, secret = 'c0ntrol') =>
    fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'x-skitterspec-host': secret, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  return { stateDir, started, req, finish: (r) => finish(r), close: () => { server.close(); fs.rmSync(stateDir, { recursive: true, force: true }) } }
}

test('daemon: refuses without the control secret', async () => {
  const d = await daemon()
  try {
    assert.strictEqual((await d.req('GET', '/sessions', null, 'wrong')).status, 403)
    assert.strictEqual((await d.req('POST', '/run', { target: 'feat-x', verb: 'next' }, '')).status, 403)
  } finally {
    d.close()
  }
})

test('daemon: starts one session per spec in its worktree, with the verb\'s fixed prompt', async () => {
  const d = await daemon()
  try {
    const r = await d.req('POST', '/run', { target: 'feat-x', verb: 'next' })
    assert.strictEqual(r.status, 202)
    assert.strictEqual(d.started[0].cwd, '/wt/x')
    assert.strictEqual(d.started[0].prompt, '/spec-next')
    assert.strictEqual(d.started[0].approveConfig.worktree, '/wt/x')
    assert.strictEqual((await d.req('POST', '/run', { target: 'feat-x', verb: 'resume' })).status, 409)
    const list = await (await d.req('GET', '/sessions')).json()
    assert.strictEqual(list.sessions[0].state, 'working')
  } finally {
    d.close()
  }
})

test('daemon: a start can carry --auto --then, and nothing else', async () => {
  const d = await daemon()
  try {
    assert.strictEqual((await d.req('POST', '/run', { target: 'feat-x', verb: 'start', auto: true, then: 'push; rm' })).status, 400)
    const r = await d.req('POST', '/run', { target: 'feat-x', verb: 'start', auto: true, then: 'pause' })
    assert.strictEqual(r.status, 202)
    assert.strictEqual(d.started[0].prompt, '/spec-start feat-x --auto --then pause')
  } finally {
    d.close()
  }
})

test('daemon: free text and unknown verbs never start a session', async () => {
  const d = await daemon()
  try {
    assert.strictEqual((await d.req('POST', '/run', { target: 'feat-x', verb: 'next', prompt: 'and push' })).status, 400)
    assert.strictEqual((await d.req('POST', '/run', { target: 'feat-x', verb: 'deploy' })).status, 400)
    assert.strictEqual(d.started.length, 0)
  } finally {
    d.close()
  }
})

test('daemon: a session read back after a restart is interrupted, not working', async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-r-'))
  try {
    fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c' }))
    fs.writeFileSync(path.join(stateDir, 'sessions.json'), JSON.stringify({ 'feat-x': { target: 'feat-x', verb: 'next', state: 'working', sessionId: 's-1' } }))
    const host = createHost(stateDir, { exec: async () => ({ stdout: '{}' }) })
    assert.strictEqual(host.list()[0].state, 'interrupted')
    assert.strictEqual(host.list()[0].sessionId, 's-1')
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true })
  }
})

test('state: one directory per project, named for it', () => {
  const a = hostStateDir('/code/alpha', { env: {}, home: '/h' })
  const b = hostStateDir('/other/alpha', { env: {}, home: '/h' })
  assert.strictEqual(path.dirname(a), path.join('/h', '.skitterspec', 'host'))
  assert.match(path.basename(a), /^alpha-[0-9a-f]{10}$/)
  assert.notStrictEqual(a, b)
})

test('policy: PowerShell is held to the same rules as Bash', () => {
  assert.strictEqual(policy.decide('PowerShell', { command: 'npx --no-install skitterspec spec-env resolve' }, { worktree: W }).action, 'allow')
  assert.strictEqual(policy.decide('PowerShell', { command: 'git push origin main' }, { worktree: W, verb: 'next' }).action, 'deny')
  assert.strictEqual(policy.decide('PowerShell', { command: 'git push origin main' }, { worktree: W, verb: 'pr' }).action, 'ask')
  assert.match(policy.decide('PowerShell', { command: 'npx skitterspec spec-env review wait x --since T' }, { worktree: W }).message, /host waits/)
})
