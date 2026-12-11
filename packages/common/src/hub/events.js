'use strict'

/**
 * The hub's live events (feat-hub-live-updates phase 1).
 *
 * Each project's host sends `roster`, `specs` and `needs` on its own
 * `GET /events` when they change. The hub holds one such stream per running
 * host and re-broadcasts every event, tagged with the project's checkout, to
 * the browsers on its own `/_events`. Nothing polls the board to do it.
 *
 * The hub subscribes only while a browser is listening: with nobody
 * connected it holds no stream and reads nothing. A stream that drops is
 * opened again, and the running hosts are looked for again every few seconds,
 * so a host started after the page was opened is picked up without a reload.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const { readPid, isAlive } = require('../env/supervise.js')

const RESCAN_MS = 5000
const RETRY_MS = 1000
const KEEP_ALIVE_MS = 15_000

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Where `host start` keeps one directory per project. */
function hostRoot({ home = os.homedir() } = {}) {
  return path.join(home, '.skitterspec', 'host')
}

/**
 * The hosts running on this machine: `[{ project, port, control }]`.
 *
 * WHAT WOULD FOOL THIS: a host is counted running while its pid is alive, so
 * a recycled pid can make a dead host look up. Its stream then fails to
 * connect, which is retried quietly and sends nothing: a missed host, never
 * an invented event. `SKITTERSPEC_HOST_DIR` names a single host's directory
 * (as `hostStateDir` reads it), so with it set that is the only one looked at.
 */
function listHosts({ root = null, env = process.env, home = os.homedir(), alive = isAlive } = {}) {
  let dirs
  if (!root && env.SKITTERSPEC_HOST_DIR) dirs = [path.resolve(env.SKITTERSPEC_HOST_DIR)]
  else {
    const base = root || hostRoot({ home })
    try {
      dirs = fs.readdirSync(base).map((d) => path.join(base, d))
    } catch {
      return []
    }
  }
  const out = []
  for (const dir of dirs) {
    const cfg = readJson(path.join(dir, 'host.json'))
    const pid = readPid(path.join(dir, 'host.pid'))
    if (cfg && cfg.project && cfg.port && cfg.control && pid && alive(pid)) out.push({ project: cfg.project, port: cfg.port, control: cfg.control })
  }
  return out
}

/**
 * Reads server-sent events from a byte stream. `push(chunk)` takes text as it
 * arrives and calls `onEvent(type, data)` for each complete event; comments
 * (keep-alives) are skipped. Pure but for the callback.
 */
function sseParser(onEvent) {
  let buf = ''
  return function push(chunk) {
    buf += String(chunk).replace(/\r\n?/g, '\n')
    let end
    while ((end = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, end)
      buf = buf.slice(end + 2)
      let type = 'message'
      const data = []
      for (const line of block.split('\n')) {
        if (!line || line.startsWith(':')) continue
        const colon = line.indexOf(':')
        const field = colon < 0 ? line : line.slice(0, colon)
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
        if (field === 'event') type = value
        else if (field === 'data') data.push(value)
      }
      if (data.length) onEvent(type, data.join('\n'))
    }
  }
}

/**
 * Opens one host's `/events`. Calls `onEvent(type, data)` per event and
 * `onClose()` once, however the stream ends (refused, dropped, closed).
 * Returns `{ close }`, which ends it without calling `onClose`.
 */
function connectHost(host, { onEvent, onClose }) {
  let done = false
  const finish = () => {
    if (done) return
    done = true
    onClose()
  }
  const req = http.get({ host: '127.0.0.1', port: host.port, path: '/events', headers: { 'x-skitterspec-host': host.control, accept: 'text/event-stream' } }, (res) => {
    if (res.statusCode !== 200) {
      res.resume()
      return finish()
    }
    res.setEncoding('utf8')
    res.on('data', sseParser(onEvent))
    res.on('end', finish)
    res.on('close', finish)
    res.on('error', finish)
  })
  req.on('error', finish)
  return {
    close: () => {
      done = true
      req.destroy()
    },
  }
}

