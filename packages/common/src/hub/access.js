'use strict'

/**
 * Who may use the hub and the review pages (feat-hub-easy-access). One rule,
 * asked once per request, and the answer is all or nothing:
 *
 *   this machine        a loopback peer, or one whose address  in
 *                       is the socket's own local address
 *   the tailnet         arrived on this machine's Tailscale     in
 *                       address, or through `tailscale serve`
 *   a login             the login cookie, valid for the         in
 *                       password set now
 *   anything else       the login page, and nothing more        out
 *
 * In reads and writes everything. Out gets only the login page.
 *
 * THE TAILNET IS JUDGED BY WHERE THE CONNECTION LANDED, NOT BY WHO SENT IT.
 * The socket's local address is the interface the peer reached. A LAN peer
 * cannot make a connection land on the Tailscale interface, and a source
 * address is the one thing a peer chooses. WHAT WOULD FOOL THIS: a machine
 * whose LAN itself uses 100.64.0.0/10 (carrier-grade NAT handed out as LAN
 * addresses) would read every LAN peer as tailnet. That is rare on a home or
 * office network and is said in docs/hub.html.
 *
 * THE PASSWORD: `<hub state dir>/password.json`, `{ salt, hash, secret, at }`.
 * The hash is scrypt; the secret signs the login cookie and is minted afresh
 * with every password, so changing or clearing the password logs every
 * device out. With no password, the LAN is out (`.claude/rules/negative-
 * checks.md` rule 4): a file that cannot be read is no password, never an
 * open door.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const PASSWORD_FILE = 'password.json'
const COOKIE = 'hub-login'
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60
const MIN_LENGTH = 8
const TRIES = 5
const TRY_WINDOW_MS = 60_000
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])

/** `::ffff:1.2.3.4` as `1.2.3.4`. Pure. */
function plain(address) {
  const a = String(address || '').trim()
  return a.startsWith('::ffff:') ? a.slice(7) : a
}

const isLoopback = (address) => {
  const a = plain(address)
  return LOOPBACK.has(a) || /^127\./.test(a)
}

/** An address Tailscale hands out: 100.64.0.0/10, or fd7a:115c:a1e0::/48. Pure. */
function isTailnetAddress(address) {
  const a = plain(address).toLowerCase()
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a)
  if (m) return Number(m[1]) === 100 && Number(m[2]) >= 64 && Number(m[2]) <= 127
  return a.startsWith('fd7a:115c:a1e0:')
}

const passwordPath = (stateDir) => path.join(stateDir, PASSWORD_FILE)

/** The stored record, or null for none or one that cannot be read. */
function readPassword(stateDir, { fsImpl = fs } = {}) {
  if (!stateDir) return null
  try {
    const r = JSON.parse(fsImpl.readFileSync(passwordPath(stateDir), 'utf8'))
    return r && typeof r.salt === 'string' && typeof r.hash === 'string' && typeof r.secret === 'string' && r.secret ? r : null
  } catch {
    return null
  }
}

const hashOf = (password, salt) => crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 32).toString('hex')

/** Set the password, minting a new cookie secret: every device is logged out. */
function setPassword(stateDir, password, { now = new Date() } = {}) {
  if (typeof password !== 'string' || password.length < MIN_LENGTH) return { ok: false, why: `the password needs at least ${MIN_LENGTH} characters` }
  const salt = crypto.randomBytes(16).toString('hex')
  const rec = { salt, hash: hashOf(password, salt), secret: crypto.randomBytes(32).toString('hex'), at: now.toISOString() }
  fs.mkdirSync(stateDir, { recursive: true })
  const file = passwordPath(stateDir)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, file)
  return { ok: true }
}

/** Remove the password: the LAN is out again, and every login with it. */
function clearPassword(stateDir) {
  try {
    fs.unlinkSync(passwordPath(stateDir))
    return { ok: true, cleared: true }
  } catch {
    return { ok: true, cleared: false }
  }
}

function sameHex(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8')
  const y = Buffer.from(String(b || ''), 'utf8')
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

/** The cookie value a login sets, signed by the current secret. Null with no password. */
function loginValue(rec) {
  return rec ? crypto.createHmac('sha256', rec.secret).update(COOKIE).digest('hex') : null
}

function cookieValue(header) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim()
  }
  return null
}

const loginCookie = (value) => `${COOKIE}=${value}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax`

/**
 * The one answer. `{ in: true, via }` with via `machine`, `tailnet` or
 * `login`; or `{ in: false, password }`, saying whether a login could work.
 */
