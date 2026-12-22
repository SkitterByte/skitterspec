'use strict'

/**
 * The hub server (feat-hub-page, phase 2): one HTTP server per MACHINE, at a
 * link that survives a restart.
 *
 * Every other server here belongs to a project and mints a token per start
 * (`env/serve.js`). The hub belongs to no project and is meant to be
 * bookmarked, on this machine and on a phone, so its state lives in a
 * machine-level directory (`~/.skitterspec/hub/`) and its address is the bare
 * `http://<machine>:<port>/`, with no token in it (feat-hub-easy-access): who
 * may use it is `access.js`'s one rule, asked on every request.
 *
 * READ-ONLY BUT FOR ONE FORWARD, AND THAT IS ENFORCED HERE rather than left
 * to the page: every request that is not a GET or a HEAD is refused before
 * anything is rendered, except two: a POST to a spec's own page under
 * `/p/<project>/<spec>`, forwarded untouched to that project's review server
 * (`forward.js`) — the verdict a page inside the hub sends; and a POST to
 * `/check/<project>/<spec>`, the answer to a Check, kept in the hub's own
 * state (`state.js`) and never in a project; and a POST to
 * `/_forward/<project>/<spec>`, a verdict pressed or a question answered on
 * a hub row, sent to that project's review server and written by it, never
 * by the hub (feat-hub-verdicts); and a POST to `/_idea/<project>`, a new
 * idea's text, sent to that project's host, whose `idea` verb runs
 * `skitterspec idea add` there (feat-hub-control-surface phase 5).
 *
 * Dependency-free, in the shape of `env/serve.js`: pure functions for the
 * route, the settings and the addresses, an injectable render callback, and a
 * `require.main` entry point the CLI supervises as a detached process.
 */

const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')

const SETTINGS_FILE = 'settings.json'
const ENGINE_FILE = 'hub-engine.json'
const DEFAULT_PORT = 7790
const DEFAULT_HOST = '0.0.0.0'
const DAY_ROUTE = '_day'
const CSS_ROUTE = '_hub.css'
// The keyboard script (feat-hub-control-surface phase 1), served like the
// stylesheet: one file, cached, under an address that changes with it.
const JS_ROUTE = '_hub.js'
// The views (phase 1). `needs` is Needs you under a project filter: the bare
// `/?project=` is an old address that still goes to a project's section.
const VIEW_ROUTES = new Set(['needs', 'running', 'waiting', 'day', 'system'])
const SPEC_ROUTE = 'spec'
// `p`, not a word: the index's own places are all query strings, so this
// never shadows one, and one letter keeps the forwarded address short.
const PROXY_ROUTE = 'p'
const CHECK_ROUTE = 'check'
// A leading underscore can never be a spec's or a project's place name.
const FORWARD_ROUTE = '_forward'
// The login page and its form (feat-hub-easy-access).
const LOGIN_ROUTE = '_login'
const DRIVE_ROUTE = '_drive'
const RELAY_PAIR_ROUTE = '_relay-pair'
// A new idea (feat-hub-control-surface phase 5): `_idea/<project>`, a POST
// only, forwarded to that project's host `idea` verb. The hub writes nothing.
const IDEA_ROUTE = '_idea'
// Run the self-test again (phase 7): a POST only, and only on a hub that runs
// the canary on a schedule, since that is the runner it starts.
const CANARY_ROUTE = '_canary'
// The two panels that open over any view (phase 5), `?panel=start|idea`.
const PANELS = new Set(['start', 'idea'])
const EVENTS_ROUTE = '_events'
const FRAGMENT_ROUTE = '_fragment'
// One agent's page (feat-agent-feed): `agent/<project>/<name>`.
const AGENT_ROUTE = 'agent'
// A message for one agent (feat-agent-inbox): `agent/<project>/<name>/message`.
const MESSAGE_ROUTE = 'message'
// Assign a spec to an idle agent (feat-hub-assign): `_assign/<project>`, and
// release one from its page: `agent/<project>/<name>/unassign`.
const ASSIGN_ROUTE = '_assign'
const UNASSIGN_ROUTE = 'unassign'
const MANIFEST_ROUTE = 'manifest.webmanifest'
const ICON_ROUTE = /^_icon-(\d+)\.png$/
// Every first path segment the hub answers to, the icons aside.
const KNOWN_FIRST = new Set([...VIEW_ROUTES, SPEC_ROUTE, JS_ROUTE, DAY_ROUTE, CSS_ROUTE, PROXY_ROUTE, CHECK_ROUTE, FORWARD_ROUTE, LOGIN_ROUTE, DRIVE_ROUTE, IDEA_ROUTE, CANARY_ROUTE, RELAY_PAIR_ROUTE, EVENTS_ROUTE, FRAGMENT_ROUTE, AGENT_ROUTE, ASSIGN_ROUTE, MANIFEST_ROUTE])
const CSS_DIR = path.join(__dirname, '..', '..', 'assets', 'hub')
const { MAX_FORWARD_BYTES } = require('./forward.js')

/**
 * Where the hub keeps its settings, pid and log. `override` is `--state-dir`,
 * which is how a test (or a second hub) stays out of the real home directory.
 */
function hubStateDir({ override = null, env = process.env, home = os.homedir() } = {}) {
  if (override) return path.resolve(override)
  if (env.SKITTERSPEC_HUB_DIR) return path.resolve(env.SKITTERSPEC_HUB_DIR)
  return path.join(home, '.skitterspec', 'hub')
}

/**
 * Read the settings file. Three states, never two: absent, readable, corrupt.
 *
 * A `token` a hub from before feat-hub-easy-access wrote is read past and
 * never used: the address has no token in it now.
 *
 * WHAT WOULD FOOL THIS: a file that parses but is not an object (a hand edit,
 * a half-written file) is `corrupt`, not `absent`. Reading it as absent would
 * write fresh settings over it and lose the port a bookmark names; refusing
 * costs one deliberate act, deleting the file.
 */