/**
 * The fan-out. `attach(req, res)` serves one browser's `/_events`.
 *
 * Every event a browser gets carries `repo`, the project's checkout, beside
 * the host's own payload. The last of each kind per project is kept, so a
 * browser that connects late starts from the current state.
 */
function createEventHub({ discover = () => listHosts(), connect = connectHost, rescanMs = RESCAN_MS, retryMs = RETRY_MS, keepAliveMs = KEEP_ALIVE_MS, onEvent = null } = {}) {
  const clients = new Set()
  const subs = new Map() // repo -> { close }
  const last = new Map() // `${repo}\0${type}` -> frame
  let rescan = null

  const broadcast = (frame) => {
    for (const c of clients) c.write(frame)
  }

  function subscribe(host) {
    const repo = host.project
    const sub = connect(host, {
      onEvent: (type, data) => {
        let payload
        try {
          payload = JSON.parse(data)
        } catch {
          return // a line that will not parse is dropped, never guessed at
        }
        const frame = `event: ${type}\ndata: ${JSON.stringify({ repo, ...payload })}\n\n`
        last.set(`${repo}\0${type}`, frame)
        broadcast(frame)
        if (onEvent) onEvent(type, payload, repo)
      },
      onClose: () => {
        if (subs.get(repo) !== sub) return
        subs.delete(repo)
        // Open it again soon, while anyone is listening and the host runs.
        if (clients.size) setTimeout(scan, retryMs).unref()
      },
    })
    subs.set(repo, sub)
  }

  function scan() {
    if (!clients.size) return
    let hosts
    try {
      hosts = discover()
    } catch {
      return // cannot tell which hosts run: keep the streams already open
    }
    const running = new Set(hosts.map((h) => h.project))
    for (const h of hosts) if (!subs.has(h.project)) subscribe(h)
    for (const [repo, sub] of subs) {
      if (running.has(repo)) continue
      sub.close()
      subs.delete(repo)
      for (const k of last.keys()) if (k.startsWith(`${repo}\0`)) last.delete(k)
    }
  }

  function stopAll() {
    if (rescan) clearInterval(rescan)
    rescan = null
    for (const sub of subs.values()) sub.close()
    subs.clear()
  }

  function attach(req, res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'keep-alive' })
    res.write(': skitterspec hub\n\n')
    for (const frame of last.values()) res.write(frame)
    clients.add(res)
    const beat = setInterval(() => res.write(': keep-alive\n\n'), keepAliveMs)
    beat.unref()
    if (clients.size === 1) {
      scan()
      rescan = setInterval(scan, rescanMs)
      rescan.unref()
    }
    req.on('close', () => {
      clearInterval(beat)
      clients.delete(res)
      if (!clients.size) stopAll()
    })
  }

  /**
   * Hold the streams open with no browser connected: the relay client
   * (feat-hosted-hub-relay-reach-the) pushes on the same changes a browser
   * hears about, and is a listener whether or not anyone is at the hub page.
   * A sink, not a browser: it is written to and drops what it gets.
   */
  function retain() {
    const sink = { write: () => true, end: () => {} }
    clients.add(sink)
    if (clients.size === 1) {
      scan()
      rescan = setInterval(scan, rescanMs)
      rescan.unref()
    }
    return () => {
      clients.delete(sink)
      if (!clients.size) stopAll()
    }
  }

  /** An event of the hub's own (`board`: a fresh board read is in), to every browser. */
  function notify(type, payload = {}) {
    broadcast(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`)
  }

  function close() {
    for (const c of clients) c.end()
    clients.clear()
    stopAll()
  }

  return { attach, retain, close, notify, scan, clients, subs }
}

module.exports = { listHosts, hostRoot, sseParser, connectHost, createEventHub }
