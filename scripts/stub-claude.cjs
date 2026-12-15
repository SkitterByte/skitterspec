#!/usr/bin/env node
'use strict'

// Not under test/: bare `node --test` would run it, and it never exits.
// A stand-in for the `claude` CLI, for sandbox drills (feat-run-stall-watchdog)
// and eval scenarios (feat-run-evals).
//
// BARE, it says which session it is, as the real CLI's stream-json `init`
// does, and then sits idle until it is killed: it reads nothing, spends
// nothing and writes no file. `--resume <id>` keeps that id, as a resumed
// session does.
//
//   skitterspec spec-env sandbox up <spec> --claude scripts/stub-claude.cjs
//
// WITH SKITTERSPEC_STUB_SCRIPT (a JSON array of steps), it plays that script
// as one session and exits 0: it writes the session's transcript where
// Claude Code would, under SKITTERSPEC_STUB_TRANSCRIPTS, in the folder named
// for its cwd. A step is `{ "say": "<text>" }` (an assistant message),
// `{ "ask": true }` (a picker, answered) or `{ "done": "<spec>", "phases":
// [1, 2], "status": "Done · steps open" }` (those phase files marked done,
// as a build would leave them; `status` defaults to `Done`).
//
//   skitterspec eval run two-green-phases --claude scripts/stub-claude.cjs

const fs = require('node:fs')
const path = require('node:path')

const i = process.argv.indexOf('--resume')
const id = i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : `stub-${process.pid}-${Date.now()}`
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: id }) + '\n')

const script = process.env.SKITTERSPEC_STUB_SCRIPT
if (!script) {
  process.stdin.resume()
  setInterval(() => {}, 1 << 30)
} else {
  const steps = JSON.parse(fs.readFileSync(script, 'utf8'))
  const p = process.argv.indexOf('-p')
  const prompt = p >= 0 ? process.argv[p + 1] || '' : ''
  const cwd = process.cwd()
  let t = Date.now()
  const at = () => new Date((t += 1000)).toISOString()
  const base = () => ({ sessionId: id, cwd, timestamp: at() })
  const lines = [{ type: 'user', ...base(), message: { role: 'user', content: prompt } }]
  for (const s of steps) {
    if (s.ask) {
      const tid = `toolu_${lines.length}`
      lines.push({ type: 'assistant', ...base(), message: { role: 'assistant', content: [{ type: 'tool_use', id: tid, name: 'AskUserQuestion', input: {} }] } })
      lines.push({ type: 'user', ...base(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: 'answered' }] } })
    }
    if (s.done) {
      const dir = path.join(cwd, 'specs', 'backlog', s.done)
      for (const n of fs.readdirSync(dir)) {
        if (!(s.phases || []).includes(Number(n.slice(0, 2))) || n === '00-overview.md') continue
        const f = path.join(dir, n)
        fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/ ⬜$/m, ' ✅').replace(/\*\*Status:\*\* .*/, `**Status:** ${s.status || 'Done'}`))
      }
    }
    if (typeof s.say === 'string') lines.push({ type: 'assistant', ...base(), message: { role: 'assistant', content: [{ type: 'text', text: s.say }] } })
  }
  const dir = path.join(process.env.SKITTERSPEC_STUB_TRANSCRIPTS || '.', cwd.replace(/[^A-Za-z0-9]/g, '-'))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', session_id: id }) + '\n')
}