function readHubSettings(stateDir) {
  const file = path.join(stateDir, SETTINGS_FILE)
  let raw
  try {
    raw = fs.readFileSync(file, 'utf-8')
  } catch (error) {
    if (error.code === 'ENOENT') return { present: false, corrupt: false, settings: null, file }
    return { present: true, corrupt: true, settings: null, file, why: error.message }
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    return { present: true, corrupt: true, settings: null, file, why: `not JSON (${error.message})` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { present: true, corrupt: true, settings: null, file, why: 'it is not a settings object' }
  }
  const port = Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port < 65536 ? parsed.port : DEFAULT_PORT
  const host = typeof parsed.host === 'string' && parsed.host ? parsed.host : DEFAULT_HOST
  const tailnetPort = Number.isInteger(parsed.tailnetPort) && parsed.tailnetPort > 0 && parsed.tailnetPort < 65536 && parsed.tailnetPort !== port ? parsed.tailnetPort : tailnetPortFor(port)
  return { present: true, corrupt: false, settings: { port, host, tailnetPort }, file }
}

/**
 * The tailnet door's port when none is stored: the one after the hub's.
 * (decision 10). Never the hub's own port.
 */
function tailnetPortFor(port) {
  return port < 65535 ? port + 1 : port - 1
}

function writeHubSettings(stateDir, settings) {
  fs.mkdirSync(stateDir, { recursive: true })
  const file = path.join(stateDir, SETTINGS_FILE)
  const tailnetPort = settings.tailnetPort || tailnetPortFor(settings.port)
  fs.writeFileSync(file, JSON.stringify({ port: settings.port, host: settings.host, tailnetPort }, null, 2) + '\n', { mode: 0o600 })
  return file
}

/**
 * The settings to run with: the ones on disk, or the defaults when there are
 * none. `port` and `host` override what is stored and are kept.
 *
 * A corrupt file is cannot-tell and nothing is written
 * (`.claude/rules/negative-checks.md` rule 4): `{ ok: false, reason }`.
 */
function ensureHubSettings(stateDir, { port = null, host = null } = {}) {
  const read = readHubSettings(stateDir)
  if (read.corrupt) {
    return { ok: false, reason: `${read.file} cannot be read (${read.why}) — fix or delete it; new settings could move the port every saved link names` }
  }
  const base = read.settings || { port: DEFAULT_PORT, host: DEFAULT_HOST }
  const nextPort = port || base.port
  // A stored tailnet door follows a port change only when it would clash.
  const tailnetPort = base.tailnetPort && base.tailnetPort !== nextPort ? base.tailnetPort : tailnetPortFor(nextPort)
  const settings = { port: nextPort, host: host || base.host, tailnetPort }
  const changed = !read.settings || settings.port !== base.port || settings.host !== base.host
  if (changed) writeHubSettings(stateDir, settings)
  return { ok: true, settings, minted: !read.settings, changed, file: read.file }
}

/**
 * Parse a request into what to serve. PURE.
 *
 * THE HUB IS AT `/` (feat-hub-easy-access decision 6). There is no token in
 * the path: who may use it is `access.js`'s rule, asked by the server before
 * any route is served. An old `/<token>/…` link is an unknown first segment
 * and answers 404, as the user chose: a token that granted nothing would only
 * confuse.
 */
function routeFor(url, { method = 'GET' } = {}) {
  const [rawPath, rawQuery] = String(url || '/').split('?')
  let segments
  try {
    segments = rawPath.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return { kind: 'notfound' }
  }
  const verb = String(method || 'GET').toUpperCase()
  // An unknown first segment is not found, whatever the method: an old
  // `/<token>/…` link, a POST to one included, never reads as a 405 that
  // says a route is here.
  if (segments.length && !KNOWN_FIRST.has(segments[0]) && !ICON_ROUTE.test(segments[0])) return { kind: 'notfound' }
  // A project's pages, through the hub (phase 5): any read below the
  // project, and a POST only to a spec's own page, which is its verdict, or
  // to its answer route (feat-spec-page-questions), which is a question's, or
  // its step route (phase 5), which is a manual step's result or press, or
  // its reply route (feat-hub-thread), which is the thread's reply box, or
  // its attach route (phase 5), a screenshot sent with a reply, or its
  // control route (feat-hub-run-controls), Pause, Stop or Resume.
  if (segments[0] === PROXY_ROUTE && segments.length >= 3) {
    const route = { kind: 'proxy', project: segments[1], path: segments.slice(2), query: rawQuery || '' }
    if (verb === 'GET' || verb === 'HEAD') return route
    if (verb === 'POST' && (route.path.length === 1 || (route.path.length === 2 && (route.path[1] === 'answer' || route.path[1] === 'step' || route.path[1] === 'reply' || route.path[1] === 'attach' || route.path[1] === 'control')))) return route
    return { kind: 'method' }
  }
  // A Check's answer (phase 6): a POST, and only a POST. A GET here would be
  // a link that writes, which a prefetch or a crawler could press.
  if (segments[0] === CHECK_ROUTE && segments.length === 3) {
    return verb === 'POST' ? { kind: 'check', project: segments[1], spec: segments[2] } : { kind: 'method' }
  }
  // The login (feat-hub-easy-access): the one route a device that is out may
  // use. `_drive/<project>` starts, continues or stops a hosted session, and
  // is a POST only, like every write here.
  if (segments.length === 1 && segments[0] === LOGIN_ROUTE) {
    if (verb !== 'GET' && verb !== 'HEAD' && verb !== 'POST') return { kind: 'method' }
    return { kind: 'login', next: new URLSearchParams(rawQuery || '').get('next') || '' }
  }
  // Pair a device with this machine's relay (feat-hosted-hub-relay-reach-the):
  // a GET shows the button, a POST mints the code. The relay's own door, and
  // nothing to do with who may use the hub.
  if (segments.length === 1 && segments[0] === RELAY_PAIR_ROUTE) {
    if (verb === 'GET' || verb === 'HEAD') return { kind: 'relay-pair-page' }
    return verb === 'POST' ? { kind: 'relay-pair' } : { kind: 'method' }
  }
  if (segments[0] === DRIVE_ROUTE && segments.length === 2) {
    return verb === 'POST' ? { kind: 'drive', project: segments[1] } : { kind: 'method' }
  }
  // A new idea (phase 5): a POST only, like every write here. A GET would
  // be a link that writes.
  if (segments[0] === IDEA_ROUTE && segments.length === 2) {
    return verb === 'POST' ? { kind: 'idea', project: segments[1] } : { kind: 'method' }
  }
  if (segments.length === 1 && segments[0] === CANARY_ROUTE) return verb === 'POST' ? { kind: 'canary' } : { kind: 'method' }
  // A verdict pressed on a hub row (feat-hub-verdicts): a POST, and only a
  // POST, for the same reason as a Check's.
  if (segments[0] === FORWARD_ROUTE && segments.length === 3) {
    return verb === 'POST' ? { kind: 'verdict', project: segments[1], spec: segments[2] } : { kind: 'method' }
  }
  // An agent's page (feat-agent-feed): read with a GET, and a POST is an
  // answer to one of its needs, forwarded to the project's own routes.
  // A message typed for an agent (feat-agent-inbox): a POST only, queued in
  // that session's inbox for its next tool call.
  if (segments[0] === AGENT_ROUTE && segments.length === 4 && segments[3] === MESSAGE_ROUTE) {
    return verb === 'POST' ? { kind: 'agent-message', project: segments[1], name: segments[2] } : { kind: 'method' }
  }
  // An assignment is a message the hub writes (feat-hub-assign): a POST only,
  // and same origin, as a message is.
  if (segments[0] === AGENT_ROUTE && segments.length === 4 && segments[3] === UNASSIGN_ROUTE) {
    return verb === 'POST' ? { kind: 'unassign', project: segments[1], name: segments[2] } : { kind: 'method' }
  }
  if (segments[0] === ASSIGN_ROUTE && segments.length === 2) {
    return verb === 'POST' ? { kind: 'assign', project: segments[1] } : { kind: 'method' }
  }
  if (segments[0] === AGENT_ROUTE && segments.length === 3) {
    const route = { kind: 'agent', project: segments[1], name: segments[2], sent: new URLSearchParams(rawQuery || '').get('sent') === '1', ...(new URLSearchParams(rawQuery || '').get('unassigned') === '1' ? { unassigned: true } : {}) }
    if (verb === 'GET' || verb === 'HEAD') return route
    return verb === 'POST' ? { ...route, kind: 'agent-send' } : { kind: 'method' }
  }
  if (verb !== 'GET' && verb !== 'HEAD') return { kind: 'method' }
  // LIVE UPDATES (feat-hub-live-updates phase 1): the event stream, and one
  // section of a place as HTML. The fragment takes the same query its page
  // does, so it is drawn exactly as the page around it would draw it.
  if (segments.length === 1 && segments[0] === EVENTS_ROUTE) return { kind: 'events' }
  if (segments.length === 2 && segments[0] === FRAGMENT_ROUTE) return { kind: 'fragment', key: segments[1], ...indexOf(rawQuery) }
  // A view's section (phase 1): `_fragment/<view>/<key>`, and a spec's
  // `_fragment/spec/<project>/<spec>/<key>`, drawn as that view would be.
  if (segments[0] === FRAGMENT_ROUTE && segments.length === 3 && VIEW_ROUTES.has(segments[1])) return { kind: 'fragment', key: segments[2], ...viewOf(segments[1], rawQuery) }
  if (segments[0] === FRAGMENT_ROUTE && segments.length === 5 && segments[1] === SPEC_ROUTE) return { kind: 'fragment', key: segments[4], view: 'spec', row: `${segments[2]}/${segments[3]}` }
  // ONE HOME (feat-hub-agents-home). The old places' addresses are sent to
  // it, or to the part of it they named, so a saved link still opens.
  if (segments.length === 0) {
    const to = oldPlace(rawQuery)
    if (to) return { kind: 'redirect', to }
    return { kind: 'index', ...indexOf(rawQuery) }
  }
  // `_day` was Today: it is the home's Today filter now.
  if (segments.length === 1 && segments[0] === DAY_ROUTE) return { kind: 'redirect', to: './?only=today' }
  if (segments.length === 1 && segments[0] === CSS_ROUTE) return { kind: 'css' }
  if (segments.length === 1 && segments[0] === JS_ROUTE) return { kind: 'js' }
  // THE VIEWS (feat-hub-control-surface phase 1), each taking the project
  // filter, and one spec's page.
  if (segments.length === 1 && VIEW_ROUTES.has(segments[0])) return { kind: 'index', ...viewOf(segments[0], rawQuery) }
  if (segments.length === 3 && segments[0] === SPEC_ROUTE) return { kind: 'index', view: 'spec', row: `${segments[1]}/${segments[2]}` }
  if (segments.length === 1 && segments[0] === MANIFEST_ROUTE) return { kind: 'manifest' }
  const icon = segments.length === 1 ? ICON_ROUTE.exec(segments[0]) : null
  if (icon) return { kind: 'icon', size: Number(icon[1]) }
  return { kind: 'notfound' }
}

/** What an index query asks of the home: `{ view: 'home', only?, project? }`. Pure. */
function indexOf(rawQuery) {
  const q = new URLSearchParams(rawQuery || '')
  const only = q.get('only')
  const project = q.get('project')
  return { view: 'home', ...(only === 'today' || only === 'parked' ? { only } : {}), ...(project ? { project } : {}) }
}

/** A view's route: `{ view, project? }`, `needs` being the home. Pure. */
function viewOf(name, rawQuery) {
  const project = new URLSearchParams(rawQuery || '').get('project')
  return { view: name === 'needs' ? 'home' : name, ...(project ? { project } : {}) }
}

/**
 * Where an old place's address now goes, or null for the home itself. Pure.
 * `?view=parked` is the Parked filter; Projects and Agents are the home;
 * `?project=<p>` is that project's section. The query the page still reads
 * (`row`, `flow`, `started`) goes with it, so an item link keeps what it
 * said.
 */
function oldPlace(rawQuery) {
  const q = new URLSearchParams(rawQuery || '')
  const view = q.get('view')
  const project = q.get('project')
  if (!view && !project) return null
  const keep = new URLSearchParams()
  if (view === 'parked') keep.set('only', 'parked')
  for (const k of ['row', 'flow', 'started']) if (q.get(k) !== null) keep.set(k, q.get(k))
  const query = keep.toString()
  const anchor = project ? `#${require('./page.js').sectionId(project)}` : ''
  return `./${query ? `?${query}` : ''}${anchor}`
}

/**
 * The element carrying `data-live="<key>"` in `html`, whole, or null. Pure.
 *
 * WHAT WOULD FOOL THIS: it balances tags of the element's own name by
 * counting them, so a `<section>` written inside an attribute value or a
 * comment would miscount. Every section is the hub's own markup with its text
 * escaped, so neither can carry one; a miscount yields an unbalanced
 * fragment, which is answered as no fragment rather than as part of one.
 */
function fragmentOf(html, key) {
  const text = String(html || '')
  const attr = `data-live="${String(key).replace(/[&<>"']/g, '')}"`
  const at = text.indexOf(attr)
  if (at < 0) return null
  const start = text.lastIndexOf('<', at)
  const name = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(text.slice(start))
  if (start < 0 || !name) return null
  const tag = name[1].toLowerCase()
  const re = new RegExp(`<(/?)${tag}(?=[\\s>/])`, 'gi')
  re.lastIndex = start
  let depth = 0
  let m
  while ((m = re.exec(text))) {
    depth += m[1] ? -1 : 1
    if (depth === 0) {
      const close = text.indexOf('>', m.index)
      return close < 0 ? null : text.slice(start, close + 1)
    }
  }
  return null
}

/**
 * THE TAILNET DOOR (decision 10). `tailscale serve` proxies the tailnet's
 * HTTPS address to a listener of the hub's own on `127.0.0.1:<tailnetPort>`,
 * and to nothing else. So every request on that listener came from another
 * device, over HTTPS, even though its socket says loopback. This is the
 * address the access rule is given for it: never loopback, and the door
 * itself is what makes it the tailnet (`access.js`).
 *
 * Trust comes from WHICH LISTENER took the request, never from a header:
 * `X-Forwarded-*` and `Tailscale-User-Login` are both things a client can
 * send for itself.
 *
 * WHAT WOULD FOOL THIS: a process on this machine that connects to the
 * tailnet port is treated as a tailnet device. Both are in, so nothing is
 * lost either way.
 */
const TAILNET_DOOR_ADDRESS = 'tailscale-serve'

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

/** What a server built with no `render` serves: tests, and nothing else. */
function renderPlaceholder() {
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Hub</title></head>',
    '<body style="font: 16px/1.45 system-ui, sans-serif; margin: 2rem">',
    '<h1>Hub</h1>',
    `<p>${escapeHtml('The hub server is running.')}</p>`,
    '</body></html>',
  ].join('\n')
}

/**
 * The design's stylesheet (feat-hub-restyle): `tokens.css` then `hub.css`,
 * joined into the one file the page links, read once.
 *
 * `href` carries a hash of the text, so the file can be cached for a day and
 * still change the moment an engine update changes it.
 *
 * A stylesheet that cannot be read is an empty one and a page that still
 * works: every fact on the hub is text, and the styles are not worth a 500.
 */
function hubCss({ dir = CSS_DIR, fsImpl = fs } = {}) {
  let text = ''
  try {
    text = ['tokens.css', 'hub.css'].map((f) => fsImpl.readFileSync(path.join(dir, f), 'utf-8')).join('\n')
  } catch {
    text = ''
  }
  const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 10)
  return { text, href: `./${CSS_ROUTE}?v=${hash}` }
}

/**
 * The keyboard script (feat-hub-control-surface phase 1), with the address
 * the page links it by: a hash of the text, as the stylesheet's is.
 */
function hubJs() {
  const text = require('./views/frame.js').KEYS_JS
  const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 10)
  return { text, href: `./${JS_ROUTE}?v=${hash}` }
}

/**
 * The name the reader used to reach this server, from the Host header, so the
 * links on the page point at the same door: a phone on the tailnet gets
 * tailnet links. Anything that is not a plain host name or IPv4 address is
 * loopback: the value ends up inside URLs on the page.
 */
function hostOf(req) {
  const raw = String((req.headers && req.headers.host) || '').replace(/:\d+$/, '')
  return /^[A-Za-z0-9.-]{1,253}$/.test(raw) ? raw : '127.0.0.1'
}

/**
 * The server. `render({ view, host, row, only })` returns the page's HTML
 * and may be async; `view` is always `home` (feat-hub-agents-home). A render
 * that throws answers 500 and the server stays up.
 */
// A typed answer's form, URL-encoded: room enough that an answer the project
// would refuse as too long reaches it and is refused there, in its words.
const MAX_ANSWER_FORM_BYTES = 64 * 1024