function decide({ localAddress = null, remoteAddress = null, door = null, cookie = null } = {}, stateDir, { fsImpl = fs } = {}) {
  if (isLoopback(remoteAddress)) return { in: true, via: 'machine' }
  // THIS MACHINE AT ITS OWN NETWORK ADDRESS: a browser here opening
  // http://<its LAN IP>:7790/ arrives from that same address. WHAT WOULD FOOL
  // THIS: a peer spoofing the server's own address as its source. It cannot
  // finish the TCP handshake that way, because the replies to that address
  // stay on this machine, so no request from it ever reaches the route.
  const here = plain(localAddress)
  if (here && here === plain(remoteAddress)) return { in: true, via: 'machine' }
  if (door === 'tailnet' || isTailnetAddress(localAddress)) return { in: true, via: 'tailnet' }
  const rec = readPassword(stateDir, { fsImpl })
  const have = cookieValue(cookie)
  if (rec && have && sameHex(have, loginValue(rec))) return { in: true, via: 'login' }
  return { in: false, password: Boolean(rec) }
}

/** Where a request came from and landed, as `decide` reads it. */
function peerOf(req, { door = null, remoteAddress = null } = {}) {
  const s = req && req.socket
  return { localAddress: s ? s.localAddress : null, remoteAddress: remoteAddress !== null ? remoteAddress : s ? s.remoteAddress : null, door, cookie: req && req.headers ? req.headers.cookie : null }
}

/**
 * Five wrong passwords a minute from one address, then every try that minute
 * is refused. In memory: a restart forgets, which costs an attacker nothing
 * they could not get by waiting a minute.
 */
function createLimiter({ tries = TRIES, windowMs = TRY_WINDOW_MS, now = () => Date.now() } = {}) {
  const fails = new Map()
  const recent = (who) => (fails.get(who) || []).filter((t) => now() - t < windowMs)
  return {
    blocked: (who) => recent(who).length >= tries,
    fail: (who) => {
      const list = recent(who)
      list.push(now())
      fails.set(who, list)
      if (fails.size > 1000) fails.delete(fails.keys().next().value)
    },
    clear: (who) => fails.delete(who),
  }
}

/**
 * Check a password from the login form. `{ ok: true, cookie }`, or
 * `{ ok: false, status, why }`.
 */
function login(stateDir, password, { who = 'unknown', limiter } = {}) {
  if (limiter && limiter.blocked(who)) return { ok: false, status: 429, why: 'Too many wrong tries. Wait a minute and try again.' }
  const rec = readPassword(stateDir)
  if (!rec) return { ok: false, status: 403, why: 'No password is set. On the machine, run skitterspec hub password.' }
  const good = typeof password === 'string' && password.length > 0 && sameHex(hashOf(password, rec.salt), rec.hash)
  if (!good) {
    if (limiter) limiter.fail(who)
    return { ok: false, status: 403, why: 'That password is not right.' }
  }
  if (limiter) limiter.clear(who)
  return { ok: true, cookie: loginCookie(loginValue(rec)) }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

/**
 * The login page: the one thing a device that is out may see. It names no
 * project, spec or agent.
 */
function loginPage({ action, next = '', password = true, why = null } = {}) {
  const body = password
    ? `<form method="post" action="${esc(action)}"><input type="hidden" name="next" value="${esc(next)}">` +
      `<label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" autofocus required>` +
      `<button type="submit">Log in</button></form>`
    : '<p>No password is set, so only this machine and your tailnet can open it. To log in from here, at the machine run:</p><pre>skitterspec hub password</pre>'
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Log in</title>' +
    '<style>body{font:16px system-ui,sans-serif;background:#111318;color:#e6e6e6;display:flex;justify-content:center;padding:15vh 16px}main{max-width:360px;width:100%}' +
    'label{display:block;margin:16px 0 6px}input{width:100%;box-sizing:border-box;padding:10px;font:inherit;border-radius:8px;border:1px solid #444;background:#1b1e25;color:inherit}' +
    'button{margin-top:16px;width:100%;padding:10px;font:inherit;border:0;border-radius:8px;background:#4f7cff;color:#fff}.why{color:#ff9b9b}pre{background:#1b1e25;padding:10px;border-radius:8px}</style></head>' +
    `<body><main><h1>skitterspec</h1>${why ? `<p class="why" role="alert">${esc(why)}</p>` : ''}${body}</main></body></html>\n`
  )
}

/** A `next` that stays on this server: a path, never a scheme or another host. Pure. */
function safeNext(next, fallback) {
  const n = String(next || '')
  return n.startsWith('/') && !n.startsWith('//') && !n.includes('\\') ? n : fallback
}

module.exports = { PASSWORD_FILE, COOKIE, MIN_LENGTH, TRIES, isLoopback, isTailnetAddress, readPassword, setPassword, clearPassword, decide, peerOf, createLimiter, login, loginPage, loginCookie, safeNext }
