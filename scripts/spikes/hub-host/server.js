'use strict'

/**
 * SPIKE — chore-hub-hosted-agents-spike phase 3. Throwaway.
 *
 *   node scripts/spikes/hub-host/server.js [port]
 *
 * A loopback page listing the project's specs with a worktree, with start,
 * next and resume buttons, plus the hosted sessions this process started.
 * A button spawns `run.js <spec> <verb>`; nothing else reaches a session.
 *
 * Bound to 127.0.0.1 only and gated on the hub's own token (read from
 * `skitterspec hub url`), so the page needs both this machine and the token.
 * The follow-up feature designs the network version; this does not try to.
 *
 * WHAT WOULD FOOL THIS: the spec list comes from `skitterspec status --json`.
 * A spec it cannot see cannot be started here, which is the safe direction.
 * A token that cannot be read means the server refuses to start rather than
 * running open.
 */

const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const { spawn, spawnSync } = require('node:child_process')
const { parseArgs } = require('./run.js')

const REPO = path.resolve(__dirname, '..', '..', '..')
const BIN = path.join(REPO, 'node_modules', '.bin', 'skitterspec')
const HOST = '127.0.0.1'
const ACTIVE = new Set(['backlog', 'in-progress'])

function engine(args) {
  const r = spawnSync(BIN, args, { cwd: REPO, encoding: 'utf8' })
  return r.stdout || ''
}

/** The hub's token: the path segment of its local URL. null when unreadable. */
function hubToken(text) {
  const m = /local:\s+http:\/\/127\.0\.0\.1:\d+\/([0-9a-f]{16,})\//.exec(text || '')
  return m ? m[1] : null
}

/** Specs a button may name: active, and with a worktree on this machine. */
function startable(statusJson) {
  let d = null
  try { d = JSON.parse(statusJson) } catch { return [] }
  return ((d && d.specs) || [])
    .filter((s) => s.worktree && s.found && ACTIVE.has(s.bucket) && !s.specless)
    .map((s) => ({ spec: s.spec, bucket: s.bucket, done: s.phasesDone, total: s.phasesTotal }))
}

/**
 * Decide a POST. Pure. `{ ok, spec, verb }` or `{ ok: false, status, why }`.
 * The body is form-encoded `spec=…&verb=…` and nothing else.
 */
function decide({ method, url, body, token, known, running }) {
  const u = new URL(url, 'http://x')
  const parts = u.pathname.split('/').filter(Boolean)
  if (!token || parts[0] !== token) return { ok: false, status: 404, why: 'not found' }
  if (method !== 'POST' || parts[1] !== 'run' || parts.length !== 2) return { ok: false, status: 405, why: 'POST /<token>/run only' }
  const form = new URLSearchParams(body || '')
  const keys = [...form.keys()]
  if (keys.some((k) => k !== 'spec' && k !== 'verb') || keys.length !== 2) return { ok: false, status: 400, why: 'spec and verb only — no free text reaches a session' }
  const args = parseArgs([form.get('spec'), form.get('verb')])
  if (!args.ok) return { ok: false, status: 400, why: args.why }
  if (!known.includes(args.spec)) return { ok: false, status: 404, why: `not a spec with a worktree here: ${args.spec}` }
  if (running.has(args.spec)) return { ok: false, status: 409, why: `${args.spec} already has a hosted session` }
  return { ok: true, spec: args.spec, verb: args.verb }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function sessionOf(spec) {
  const file = path.join(REPO, '.spec-env', 'hub-host', `${spec}.jsonl`)
  let id = null
  let state = null
  try {
    for (const line of fs.readFileSync(file, 'utf8').trim().split('\n').slice(-400)) {
      const r = JSON.parse(line)
      if (r.host && r.host.session) id = r.host.session
      if (r.host && r.host.waiting) state = 'waiting on a verdict'
      if (r.host && r.host.woke) state = 'working'
      if (r.page && r.page.asked) state = 'asking on the page'
      if (r.page && r.page.answered) state = 'working'
    }
  } catch { /* no log yet */ }
  return { id, state }
}

function page(token, specs, running) {
  const rows = specs.map((s) => {
    const r = running.get(s.spec)
    const btns = ['start', 'next', 'resume'].map((v) =>
      `<form method="post" action="/${token}/run"><input type="hidden" name="spec" value="${esc(s.spec)}"><button name="verb" value="${v}"${r ? ' disabled' : ''}>${v}</button></form>`).join('')
    const sess = r ? (() => { const x = sessionOf(s.spec); return `${esc(r.verb)} · pid ${r.pid} · ${esc(x.id ? x.id.slice(0, 8) : 'starting')} · ${esc(x.state || 'working')}` })() : ''
    return `<tr><td>${esc(s.spec)}</td><td>${esc(s.bucket)}${s.total ? ` · ${s.done}/${s.total}` : ''}</td><td class="b">${btns}</td><td>${sess}</td></tr>`
  }).join('')
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>hub-host spike</title><meta http-equiv="refresh" content="10">
<style>body{font:14px system-ui;margin:1.5em}td{padding:.4em .6em;border-bottom:1px solid #ddd}.b form{display:inline}button{margin-right:.3em}</style>
<h1>Hosted sessions — spike</h1><p>Loopback only. Each button starts one Agent SDK session for that spec.</p>
<table><tr><th>Spec</th><th>Bucket</th><th></th><th>Session</th></tr>${rows}</table>`
}

function main(port = 7799) {
  const token = hubToken(engine(['hub', 'url']))
  if (!token) { console.error('hub-host: cannot read the hub token from `skitterspec hub url` — not starting'); return }
  const running = new Map()
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d; if (body.length > 1024) req.destroy() })
    req.on('end', () => {
      const known = startable(engine(['status', '--json']))
      if (req.method === 'GET' && req.url === `/${token}/`) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(page(token, known, running))
      }
      const d = decide({ method: req.method, url: req.url, body, token, known: known.map((s) => s.spec), running })
      if (!d.ok) { res.writeHead(d.status, { 'content-type': 'text/plain' }); return res.end(d.why + '\n') }
      const child = spawn(process.execPath, [path.join(__dirname, 'run.js'), d.spec, d.verb], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] })
      const out = path.join(REPO, '.spec-env', 'hub-host', `${d.spec}.summary.json`)
      fs.mkdirSync(path.dirname(out), { recursive: true })
      child.stdout.pipe(fs.createWriteStream(out))
      running.set(d.spec, { verb: d.verb, pid: child.pid })
      console.log(`hub-host: ${d.verb} ${d.spec} → pid ${child.pid}`)
      child.on('close', (code) => { running.delete(d.spec); console.log(`hub-host: ${d.spec} ended (${code})`) })
      res.writeHead(303, { location: `/${token}/` })
      res.end()
    })
  })
  server.listen(port, HOST, () => console.log(`hub-host: http://${HOST}:${port}/${token}/`))
}

module.exports = { hubToken, startable, decide }

if (require.main === module) main(Number(process.argv[2]) || undefined)