function createHubServer({ render = renderPlaceholder, css = '', js = hubJs().text, forward = null, check = null, verdict = null, answerTo = null, pairsDir = null, drive = null, idea = null, events = null, agent = null, door = 'main', addressOf = null } = {}) {
  // `door: 'tailnet'` is the listener `tailscale serve` proxies to (decision 10).
  const tailnetDoor = door === 'tailnet'
  const whoFrom = addressOf || (tailnetDoor ? () => TAILNET_DOOR_ADDRESS : (req) => req.socket && req.socket.remoteAddress)
  const loginLimiter = require('./access.js').createLimiter()
  return http.createServer(async (req, res) => {
    const send = (status, body, type = 'text/html; charset=utf-8', extra = {}) => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra })
      res.end(req.method === 'HEAD' ? undefined : body)
    }
    const route = routeFor(req.url, { method: req.method })
    // ONE ACCESS RULE (feat-hub-easy-access): this machine, the tailnet, or a
    // login is in, and in is everything; anything else gets the login page.
    const access = require('./access.js')
    const who = access.decide(access.peerOf(req, { door: tailnetDoor ? 'tailnet' : null, remoteAddress: whoFrom(req) }), pairsDir)
    // Who sent a message, as the agent's inbox records it.
    const from = who.via === 'machine' ? 'this machine' : who.via || 'unknown'
    if (route.kind === 'notfound') return send(404, 'not found\n', 'text/plain; charset=utf-8')
    if (route.kind === 'manifest') {
      return send(200, JSON.stringify(require('./icon.js').manifest(), null, 2), 'application/manifest+json; charset=utf-8', { 'Cache-Control': 'private, max-age=86400' })
    }
    if (route.kind === 'icon') {
      const png = require('./icon.js').iconPng(route.size)
      if (!png) return send(404, 'not found\n', 'text/plain; charset=utf-8')
      return send(200, png, 'image/png', { 'Cache-Control': 'private, max-age=86400' })
    }
    if (route.kind === 'method') return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
    if (route.kind === 'css') return send(200, css, 'text/css; charset=utf-8', { 'Cache-Control': 'private, max-age=86400' })
    if (route.kind === 'js') return send(200, js, 'text/javascript; charset=utf-8', { 'Cache-Control': 'private, max-age=86400' })
    if (route.kind === 'redirect') return send(301, '', 'text/plain; charset=utf-8', { Location: route.to })
    // THE LOGIN, the one route a device that is out may use.
    const loginAction = `/${LOGIN_ROUTE}`
    if (route.kind === 'login') {
      if (req.method === 'GET' || req.method === 'HEAD') return send(who.in ? 303 : 200, who.in ? '' : access.loginPage({ action: loginAction, next: route.next || '', password: who.password !== false }), 'text/html; charset=utf-8', who.in ? { Location: access.safeNext(route.next, '/') } : {})
      if (!sameOrigin(req)) return send(403, 'the login must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, 2048)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      const form = new URLSearchParams(body)
      const out = access.login(pairsDir, form.get('password') || '', { who: String(whoFrom(req) || 'unknown'), limiter: loginLimiter })
      const next = access.safeNext(form.get('next'), '/')
      if (!out.ok) return send(out.status, access.loginPage({ action: loginAction, next, password: out.status !== 403 || access.readPassword(pairsDir) !== null, why: out.why }))
      return send(303, '', 'text/plain; charset=utf-8', { Location: next, 'Set-Cookie': out.cookie })
    }
    if (!who.in) {
      if (req.method === 'GET' || req.method === 'HEAD') return send(401, access.loginPage({ action: loginAction, next: String(req.url || ''), password: who.password }))
      return send(403, 'log in first: open the hub in this browser and enter the password\n', 'text/plain; charset=utf-8')
    }
    if (route.kind === 'proxy') return proxy(route)
    if (route.kind === 'relay-pair-page' || route.kind === 'relay-pair') return relayPair(route)
    // The relay's pairing code, minted on this machine's page and shown once.
    async function relayPair(route) {
      const mint = render && render.relayPair
      const page = (title, body) =>
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/${CSS_ROUTE}"></head>` +
        `<body class="hub c"><main class="app"><section class="pg"><section class="state" style="max-width:560px">${body}<p><a class="b" href="/">Back to the hub</a></p></section></section></main></body></html>\n`
      if (!mint) return send(200, page('Relay', '<h2>No relay is running</h2><p class="mu">Set <span class="mono">relay.url</span> with /spec-settings, set its secret variable in your own terminal, and restart the hub.</p>'))
      if (route.kind === 'relay-pair-page') {
        return send(200, page('Pair with the relay', `<h2>Pair a device with the relay</h2><p class="mu">Mints a one-time code to type on the relay's pairing page. It works once, for five minutes.</p><form method="post" action="/${RELAY_PAIR_ROUTE}"><button class="b p" type="submit">Pair</button></form>`))
      }
      if (!sameOrigin(req)) return send(403, 'the request must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const out = await mint()
      const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
      if (!out.ok) return send(502, page('Relay', `<h2>No code was minted</h2><p class="mu">${esc(out.why)}.</p>`))
      return send(200, page('Pairing code', `<h2>Type this code on the relay</h2><p style="font-size:28px;letter-spacing:4px" class="mono">${esc(out.code)}</p><p class="mu">At <a href="${esc(out.url)}">${esc(out.url)}</a>, within ${out.minutes} minutes. It works once.</p>`))
    }
    if (route.kind === 'drive') return driveIt(route)
    // Start, continue or stop a hosted session: same origin, a spec and a
    // fixed verb, nothing else. Back to the project's view.
    async function driveIt(route) {
      const driveWith = drive || (render && render.drive)
      if (!driveWith || !pairsDir) return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      if (!sameOrigin(req)) return send(403, 'the request must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, 1024)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      const form = new URLSearchParams(body)
      const keys = [...form.keys()]
      // `mode` and `then` are Start work's run flags (phase 5): `mode=auto`
      // asks for `--auto` and `then` its ending, each checked against a fixed
      // set by `parseRun`, here and again by the host. Supervised asks for
      // neither, so an ending picked beside it is not sent.
      if (keys.some((k) => k !== 'target' && k !== 'verb' && k !== 'stop' && k !== 'mode' && k !== 'then')) return send(400, 'a spec and a verb only — no free text reaches a session\n', 'text/plain; charset=utf-8')
      const mode = form.get('mode')
      if (mode !== null && mode !== 'auto' && mode !== 'supervised') return send(400, 'mode is auto or supervised\n', 'text/plain; charset=utf-8')
      const run = mode === 'auto' ? { run: { auto: true, then: form.get('then') || null } } : {}
      // From the Start work panel, a refusal is drawn in it, in the host's words.
      const panel = panelOf(req)
      try {
        const out = await driveWith({ project: route.project, target: form.get('target'), verb: form.get('verb'), stop: form.get('stop') === '1', ...run })
        if (!out.ok && panel && panel.kind === 'start') return send(out.status || 400, await drawPanel({ ...panel, refusal: out.why }))
        if (!out.ok) return send(out.status || 400, `${out.why}\n`, 'text/plain; charset=utf-8')
        // An idea comes back as the spec it became (phase 5).
        const fresh = out.target && out.target !== form.get('target') ? '&started=1' : ''
        const row = `${route.project}/${out.target || form.get('target')}`
        const next = fresh ? null : nextOf(req, row)
        if (next) return send(303, '', 'text/plain; charset=utf-8', { Location: onTo(next, row) })
        return send(303, '', 'text/plain; charset=utf-8', { Location: `/?row=${encodeURIComponent(row)}${fresh}` })
      } catch (error) {
        return send(500, `drive failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    if (route.kind === 'canary') return canaryIt()
    // Run the self-test again (phase 7): same origin, no body, and only where
    // this hub has its scheduled runner. One at a time; back to System.
    async function canaryIt() {
      const c = render && render.canary
      if (!c || !c.runNow) return send(405, 'this hub runs no canary: on this machine, run skitterspec canary run\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      if (!sameOrigin(req)) return send(403, 'the request must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const out = c.runNow()
      if (!out.ran) return send(409, `${out.why}\n`, 'text/plain; charset=utf-8')
      return send(303, '', 'text/plain; charset=utf-8', { Location: '/system' })
    }
    if (route.kind === 'idea') return ideaIt(route)
    // A new idea (phase 5): same origin, its text and nothing else, sent to
    // the project's host, which runs `skitterspec idea add` there. The hub
    // writes no file. `and=spec` then sends the existing `spec` verb on the
    // id the host answered with. From the panel, every refusal is drawn in
    // it, in the host's own words, with the typed text kept.
    async function ideaIt(route) {
      const driveWith = drive || (render && render.drive)
      const add = idea || (render && render.idea) || (driveWith && driveWith.idea)
      if (!add || !pairsDir) return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      if (!sameOrigin(req)) return send(403, 'the request must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, 4096)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      const form = new URLSearchParams(body)
      if ([...form.keys()].some((k) => k !== 'text' && k !== 'and')) return send(400, 'an idea is its text only\n', 'text/plain; charset=utf-8')
      const and = form.get('and') || ''
      if (and !== '' && and !== 'spec') return send(400, 'and is spec or nothing\n', 'text/plain; charset=utf-8')
      const text = form.get('text') || ''
      const panel = panelOf(req) || null
      const refuse = async (status, why, extra = {}) =>
        panel && panel.kind === 'idea'
          ? send(status, await drawPanel({ ...panel, to: route.project, refusal: why, text, ...extra }))
          : send(status, `${why}\n`, 'text/plain; charset=utf-8')
      try {
        const out = await add({ project: route.project, text })
        if (!out.ok) return refuse(out.status || 400, out.why)
        if (and !== 'spec') {
          const at = panel && panel.at ? panel.at : 'waiting'
          const saved = out.id ? `&saved=${encodeURIComponent(out.id)}` : '&saved=1'
          return send(303, '', 'text/plain; charset=utf-8', { Location: `/${at}?panel=idea&to=${encodeURIComponent(route.project)}${saved}` })
        }
        if (!out.id || !driveWith) return refuse(502, `${route.project} saved the idea but named no id to turn into a spec — Turn into a spec is on Waiting`, { saved: out.id || '1' })
        const made = await driveWith({ project: route.project, target: out.id, verb: 'spec', stop: false })
        if (!made.ok) return refuse(made.status || 400, made.why, { saved: out.id })
        return send(303, '', 'text/plain; charset=utf-8', { Location: `/?row=${encodeURIComponent(`${route.project}/${made.target || out.id}`)}&started=1` })
      } catch (error) {
        return send(500, `idea failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    // A panel drawn over its view (phase 5): a refusal, kept in the panel.
    async function drawPanel(panel) {
      return render({ view: panel.at || 'waiting', host: hostOf(req), row: null, project: null, panel })
    }
    if (route.kind === 'agent-message') return message(route)
    // Free text into a session that can run code (feat-agent-inbox decision
    // 1): same origin only; whoever got this far is in (feat-hub-easy-access).
    async function message(route) {
      const with_ = agent || (render && render.agent)
      if (!with_ || !with_.message || !pairsDir) return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      if (!sameOrigin(req)) return send(403, 'the message must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, MAX_ANSWER_FORM_BYTES)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      const form = new URLSearchParams(body)
      if ([...form.keys()].some((k) => k !== 'text')) return send(400, 'a message is its text only\n', 'text/plain; charset=utf-8')
      try {
        const out = await with_.message({ project: route.project, name: route.name, text: form.get('text') || form.get('note'), from })
        if (!out.ok) return send(out.status || 400, `${out.why}\n`, 'text/plain; charset=utf-8')
        // Sent from a spec's page (phase 4), it goes back there: `?back=<spec>`
        // on the action, a folder name only, and the project is the route's.
        const backTo = new URLSearchParams(String(req.url || '').split('?')[1] || '').get('back') || ''
        const back = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(backTo)
          ? `/${SPEC_ROUTE}/${encodeURIComponent(route.project)}/${encodeURIComponent(backTo)}?message=queued`
          : `/${AGENT_ROUTE}/${encodeURIComponent(route.project)}/${encodeURIComponent(route.name)}?message=queued`
        return send(303, '', 'text/plain; charset=utf-8', { Location: back })
      } catch (error) {
        return send(500, `message failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    if (route.kind === 'assign' || route.kind === 'unassign') return assignIt(route)
    // Assign a spec, or release an agent from one (feat-hub-assign): same
    // origin only, as a message is, because the verb it queues runs in a
    // session; whoever got this far is in (feat-hub-easy-access). A spec and
    // an agent's name only; the verb is the hub's, never the form's.
    async function assignIt(route) {
      const with_ = render && render.assignment
      if (!with_ || !pairsDir) return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      if (!sameOrigin(req)) return send(403, 'the request must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, 1024)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      const form = new URLSearchParams(body)
      const allowed = route.kind === 'assign' ? ['spec', 'agent'] : []
      if ([...form.keys()].some((k) => !allowed.includes(k))) return send(400, 'a spec and an agent only — no free text reaches a session\n', 'text/plain; charset=utf-8')
      try {
        if (route.kind === 'unassign') {
          const out = await with_.unassign({ project: route.project, name: route.name, from })
          if (!out.ok) return send(out.status || 400, `${out.why}\n`, 'text/plain; charset=utf-8')
          return send(303, '', 'text/plain; charset=utf-8', { Location: `/${AGENT_ROUTE}/${encodeURIComponent(route.project)}/${encodeURIComponent(route.name)}?unassigned=1` })
        }
        const spec = form.get('spec') || ''
        const out = await with_.assign({ project: route.project, spec, name: form.get('agent') || '', from })
        if (!out.ok) return send(out.status || 400, `${out.why}\n`, 'text/plain; charset=utf-8')
        const next = nextOf(req, `${route.project}/${spec}`)
        if (next) return send(303, '', 'text/plain; charset=utf-8', { Location: onTo(next, `${route.project}/${spec}`) })
        return send(303, '', 'text/plain; charset=utf-8', { Location: `/?row=${encodeURIComponent(`${route.project}/${spec}`)}` })
      } catch (error) {
        return send(500, `assign failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    if (route.kind === 'agent-send') return sendNeed(route)
    // An answer from the agent page (feat-agent-feed): same origin only, then
    // back to the page, which says what became of it. The project's server
    // judges the answer; the hub only carries it.
    async function sendNeed(route) {
      const with_ = agent || (render && render.agent)
      if (!with_) return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      if (!sameOrigin(req)) return send(403, 'the answer must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, MAX_ANSWER_FORM_BYTES)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      try {
        await with_.send({ project: route.project, name: route.name, form: new URLSearchParams(body) })
        return send(303, '', 'text/plain; charset=utf-8', { Location: `/${AGENT_ROUTE}/${encodeURIComponent(route.project)}/${encodeURIComponent(route.name)}?sent=1` })
      } catch (error) {
        return send(500, `send failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    if (route.kind === 'check') return answer(route)
    if (route.kind === 'verdict') return press(route)
    // A Check's answer, as a plain form post: same origin only, a known spec
    // that is a Check, then back to its item. A refusal says why in words.
    async function answer(route) {
      const answerTo = check || (render && render.check)
      if (!answerTo) return send(404, 'not found\n', 'text/plain; charset=utf-8')
      if (!sameOrigin(req)) return send(403, 'the answer must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, 4096)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      const form = new URLSearchParams(body)
      try {
        const out = await answerTo({ project: route.project, spec: route.spec, answer: form.get('answer'), until: form.get('until') })
        if (!out.ok) return send(out.status || 400, `${out.why}\n`, 'text/plain; charset=utf-8')
        const next = nextOf(req, `${route.project}/${route.spec}`, form)
        if (next) return send(303, '', 'text/plain; charset=utf-8', { Location: onTo(next, `${route.project}/${route.spec}`) })
        const row = encodeURIComponent(`${route.project}/${route.spec}`)
        return send(303, '', 'text/plain; charset=utf-8', { Location: `/?row=${row}` })
      } catch (error) {
        return send(500, `answer failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    // A verdict pressed on a row, as a plain form post: same origin only, then
    // back to its row, where what became of it is shown (decision 5). Every
    // outcome goes back to the row, a refusal included: the row says it in
    // the project's own words, and never says sent unless the project did.
    async function press(route) {
      const sendIt = verdict || (render && render.verdict)
      const answerIt = answerTo || (render && render.answer)
      // A hub built without a sender is read-only here, as it always was.
      if (!sendIt && !answerIt) return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      if (!sameOrigin(req)) return send(403, 'the answer must come from the hub\'s own page\n', 'text/plain; charset=utf-8')
      const body = await readLimited(req, MAX_ANSWER_FORM_BYTES)
      if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      const form = new URLSearchParams(body)
      // A question's form names the question; a verdict's names the verdict.
      const isAnswer = form.has('id')
      const handler = isAnswer ? answerIt : sendIt
      if (!handler) return send(405, 'the hub is read-only\n', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' })
      try {
        const out = isAnswer
          ? await handler({ project: route.project, spec: route.spec, id: form.get('id'), option: form.get('option') || null, text: form.get('text') })
          : await handler({ project: route.project, spec: route.spec, verdict: form.get('verdict'), passId: form.get('passId') || null })
        if (!out.ok && out.status === 404) return send(404, `${out.why}\n`, 'text/plain; charset=utf-8')
        // Taken: on to Next for you (decision 6). Anything else: back to the
        // row, which says what happened.
        // Taken, from Needs you's item with a next one named
        // (feat-hub-control-surface phase 2): that one opens, saying this
        // one was taken. Refused: back to this row, which says why.
        const next = out.ok ? nextOf(req, `${route.project}/${route.spec}`, form) : null
        if (next) return send(303, '', 'text/plain; charset=utf-8', { Location: onTo(next, `${route.project}/${route.spec}`) })
        const row = encodeURIComponent(`${route.project}/${route.spec}`)
        return send(303, '', 'text/plain; charset=utf-8', { Location: `/?row=${row}${out.ok ? '&flow=1' : ''}` })
      } catch (error) {
        return send(500, `verdict failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    async function proxy(route) {
      const forwardTo = forward || (render && render.forward)
      if (!forwardTo) return send(404, 'not found\n', 'text/plain; charset=utf-8')
      let body = null
      // A step pressed on Needs you (feat-hub-control-surface phase 2) names
      // `back=hub` on its action: taken, it comes back to its item on the hub
      // rather than to the spec's Steps tab. The flag is the hub's and is not
      // sent on; a refusal still goes to the tab, which says why.
      const fromHub = req.method === 'POST' && route.path.length === 2 && route.path[1] === 'step' && new URLSearchParams(route.query || '').get('back') === 'hub'
      if (fromHub) {
        const q = new URLSearchParams(route.query || '')
        q.delete('back')
        route = { ...route, query: q.toString() }
      }
      if (req.method === 'POST') {
        // A screenshot is bigger than any other write; only its route gets the room.
        const limit = route.path.length === 2 && route.path[1] === 'attach' ? require('../env/attach.js').MAX_ATTACH_BODY : MAX_FORWARD_BYTES
        body = await readLimited(req, limit)
        if (body === null) return send(413, 'too large\n', 'text/plain; charset=utf-8')
      }
      try {
        const out = await forwardTo({
          project: route.project,
          path: route.path,
          query: route.query,
          method: req.method,
          headers: req.headers || {},
          body,
          prefix: `/${PROXY_ROUTE}/${encodeURIComponent(route.project)}/`,
          cssHref: `/${CSS_ROUTE}`,
        })
        if (out.stream) {
          res.writeHead(out.status, { 'Content-Type': out.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
          out.stream.pipe(res)
          req.on('close', () => out.abort())
          return
        }
        // A form answer is sent back to its page with a redirect, already
        // rewritten to the hub's address by the forwarder.
        if (fromHub && out.status === 303 && out.location && !/[?&]err=/.test(out.location)) {
          return send(303, '', 'text/plain; charset=utf-8', { 'X-Content-Type-Options': 'nosniff', Location: `/?row=${encodeURIComponent(`${route.project}/${route.path[0]}`)}` })
        }
        return send(out.status, out.body, out.type, { 'X-Content-Type-Options': 'nosniff', ...(out.location ? { Location: out.location } : {}) })
      } catch (error) {
        return send(502, `forward failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    // A HEAD asks whether the page is there, not what is on it: answering
    // without a render keeps a liveness check from costing a board read.
    if (req.method === 'HEAD') return send(200, '')
    if (route.kind === 'agent') {
      const with_ = agent || (render && render.agent)
      if (!with_) return send(404, 'not found\n', 'text/plain; charset=utf-8')
      try {
        // Read here, not in the route: it changes what is drawn, never which page.
        const sentMessage = new URLSearchParams(String(req.url || '').split('?')[1] || '').get('message') === 'queued'
        return send(200, await with_.page({ project: route.project, name: route.name, host: hostOf(req), sent: route.sent, sentMessage, unassigned: Boolean(route.unassigned) }))
      } catch (error) {
        return send(500, `render failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    // The stream stays open: no render, no board read, only what the hosts send.
    if (route.kind === 'events') {
      const hub = events || (render && render.events)
      if (!hub) return send(404, 'not found\n', 'text/plain; charset=utf-8')
      return hub.attach(req, res)
    }
    // Which item Now opens. Read here, not in the route: it changes what
    // is drawn, never which page is asked for.
    const q = new URLSearchParams(String(req.url || '').split('?')[1] || '')
    // Running with an agent selected (feat-hub-control-surface phase 3):
    // `running?agent=<project>/<name>` is the agent's page, as
    // `agent/<project>/<name>` draws it.
    // A name may hold a space (`SKS 2`), so this is not a row key's test.
    const agentKey = String(q.get('agent') || '')
    const picked = route.kind === 'index' && route.view === 'running' && agentKey.length <= 300 && /^[^/]+\/[^/]+$/.test(agentKey) ? agentKey : null
    if (picked) {
      const with_ = agent || (render && render.agent)
      if (with_) {
        const [project, name] = picked.split('/')
        try {
          return send(200, await with_.page({ project, name, host: hostOf(req), sent: false, sentMessage: false, unassigned: false }))
        } catch (error) {
          return send(500, `render failed: ${error.message}\n`, 'text/plain; charset=utf-8')
        }
      }
    }
    const draw = () =>
      render({
        view: route.view,
        host: hostOf(req),
        // A spec's page names its row in the path; the home in the query.
        row: route.row || q.get('row'),
        project: route.project || null,
        // Next for you (feat-hub-verdicts, decision 6): the item is shown as a
        // step through Needs you, with a way to skip and a way to stop.
        flow: q.get('flow') === '1',
        only: route.only || null,
        started: q.get('started') === '1',
        // A message sent from a spec's page comes back to it (phase 4).
        ...(route.view === 'spec' && q.get('message') === 'queued' ? { sentMessage: true } : {}),
        // What Needs you just came from, and the step its item shows
        // (feat-hub-control-surface phase 2); passed only when asked for.
        ...(rowKey(q.get('from')) ? { from: q.get('from') } : {}),
        ...(/^\d{1,3}$/.test(q.get('step') || '') ? { step: Number(q.get('step')) } : {}),
        // Start work or New idea, open over the view (phase 5).
        ...(panelOf(req) ? { panel: panelOf(req) } : {}),
        // Day's tab (phase 6); anything else is the hour's.
        ...(q.get('tab') === 'morning' || q.get('tab') === 'evening' ? { tab: q.get('tab') } : {}),
      })
    if (route.kind === 'fragment') {
      try {
        const part = fragmentOf(await draw(), route.key)
        return part === null ? send(404, `no section ${route.key} on that page\n`, 'text/plain; charset=utf-8') : send(200, part)
      } catch (error) {
        return send(500, `render failed: ${error.message}\n`, 'text/plain; charset=utf-8')
      }
    }
    try {
      return send(200, await draw())
    } catch (error) {
      return send(500, `render failed: ${error.message}\n`, 'text/plain; charset=utf-8')
    }
  })
}

/**
 * A row's key, `<project>/<spec>`, as the hub's own links write it, or null.
 * Pure. Never a path: the redirect it goes into is always the hub's own `/`.
 */
function rowKey(v) {
  const s = typeof v === 'string' ? v : ''
  return s.length <= 300 && /^[^/\s]+\/[^/\s]+$/.test(s) ? s : null
}

/**
 * The next Needs you item a form named, on its action (`?next=<row>`) or as
 * a `next` field, or null: none named, not a row's key, or the row the form
 * was about. Pure.
 */
function nextOf(req, here, form = null) {
  const q = new URLSearchParams(String((req && req.url) || '').split('?')[1] || '')
  const next = rowKey(q.get('next')) || rowKey(form && form.get('next'))
  return next && next !== here ? next : null
}

/** Where a taken action goes when a next item was named: it, saying where from. Pure. */
const onTo = (next, from) => `/?row=${encodeURIComponent(next)}&from=${encodeURIComponent(from)}`

/**
 * The panel a request asks for (phase 5), from its query, or null:
 * `{ kind, spec?, to?, saved?, at? }`. `spec` is a row's key, `to` a
 * project's name, `saved` an idea's handle, `at` the view under a form's
 * panel. Each is dropped when it is not in its shape. Pure.
 */
function panelOf(req) {
  const q = new URLSearchParams(String((req && req.url) || '').split('?')[1] || '')
  const kind = q.get('panel')
  if (!PANELS.has(kind)) return null
  const to = q.get('to')
  const saved = q.get('saved')
  const at = q.get('at')
  return {
    kind,
    ...(rowKey(q.get('spec')) ? { spec: q.get('spec') } : {}),
    ...(typeof to === 'string' && /^[^/\s]{1,200}$/.test(to) ? { to } : {}),
    ...(saved && (saved === '1' || require('../host/verbs.js').IDEA.test(saved)) ? { saved } : {}),
    ...(at && VIEW_ROUTES.has(at) ? { at } : {}),
  }
}

/**
 * A write came from the hub's own page: its Origin (or, without one, its
 * Referer) names the host it was sent to. A request with neither is a script
 * or a tool, not a browser on another site, and is let through: the access
 * rule is what admits it either way.
 */
function sameOrigin(req) {
  const h = req.headers || {}
  const from = h.origin || h.referer
  if (!from || from === 'null') return !h.origin
  try {
    return new URL(from).host === h.host
  } catch {
    return false
  }
}

// A request body up to `limit` bytes, or null past it.
function readLimited(req, limit) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    let over = false
    req.on('data', (c) => {
      size += c.length
      if (size > limit) over = true
      else chunks.push(c)
    })
    req.on('end', () => resolve(over ? null : Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => resolve(null))
  })
}

function startHubServer(server, { port, host = '127.0.0.1' }) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve(server.address()))
  })
}

function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1'
}

/**
 * The best link for a phone: the tailnet HTTPS address, then the remote
 * tier, then the network tier. Null when only loopback is offered.
 */
function phoneLink(tiers) {
  for (const name of ['tailnet-https', 'remote', 'network']) {
    const t = (tiers || []).find((x) => x.tier === name)
    if (t && t.url) return t.url
  }
  return null
}

/** `{ url, svg }` for the panel, or null; a link too long to encode is null. */
async function phoneFor(getLink) {
  let url = null
  try {
    url = await getLink()
  } catch {
    return null
  }
  if (!url) return null
  try {
    const { encode, toSvg } = require('./qr.js')
    return { url, svg: toSvg(encode(url), { title: `QR code for ${url}` }) }
  } catch {
    return null
  }
}

/**
 * The phone link for the running hub, worked out in the server process and
 * kept for ten minutes: the names take DNS lookups, and the page must not
 * wait on them per request. One read at a time.
 */
function phoneLinkReader(settings, { ttlMs = 10 * 60_000, now = Date.now } = {}) {
  let at = 0
  let value = null
  let pending = null
  return () => {
    if (at && now() - at < ttlMs) return Promise.resolve(value)
    if (!pending) {
      pending = (async () => {
        try {
          const { offerableLanAddresses } = require('../cli.js')
          const { isTailnetAddress } = require('../env/review.js')
          const { machineNames } = require('./names.js')
          const addresses = offerableLanAddresses()
          const { serveStatus } = require('./tailnet.js')
          const [names, tailnetHttps] = await Promise.all([
            machineNames({ addresses, isTailnet: isTailnetAddress }),
            serveStatus(settings.tailnetPort).catch(() => null),
          ])
          return phoneLink(hubTiers({ settings, addresses, isTailnet: isTailnetAddress, names, tailnetHttps }))
        } catch {
          return null
        }
      })().then((v) => {
        value = v
        at = now()
        pending = null
        return v
      })
    }
    return pending
  }
}

/**
 * The three doors, in the review server's order and words: `local` the
 * loopback URL, `network` the LAN one, `remote` the tailnet one. PURE —
 * `addresses` is this machine's offerable addresses, best first, and
 * `isTailnet` says which of them is a tailnet address.
 *
 * A tier that is off keeps its line and says what turns it on, so a reader
 * never has to work out why a link is missing.
 */
function hubTiers({ settings, addresses = [], isTailnet = () => false, names = null, tailnetHttps = null }) {
  // Bare addresses (feat-hub-easy-access): no token, no code.
  const at = (address) => `http://${address}:${settings.port}/`
  // The tailnet HTTPS address (phase 4) leads, and only once `serveStatus`
  // has proven it on: its `url` is `https://<name>[:port]/`. It works with
  // the hub on loopback too, since the tailnet door is loopback by design.
  const tiers = []
  if (tailnetHttps && tailnetHttps.state === 'on' && tailnetHttps.url) {
    tiers.push({ tier: 'tailnet-https', url: tailnetHttps.url, label: 'tailnet HTTPS' })
  }
  tiers.push({ tier: 'local', url: at('127.0.0.1') })
  if (isLoopbackHost(settings.host)) {
    const on = 'skitterspec hub start --host 0.0.0.0'
    tiers.push({ tier: 'network', url: null, note: `off — ${on} turns it on` })
    tiers.push({ tier: 'remote', url: null, note: `off — ${on} turns it on` })
    return tiers
  }
  const lan = addresses.filter((a) => !isTailnet(a))
  const tailnet = addresses.filter((a) => isTailnet(a))
  // Names (feat-hub-address). The tailnet name LEADS its tier: the Tailscale
  // app resolves it on every phone, and it survives a new address.
  // The `.local` name only FOLLOWS the network IP, as an alternate. Proven on
  // this machine is not resolvable on the phone: Chrome on Android answers
  // NXDOMAIN for `.local` (DNS_PROBE_FINISHED_NXDOMAIN, seen 2026-12-09 with
  // Private DNS on), so a `.local` link first would be a dead link first for
  // every Android reader.
  const lanName = names && names.lan
  const tailName = names && names.tailnet
  if (!lan.length) tiers.push({ tier: 'network', url: null, note: 'no network address on this machine' })
  else if (lanName) tiers.push({ tier: 'network', url: at(lan[0]), alternates: [{ url: at(lanName), label: 'Apple devices' }] })
  else tiers.push({ tier: 'network', url: at(lan[0]) })
  if (!tailnet.length) tiers.push({ tier: 'remote', url: null, note: 'no tailnet address on this machine' })
  else if (tailName) tiers.push({ tier: 'remote', url: at(tailName), label: 'tailnet', alternates: [{ url: at(tailnet[0]), label: 'tailnet' }] })
  else tiers.push({ tier: 'remote', url: at(tailnet[0]), label: 'tailnet' })
  return tiers
}

/**
 * The real page, from the engine's own answers, run from `cwd`.
 *
 * NOT READ PER REQUEST, and that is a measured retreat from the plan. The
 * board takes tens of seconds across several projects and the day takes
 * minutes, so each is kept in memory and served at once: the board is re-read
 * when it is 20 seconds old, the day when it is ten minutes old, in the
 * background, and the page says when what it shows was read. Nothing is
 * written to disk, so a restart starts clean.
 *
 * The links are NOT cached: which review servers are up is read on every
 * request, because a link that was right a minute ago is the one thing here
 * that fails loudly when it is stale.
 */
function hubRenderer({ cwd, run = null, boardTtlMs = 20_000, boardGraceMs = 3_000, dayTtlMs = 10 * 60_000, dayGraceMs = 2_000, cssHref = './_hub.css', jsHref = hubJs().href, stateDir = null, phoneLink = null } = {}) {
  const { runCli, readBoard, readTodo, readTada, reviewServerFor, buildModel, cached } = require('./data.js')
  const { createForwarder, createVerdictSender, createAnswerSender } = require('./forward.js')
  const { readChecks, writeCheck } = require('./state.js')
  const { renderHubPage } = require('./page.js')
  const exec = run || ((args, opts) => runCli(args, { cwd, ...opts }))
  const board = cached(() => readBoard(exec), { ttlMs: boardTtlMs, stale: true })
  // A project's ideas (feat-hub-followups phase 5), kept for five minutes:
  // a tracker-kept list is a network read.
  const ideaReads = new Map()
  const ideasOf = (repo) => {
    if (!ideaReads.has(repo)) ideaReads.set(repo, cached(() => exec(['idea', 'list', '--json'], { cwd: repo }), { ttlMs: 5 * 60_000, stale: true }))
    return ideaReads.get(repo).get()
  }
  // DAY'S TWO HALVES (feat-hub-control-surface phase 6): the to-do for
  // Morning and the ta-da list for Evening, each read only when its tab is
  // drawn, kept for ten minutes and served stale while a new read runs. The
  // first read can take minutes, so a page waits `dayGraceMs` for it and no
  // longer: past that it says the read is under way, and the next page has it.
  const dayReads = { todo: cached(() => readTodo(exec), { ttlMs: dayTtlMs, stale: true }), tada: cached(() => readTada(exec), { ttlMs: dayTtlMs, stale: true }) }
  const dayOf = (which) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ pending: true }), dayGraceMs)
      if (timer.unref) timer.unref()
      const done = (x) => {
        clearTimeout(timer)
        resolve(x)
      }
      dayReads[which].get().then(
        (read) => {
          const v = read && read.value
          if (v && v.ok) return done({ ok: true, data: v.data, at: new Date(read.at).toISOString(), refreshing: Boolean(read.refreshing) })
          return done({ ok: false, reason: (v && v.reason) || 'it could not be read', at: new Date(read.at).toISOString() })
        },
        (error) => done({ ok: false, reason: error.message }),
      )
    })
  const epicReads = new Map()
  const epicOf = (repo, epic) => {
    const k = `${repo}\u0000${epic}`
    if (!epicReads.has(k)) epicReads.set(k, cached(() => exec(['epic', 'status', epic, '--json'], { cwd: repo }), { ttlMs: 5 * 60_000, stale: true }))
    return epicReads.get(k).get()
  }
  // The model every place is drawn from, with what each request joins to it.
  // Split out of `render` so the relay client (feat-hosted-hub-relay-reach-the)
  // sends exactly what the page draws, never a second reading of it.
  // `drive` is a page drawn for a reader: the relay's model offers no form.
  const modelFor = async ({ host = '127.0.0.1', drive = false, read = null } = {}) => {
    const b = read || (await board.get())
    const checks = stateDir ? readChecks(stateDir) : null
    const model = buildModel({ board: b.value, serverFor: reviewServerFor, host, now: new Date(b.at), checks, today: require('./state.js').localDate() })
    // The heartbeats are read on every request, never cached: they are a
    // folder of small files, and an age is the one thing a stale read gets
    // wrong (feat-agent-names).
    const { readBeats, joinAgents, proofFor, splitRunning } = require('./agents.js')
    const names = stateDir ? require('../host/roster.js').namesOf(stateDir) : null
    joinAgents(model, stateDir ? readBeats(stateDir) : null, new Date(), { proof: proofFor(stateDir), names })
    // Context and the plan's limits (feat-hub-context-usage), read each
    // request for the same reason: an age is what a stale read gets wrong.
    const { readUsage, joinUsage } = require('./usage.js')
    joinUsage(model, stateDir ? readUsage(stateDir) : null, new Date())
    // The last canary (feat-run-canary phase 3), read each request: its age.
    model.canary = stateDir ? require('./canary.js').canaryView(stateDir) : null
    // This machine, as the strip names it (feat-hub-control-surface phase 1),
    // read and never minted: the beat hook mints it.
    model.machine = thisMachine(stateDir)
    // A Steps row's open manual steps, read from its worktree each request,
    // so a step ticked a moment ago is gone (feat-manual-steps-inline).
    const { stepsForRow, stepGuideForRow } = require('../env/manual.js')
    for (const r of Object.values(model.groups || {}).flat()) r.manual = stepsForRow(r)
    // And, where its page is served, each step's scripts, what it wants back
    // and the presses already recorded, for Needs you to draw one at a time
    // (feat-hub-control-surface phase 2). Only a served page has a step route.
    for (const r of model.groups.needsYou || []) if (r.manual && r.served) r.stepGuide = stepGuideForRow(r)
    // Hosted sessions (feat-hub-hosted-agents phase 4): each row's session, read
    // from its project's host record every request. The forms post to
    // `_drive/<project>`; whoever sees the page is in (feat-hub-easy-access).
    const { sessionsFor } = require('../host/drive.js')
    const hosted = new Map()
    for (const r of Object.values(model.groups || {}).flat()) {
      if (!r.repo) continue
      if (!hosted.has(r.repo)) hosted.set(r.repo, sessionsFor(r.repo))
      r.hosted = hosted.get(r.repo).sessions[r.spec] || null
      r.drive = drive ? { action: `/_drive/${encodeURIComponent(r.project)}` } : null
    }
    // Each project's runner as the rail draws it (feat-hub-control-surface
    // phase 2): whether its host runs, the slots it allows, and its sessions.
    model.hosts = {}
    for (const p of model.projects || []) {
      if (!p.repo) continue
      if (!hosted.has(p.repo)) hosted.set(p.repo, sessionsFor(p.repo))
      const h = hosted.get(p.repo)
      model.hosts[p.name] = { running: h.running, maxSessions: h.maxSessions === undefined ? null : h.maxSessions, sessions: h.sessions }
    }
    // Running means proven running (feat-agent-liveness phase 3): the rest of
    // the board's running rows are in progress with no live agent on them.
    splitRunning(model)
    // What each spec in flight can be told (feat-hub-control-surface phase 3):
    // its hold, its run's mode and compactions, and the run controls its
    // thread offers, read as the agent page reads them.
    joinRunState(model)
    // Who may be assigned what (feat-hub-assign), read each request: the
    // pending records and the waits are ages too.
    require('./assign.js').joinAssign(model, { stateDir, waitArmed: waitArmedFor(stateDir), action: (project) => `/${ASSIGN_ROUTE}/${encodeURIComponent(project)}` })
    // What a verdict pressed here became (feat-hub-verdicts, decision 5).
    for (const r of Object.values(model.groups || {}).flat()) {
      r.sent = sentFor(`${r.project}/${r.spec}`)
      // One press id per render, so a double click on the same form is one
      // pass to the project (its pending store answers a repeat with the
      // first delivery), while a later render is a new press.
      if (r.verdicts && r.verdicts.length) r.pressId = `hub-${require('node:crypto').randomBytes(8).toString('hex')}`
    }
    return model
  }
  // THE FIRST READ AFTER A RESTART (phase 7): the board is one read of every
  // project and can take a minute, so a page waits `boardGraceMs` for it and
  // no longer. Past that it is drawn as reading, nothing counted, and once
  // the read is in the live pages are told, so its rows arrive by themselves.
  let told = false
  const boardOrPending = () =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), boardGraceMs)
      if (timer.unref) timer.unref()
      board.get().then(
        (b) => {
          clearTimeout(timer)
          resolve(b)
        },
        () => {
          clearTimeout(timer)
          resolve(null)
        },
      )
    }).then((b) => {
      if (b) return b
      if (!told) {
        told = true
        board.get().then(() => render.onBoard && render.onBoard(), () => {})
      }
      return { value: { ok: false, reason: 'the first read since the hub started is under way' }, at: Date.now(), refreshing: false, pending: true }
    })
  const render = async ({ host = '127.0.0.1', view = null, row = null, project = null, flow = false, from = null, step = null, only = null, started = false, sentMessage = false, panel = null, tab = null } = {}) => {
    // The QR panel, on this machine's own screen only (feat-hub-address).
    const phone = phoneLink && isLoopbackHost(host) ? await phoneFor(phoneLink) : null
    const b = await boardOrPending()
    const model = await modelFor({ host, drive: true, read: b })
    if (b.pending) {
      model.pending = true
      // The projects being read, where this machine's registry names them.
      model.reading = readingProjects()
    }
    // SYSTEM (phase 7): what only System draws, read for it alone.
    if (require('./page.js').viewOf({ view, only, row }, model) === 'system') model.system = systemFacts({ stateDir, canary: render.canary || null })
    // EVERY PROJECT'S IDEAS (feat-hub-agents-home), each in its own section,
    // read in parallel from its own checkout and kept for five minutes. One
    // that cannot be read says so in its section, never "none".
    model.ideas = {}
    model.ideaDrive = {}
    await Promise.all(
      model.projects.map(async (p) => {
        if (!p.repo) return
        try {
          const read = await ideasOf(p.repo)
          const v = read && read.value
          const list = v && v.ok && v.data && Array.isArray(v.data.ideas) ? v.data.ideas : null
          model.ideas[p.name] = list ? { ideas: list } : { why: (v && v.reason) || 'the ideas could not be read' }
        } catch (error) {
          model.ideas[p.name] = { why: error.message }
        }
        model.ideaDrive[p.name] = `/_drive/${encodeURIComponent(p.name)}`
      }),
    )
    // ONE SPEC'S PAGE (feat-hub-control-surface phase 4): what the board does
    // not carry, read from the spec's own files for the one row drawn, and
    // the messages sent to the agent on it.
    if (row && require('./page.js').viewOf({ view, only, row }, model) === 'spec') {
      const r = Object.values(model.groups || {}).flat().find((x) => x && `${x.project}/${x.spec}` === row)
      if (r) {
        r.detail = require('./specread.js').readSpecDetail(r)
        r.inbox = r.agent && r.agent.session && stateDir ? require('./inbox.js').listMessages(stateDir, r.agent.session) : null
      }
    }
    // EACH EPIC ON WAITING (feat-hub-control-surface phase 5): the epics the
    // board names (an `epic-` spec), each read with `epic status --json` from
    // its own project and kept for five minutes, as ideas are. Read only for
    // Waiting, the one view that draws them.
    if (require('./page.js').viewOf({ view, only, row }, model) === 'waiting') {
      model.epics = {}
      const named = Object.values(model.groups || {}).flat().filter((r) => r && r.repo && /^epic-/.test(r.spec))
      await Promise.all(
        named.map(async (r) => {
          const at = (model.epics[r.project] = model.epics[r.project] || {})
          try {
            const read = await epicOf(r.repo, r.spec)
            const v = read && read.value
            at[r.spec] = v && v.ok && v.data && Array.isArray(v.data.members) ? v.data : { why: (v && v.reason) || 'its status could not be read' }
          } catch (error) {
            at[r.spec] = { why: error.message }
          }
        }),
      )
    }
    // DAY (phase 6): only the half its tab draws is read.
    if (require('./page.js').viewOf({ view, only, row }, model) === 'day') {
      const which = require('./views/day.js').tabOf(tab, new Date()) === 'evening' ? 'tada' : 'todo'
      model.day = { [which]: await dayOf(which) }
    }
    return renderHubPage(model, { view, row, project, flow, from, step, only, refreshing: b.refreshing, cssHref, jsHref, started, phone, sentMessage, panel, tab })
  }
  // What the relay client sends: the model as a loopback reader would see it.
  render.model = () => modelFor()
  // The projects a first read is reading: the registry's, by folder name.
  // A registry that cannot be read names none, and the page lists none.
  const readingProjects = () => {
    if (!stateDir) return null
    try {
      return require('../projects.js').list().map((repo) => path.basename(repo))
    } catch {
      return null
    }
  }
  render.warm = () => {
    board.warm()
  }
  // A host said a spec's needs or folders changed (feat-hub-live-updates):
  // read the board again in the background, and say so once it is in, so the
  // pages re-draw from it. A change during a read asks for one more after it,
  // so the last change is never older than the read that shows it.
  let reading = false
  let again = false
  render.hostChanged = (type) => {
    if (type !== 'needs' && type !== 'specs') return
    if (reading) {
      again = true
      return
    }
    reading = true
    Promise.resolve(board.warm()).then(() => {
      reading = false
      if (render.onBoard) render.onBoard()
      if (again) {
        again = false
        render.hostChanged(type)
      }
    })
  }
  // The project's checkout, from the board the page is drawn from: a project
  // the board does not name is not one the hub forwards to.
  const repoOf = async (project) => {
    const b = await board.get()
    const groups = (b.value && b.value.ok && b.value.data && b.value.data.groups) || {}
    const row = Object.values(groups).flat().find((r) => r && r.project === project && r.repo)
    return row ? row.repo : null
  }
  render.forward = createForwarder({ repoOf, serverFor: reviewServerFor })
  render.drive = require('../host/drive.js').createDriver({ repoOf })
  // A new idea (phase 5): through the project's host, then its list is read
  // again on the next page, so the idea just saved is on it.
  render.idea = async ({ project, text }) => {
    const out = await render.drive.idea({ project, text })
    if (out.ok) {
      const repo = await repoOf(project)
      if (repo) ideaReads.delete(repo)
    }
    return out
  }
  // Assignments (feat-hub-assign), judged against a model read fresh for the
  // request, never a cached one: an idle agent is a matter of seconds.
  render.assignment = {
    assign: async ({ project, spec, name, from }) => {
      const model = await modelFor()
      const out = require('./assign.js').assign(stateDir, model, { project, spec, name, from, waitArmed: waitArmedFor(stateDir) })
      if (out.ok && board.invalidate) board.invalidate()
      return out
    },
    unassign: async ({ project, name, from }) => {
      const model = await modelFor()
      return require('./assign.js').unassign(stateDir, model, { project, name, from })
    },
  }
  render.agent = agentPages({ board, buildModel, reviewServerFor, forward: render.forward, repoOf, exec, stateDir, modelOf: (host) => modelFor({ host, drive: true }), cssHref, jsHref })
  // A verdict pressed on a row: checked against the board's row, sent through
  // the forwarder, and its outcome kept IN MEMORY for the row to show. It is
  // a receipt, not state: the project's pending store is the record, and a
  // hub restart forgets only the line that said so.
  const rowOf = async (project, spec) => {
    const b = await board.get()
    const groups = (b.value && b.value.ok && b.value.data && b.value.data.groups) || {}
    return Object.values(groups).flat().find((r) => r && r.project === project && r.spec === spec) || null
  }
  const sendVerdict = createVerdictSender({ repoOf, serverFor: reviewServerFor, forward: render.forward, rowOf })
  const sent = new Map()
  const SENT_TTL_MS = 15 * 60_000
  const sentFor = (key) => {
    const s = sent.get(key)
    if (!s) return null
    if (Date.now() - s.atMs > SENT_TTL_MS) {
      sent.delete(key)
      return null
    }
    return s
  }
  render.verdict = async ({ project, spec, verdict, passId, phase = null }) => {
    const out = await sendVerdict({ project, spec, verdict, passId, phase })
    if (out.status !== 404) sent.set(`${project}/${spec}`, { ...out, verdict, at: new Date().toISOString(), atMs: Date.now() })
    // The row moves once the board is read again: read it on the next
    // request, so the page this redirects to is not the one it left.
    if (out.ok && board.invalidate) board.invalidate()
    return out
  }
  const sendAnswer = createAnswerSender({ repoOf, serverFor: reviewServerFor, forward: render.forward, rowOf })
  render.answer = async ({ project, spec, id, option, text }) => {
    const key = `${project}/${spec}`
    const before = sentFor(key)
    const out = await sendAnswer({ project, spec, id, option, text })
    if (out.status !== 404) {
      // The receipt names what was chosen, in the question's own words.
      const row = await rowOf(project, spec)
      const q = row && Array.isArray(row.questions) ? row.questions.find((x) => x && x.id === id) : null
      const chosen = q && option ? (q.options || []).find((o) => o.value === option) : null
      const answer = { id, label: chosen ? chosen.label : option || null, typed: Boolean(text && String(text).trim()) }
      // A REPEAT NEVER UNDOES THE ANSWER IT REPEATS (bug-hub-answer-taps). A
      // tap that showed nothing gets tapped again, and the project refuses
      // the second; storing that refusal over the first tap's receipt told
      // the reader their answer failed. The success stands, marked as
      // repeated, with what the later tap chose. With no success held (a
      // restarted hub), the refusal is shown as before: nothing here can
      // tell which answer stood.
      if (!out.ok && before && before.ok && before.answer && before.answer.id === id) sent.set(key, { ...before, repeated: answer })
      else sent.set(key, { ...out, answer, at: new Date().toISOString(), atMs: Date.now() })
    }
    if (out.ok && board.invalidate) board.invalidate()
    return out
  }
  // A Check's answer: only for a spec the board names, and only while it is a
  // Check — an answer to anything else would be kept and never shown.
  render.check = async ({ project, spec, answer, until }) => {
    if (!stateDir) return { ok: false, status: 404, why: 'this hub keeps no state' }
    const b = await board.get()
    const groups = (b.value && b.value.ok && b.value.data && b.value.data.groups) || {}
    const row = Object.values(groups).flat().find((r) => r && r.project === project && r.spec === spec)
    if (!row) return { ok: false, status: 404, why: `${project}/${spec} is not on the board` }
    const isCheck = row.type === 'check' || row.verb === 'due' || row.verb === 'ask'
    if (!isCheck && answer !== 'undo') return { ok: false, status: 409, why: `${spec} is not waiting on a check` }
    return writeCheck(stateDir, `${project}/${spec}`, { answer, until })
  }
  return render
}

/**
 * Each spec in flight, and each hosted run that stopped early, gains `run`:
 * `{ held, auto, paused, working, controls, compactions }` (feat-hub-control-
 * surface phase 3). The controls are the thread's own (`controls.controlsFor`),
 * so Running offers exactly what the spec's reply box would. `compactions` is
 * the count in the run's current phase, or null with no run record. A read
 * that fails leaves `run` off the row: Running then offers no control and
 * claims no hold, never a wrong one. Mutates `model`; never throws.
 */
function joinRunState(model, { stateFor = null } = {}) {
  const read =
    stateFor ||
    ((r) => {
      const { controlStateFor } = require('../env/serve.js')
      return controlStateFor(r.repo, null, { folder: r.spec, path: null }, { agent: r.agent || null })
    })
  const { controlsFor } = require('../env/controls.js')
  const { currentPhase } = require('../env/run.js')
  const groups = model.groups || {}
  const stopped = (r) => Boolean(r.hosted && (r.hosted.state === 'stalled' || r.hosted.state === 'failed' || r.hosted.state === 'interrupted' || r.hosted.state === 'stopped'))
  const rows = [...(groups.running || []), ...(groups.inProgress || []), ...(groups.needsYou || []).filter(stopped)]
  for (const r of rows) {
    if (!r || !r.repo || !r.spec) continue
    try {
      const got = read(r)
      if (!got || !got.state) continue
      const rec = got.run && typeof got.run === 'object' ? got.run : null
      const list = rec && Array.isArray(rec.compactions) ? rec.compactions : null
      const at = rec ? currentPhase(rec) : null
      r.run = {
        held: Boolean(got.state.held),
        auto: Boolean(got.state.auto),
        paused: Boolean(got.state.paused),
        working: Boolean(got.state.working),
        controls: controlsFor(got.state),
        compactions: list ? list.filter((c) => c && c.phase === at).length : null,
      }
    } catch {
      /* cannot tell: no run state, so no control */
    }
  }
  return model
}

/**
 * The agent page's two halves (feat-agent-feed): `page` draws one agent from
 * the board, its heartbeat and its spec's needs; `send` forwards an answer
 * to one of those needs and keeps what came back for the page to say, once.
 * The receipt is held IN MEMORY for a few minutes: the project's store is the
 * record, and a restart forgets only the line that said so.
 */
function agentPages({ board, buildModel, reviewServerFor, forward, repoOf, exec, stateDir, readNeeds = null, modelOf = null, cssHref = './_hub.css', jsHref = './_hub.js' }) {
  const ap = require('./agentpage.js')
  const needsOf = readNeeds || ap.createNeedsReader({ exec })
  const sendNeed = ap.createNeedSender({ repoOf, serverFor: reviewServerFor, forward })
  const receipts = new Map()
  const RECEIPT_MS = 5 * 60_000
  const modelFor = async (host) => {
    const b = await board.get()
    const model = buildModel({ board: b.value, serverFor: reviewServerFor, host, now: new Date(b.at), checks: null, today: require('./state.js').localDate() })
    const { readBeats, joinAgents, proofFor } = require('./agents.js')
    joinAgents(model, stateDir ? readBeats(stateDir) : null, new Date(), { proof: proofFor(stateDir) })
    const { readUsage, joinUsage } = require('./usage.js')
    joinUsage(model, stateDir ? readUsage(stateDir) : null, new Date())
    // Each agent's pending assignment (feat-hub-assign), for its page to say.
    require('./assign.js').joinAssign(model, { stateDir })
    return model
  }
  const page = async ({ project, name, host = '127.0.0.1', sent = false, sentMessage = false, unassigned = false }) => {
    // THE AGENT IS DRAWN ON RUNNING (feat-hub-control-surface phase 3): the
    // whole model, as Running reads it, when the renderer gives one; else
    // the agent's own read, and Running beside it says only what that holds.
    const model = modelOf ? await modelOf(host) : await modelFor(host)
    const agent = ap.findAgent(model, project, name)
    const row = agent && agent.row
    let needs = null
    if (agent && agent.state !== 'gone' && agent.spec) {
      needs = row && row.repo ? await needsOf({ repo: row.repo, spec: agent.spec }) : { ok: false, why: `${agent.spec} is not on the board, so its project cannot be asked` }
    }
    // Every link and form is relative to the hub's root: the page carries
    // `<base href="/">`, as every view does.
    const base = './'
    const self = `./${AGENT_ROUTE}/${encodeURIComponent(project)}/${encodeURIComponent(name)}`
    const specPlain = agent && agent.spec ? `${base}p/${encodeURIComponent(project)}/${encodeURIComponent(agent.spec)}` : null
    const specHref = specPlain
    const key = `${project}/${name}`
    const r = receipts.get(key)
    const receipt = sent && r && Date.now() - r.atMs < RECEIPT_MS ? r : null
    if (receipt) receipts.delete(key)
    return ap.renderAgentPage({
      project,
      name,
      agent,
      needs,
      phase: ap.phaseOf(row, needs),
      specHref,
      diffHref: specPlain ? `${specPlain}?tab=review` : null,
      threadHref: specPlain ? `${specPlain}?tab=turn` : null,
      action: self,
      receipt,
      passId: `hub-${require('node:crypto').randomBytes(8).toString('hex')}`,
      hubHref: base,
      // The messages sent to this session (feat-agent-inbox phase 3).
      messages: agent && stateDir ? require('./inbox.js').listMessages(stateDir, agent.session) : [],
      messageAction: `${self}/${MESSAGE_ROUTE}`,
      sentMessage,
      // THE RUN CONTROLS (feat-hub-run-controls), as the spec's thread offers
      // them, posted through the proxy to its control route.
      controls: agent && agent.state !== 'gone' && agent.spec && row && row.repo ? controlsOnAgent(row.repo, agent) : [],
      controlAction: specPlain ? `${specPlain}/control` : '',
      // Release it from its spec (feat-hub-assign): only for a live agent
      // that is bound or being assigned.
      unassignAction: agent && agent.state !== 'gone' && (agent.bound || agent.assignment) ? `${self}/${UNASSIGN_ROUTE}` : '',
      unassigned,
      model,
      cssHref,
      jsHref,
    })
  }
  // Never throws: a cannot-tell offers no control.
  const controlsOnAgent = (repo, agent) => {
    try {
      const { controlStateFor } = require('../env/serve.js')
      return require('../env/controls.js').controlsFor(controlStateFor(repo, null, { folder: agent.spec, path: null }, { agent }).state)
    } catch {
      return []
    }
  }
  const send = async ({ project, name, form }) => {
    const model = await modelFor('127.0.0.1')
    const agent = ap.findAgent(model, project, name)
    const out = !agent || !agent.spec ? { ok: false, why: `${name} is not on a spec in ${project}, so there is nothing to answer` } : await sendNeed({ project, spec: agent.spec, form })
    receipts.set(`${project}/${name}`, { ...out, atMs: Date.now() })
    // THE BOARD IS NOT THROWN AWAY HERE (phase 3). This page reads it only to
    // find the agent's project, which an answer does not change, and a fresh
    // read across every project is what held the reload for tens of seconds.
    // The needs, which an answer does change, are read afresh on every load.
    return out
  }
  // A message for the agent (feat-agent-inbox): queued in its session's inbox
  // on this machine, refused for an agent the hub cannot find or calls gone.
  const message = async ({ project, name, text, from = null }) => {
    const model = await modelFor('127.0.0.1')
    const agent = ap.findAgent(model, project, name)
    if (!agent) return { ok: false, status: 404, why: `no agent called ${name} in ${project}` }
    if (agent.state === 'gone') return { ok: false, status: 409, why: `${name} is gone — start it again before sending it a message` }
    const out = require('./inbox.js').queueMessage(stateDir, { session: agent.session, text, from, name, project })
    return out.ok ? { ok: true, message: out.message } : { ok: false, status: 400, why: out.why }
  }
  return { page, send, message }
}

/**
 * This machine's `{ id, label }` from `machine.json`, else its short host
 * name with no id. Never throws, never writes.
 */
function thisMachine(stateDir) {
  const { MACHINE_FILE } = require('../../assets/hooks/agent-beat.cjs')
  const short = String(os.hostname() || '').split('.')[0].trim() || null
  if (stateDir) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(stateDir, MACHINE_FILE), 'utf8'))
      if (m && typeof m.id === 'string' && m.id) return { id: m.id, label: (typeof m.label === 'string' && m.label.trim()) || short }
    } catch {
      // no record yet, or one that cannot be read: named by host alone
    }
  }
  return { id: null, label: short }
}

/** Is an `agent wait` armed for a session on this machine? Never throws. */
function waitArmedFor(stateDir) {
  return (session) => {
    if (!stateDir) return false
    try {
      return Boolean(require('../agentwait.js').armedWait(stateDir, session))
    } catch {
      return false
    }
  }
}

/** The tiers as the lines the CLI prints. */
// Alternates print as indented `also:` lines under their tier, as the review
// server's do.
function formatTiers(tiers) {
  const width = Math.max(9, ...tiers.map((t) => t.tier.length + 2))
  return tiers.flatMap((t) => [
    `  ${(t.tier + ':').padEnd(width)}${t.url ? t.url + (t.label ? ` (${t.label})` : '') : t.note}`,
    ...(t.alternates || []).map((a) => `    also:  ${a.url}${a.label ? ` (${a.label})` : ''}`),
  ])
}

// Entry point: run detached by the CLI with the state directory as its one
// argument. The settings are read here, at start, so a port change is a
// rewrite of the file followed by a restart.
if (require.main === module) {
  const stateDir = process.argv[2]
  if (!stateDir) {
    process.stderr.write('hub: usage: node server.js <stateDir>\n')
    process.exit(1)
  }
  const read = readHubSettings(stateDir)
  if (!read.settings) {
    process.stderr.write(`hub: ${read.file} ${read.corrupt ? `cannot be read (${read.why})` : 'is missing'}\n`)
    process.exit(1)
  }
  // Which copy of skitterspec this hub runs (feat-one-command-up), for
  // `hub status` to name, and to flag once that copy is deleted or replaced.
  try {
    const { engineOf } = require('../engine-line.js')
    fs.writeFileSync(path.join(stateDir, ENGINE_FILE), `${JSON.stringify({ pid: process.pid, script: __filename, ...engineOf(__filename) }, null, 2)}\n`)
  } catch {
    // A status without its engine line costs nothing but that line.
  }
  // SKITTERSPEC_HUB_NO_READS is for the test suite: a daemon started by a test
  // must not spend four minutes reading the developer's real projects, nor
  // leave those reads running after the test stops it.
  const quiet = Boolean(process.env.SKITTERSPEC_HUB_NO_READS)
  const sheet = hubCss()
  const render = quiet ? renderPlaceholder : hubRenderer({ cwd: stateDir, cssHref: sheet.href, stateDir, phoneLink: phoneLinkReader(read.settings) })
  // The event fan-out holds no stream until a browser connects, so a quiet
  // (test) hub gets one too: with no host running, it sends nothing.
  const events = require('./events.js').createEventHub({ onEvent: (type) => render.hostChanged && render.hostChanged(type) })
  // The relay (feat-hosted-hub-relay-reach-the): outbound only, started when
  // relay.json names a URL and its secret's variable is set. It pushes on the
  // same board change the browsers hear about, and on its own heartbeat.
  const relay = quiet || !render.model
    ? { client: null }
    : require('./relay-client.js').startRelayClient({
        stateDir,
        getModel: render.model,
        log: (line) => process.stderr.write(`hub: ${line}\n`),
        // A press queued on the relay (phase 3), sent exactly as a press on
        // this hub's own page is: the same senders, the same receipts.
        deliver: (w) => {
          const p = w.payload || {}
          if (w.kind === 'verdict') return render.verdict({ project: w.project, spec: w.spec, verdict: p.verdict, passId: w.passId || null, phase: Number.isInteger(w.phase) ? w.phase : null })
          if (w.kind === 'answer') return render.answer({ project: w.project, spec: w.spec, id: p.id, option: p.option || null, text: p.text })
          return { ok: false, kind: 'refused', why: `the hub does not know a ${w.kind} write` }
        },
      })
  // Pairing a device with the relay from this hub's page (phase 3).
  render.relayPair = relay.client ? () => relay.client.pair() : null
  // The canary on a schedule (feat-run-canary phase 3): only where a project
  // sets `hub.canary.every`, re-read every tick so a config change needs no
  // restart, one run at a time, as its own process from this hub's engine.
  if (!quiet) {
    const hc = require('./canary.js')
    const engine = path.join(__dirname, '..', '..', 'bin', 'skitterspec.js')
    const scheduler = hc.createCanaryScheduler({
      every: () => hc.canaryEvery(require('../projects.js').list()),
      last: () => hc.canaryView(stateDir),
      run: () => hc.spawnCanary(engine, { env: { ...process.env, SKITTERSPEC_HUB_DIR: stateDir } }),
      log: (line) => process.stderr.write(`hub: ${line}\n`),
    })
    setInterval(() => scheduler.tick(), 60_000).unref()
    // System's Run again (phase 7) starts this same runner.
    render.canary = scheduler
  }
  if (relay.client) events.retain()
  if (render.hostChanged) {
    render.onBoard = () => {
      events.notify('board', { at: new Date().toISOString() })
      if (relay.client) relay.client.changed()
    }
  }
  const server = createHubServer({ render, css: sheet.text, pairsDir: stateDir, events })
  // The tailnet door (decision 10): the same hub, on loopback only, for
  // `tailscale serve` to proxy to. Everything on it is another device.
  const tailnetDoor = createHubServer({ render, css: sheet.text, pairsDir: stateDir, events, door: 'tailnet' })
  // Start both reads now, so the first page opened is not the one that waits.
  if (!quiet) render.warm()
  startHubServer(server, { port: read.settings.port, host: read.settings.host }).then(
    () => {},
    (err) => {
      process.stderr.write(`hub: ${err.message}\n`)
      process.exit(1)
    },
  )
  // A door that cannot bind costs the tailnet HTTPS link, not the hub, so it
  // is logged to hub.log and the hub carries on. WHAT WOULD FOOL `hub tailnet
  // status`: it reads Tailscale's config, not this listener, so a door that
  // failed to bind still reads as on; the log line is where that shows.
  startHubServer(tailnetDoor, { port: read.settings.tailnetPort, host: '127.0.0.1' }).then(
    () => {},
    (err) => process.stderr.write(`hub: the tailnet door on 127.0.0.1:${read.settings.tailnetPort} is not open (${err.message})\n`),
  )
  const shutdown = () => {
    if (relay.client) relay.client.stop()
    events.close()
    tailnetDoor.close()
    server.close(() => process.exit(0))
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

/**
 * What System draws that no other view does (phase 7), each read where it
 * lives, each absent where its source is:
 *
 *   schedule      the interval the canary runs at, from the hub's scheduler
 *   canRun        a Run again button is offered: the hub has its runner
 *   canaryRunning a run is under way
 *   history       the kept results, newest first
 *   access        whether a LAN password is set
 *   relay         relay.json, and the status its client last wrote
 */
function systemFacts({ stateDir = null, canary = null, fsImpl = fs } = {}) {
  const out = {}
  if (canary) {
    let everyMs = null
    try {
      everyMs = canary.every ? canary.every() : null
    } catch {
      everyMs = null
    }
    out.schedule = { everyMs }
    out.canRun = Boolean(everyMs && canary.runNow)
    out.canaryRunning = Boolean(canary.running && canary.running())
  }
  if (!stateDir) return out
  out.history = require('./canary.js').canaryHistory(stateDir)
  try {
    out.access = { password: require('./access.js').readPassword(stateDir, { fsImpl }) !== null }
  } catch {
    // Cannot tell: the row is left out rather than said either way.
  }
  const cfg = require('./relay-config.js').readRelayConfig(stateDir, { fsImpl })
  const st = require('./relay-client.js').readRelayStatus(stateDir, { fsImpl })
  out.relay = cfg.corrupt ? { corrupt: true, why: `relay.json cannot be read (${cfg.why})` } : { url: cfg.config ? cfg.config.url : null, status: st.status || null }
  return out
}

/**
 * The running hub's engine line, or null: read from what it recorded at
 * start, only when that record is for the pid running now.
 */
function hubEngineLine(stateDir, pid, { current = __filename, commandOf = commandLineOf } = {}) {
  if (!pid) return null
  const { engineLine } = require('../engine-line.js')
  let rec = null
  try {
    rec = JSON.parse(fs.readFileSync(path.join(stateDir, ENGINE_FILE), 'utf-8'))
  } catch {
    rec = null
  }
  if (rec && rec.pid === pid) return engineLine({ script: rec.script, current, root: rec.root || null, version: rec.version || null })
  // A HUB STARTED BEFORE THE RECORD EXISTED says where it runs only in its
  // own command line. Read from there where the platform can say; anything
  // it cannot is cannot-tell, and says nothing.
  const cmd = commandOf(pid)
  const m = cmd ? /(\S*[\\/]src[\\/]hub[\\/]server\.js)/.exec(cmd) : null
  return m ? engineLine({ script: m[1], current }) : null
}

/** A process's command line, or null where it cannot be read (Windows, a gone pid). */
function commandLineOf(pid) {
  if (process.platform === 'win32') return null
  try {
    return require('node:child_process').execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim() || null
  } catch {
    return null
  }
}

module.exports = {
  systemFacts,
  CANARY_ROUTE,
  hubEngineLine,
  ENGINE_FILE,
  DEFAULT_PORT,
  DEFAULT_HOST,
  SETTINGS_FILE,
  hubStateDir,
  readHubSettings,
  ensureHubSettings,
  routeFor,
  fragmentOf,
  EVENTS_ROUTE,
  FRAGMENT_ROUTE,
  AGENT_ROUTE,
  agentPages,
  joinRunState,
  tailnetPortFor,
  TAILNET_DOOR_ADDRESS,
  renderPlaceholder,
  createHubServer,
  hubRenderer,
  hubCss,
  hubJs,
  JS_ROUTE,
  CSS_ROUTE,
  hostOf,
  DAY_ROUTE,
  startHubServer,
  hubTiers,
  formatTiers,
  phoneLink,
  phoneFor,
  phoneLinkReader,
  isLoopbackHost,
}
