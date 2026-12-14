'use strict'

/**
 * A review link that pairs the browser opening it (feat-review-link-pairs).
 *
 * A write from another device needs that device paired (`host/pairing.js`),
 * and pairing is a cookie per BROWSER, minted at the machine. A phone paired
 * in one browser is unpaired in the next, and the operator of an unattended
 * run is not at the machine. So the link a session prints carries a code:
 * opening it trades the code for a cookie that lets THAT browser answer THAT
 * spec's review.
 *
 * NARROW ON PURPOSE. A grant admits a verdict, an answer and a step result for
 * one spec. It never drives the hub, never starts a session and never switches
 * a run's mode: those still need a device paired at the machine.
 *
 * SHORT-LIVED. It ends when a committing verdict is claimed (`revokeGrant`)
 * and after `GRANT_TTL_MS` whatever happens. The next render mints another.
 *
 * WHERE IT IS KEPT: `<reviews>/<spec>.grant.json`, mode 0600, beside the
 * review token, which is stored the same way and guards the same pages. The
 * CODE is kept readable because every render has to print the same one; the
 * device tokens it was traded for are kept hashed.
 *
 * WHAT WOULD FOOL THIS: a store that will not parse grants nothing and admits
 * nobody (it fails closed; a refused write is retried, a stranger's is not
 * undone). A clock set back keeps an old grant alive until a verdict ends it.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const GRANT_TTL_MS = 72 * 60 * 60_000
const COOKIE_PREFIX = 'ss_grant_'
const PARAM = 'pair'
// As many browsers as one person opens a link in, with room; a cap so a
// leaked link cannot grow the file without bound.
const MAX_DEVICES = 20

const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')

/** `<reviews>/<spec>.grant.json`, from the spec's page path. */
function grantPath(outPath) {
  return String(outPath).replace(/\.html$/, '') + '.grant.json'
}

/** The cookie a grant for this spec is carried in. One per spec, so two reviews open at once do not overwrite each other. */
const cookieName = (spec) => COOKIE_PREFIX + hash(spec).slice(0, 16)

/** `{ grant }`, `{ grant: null }` when there is none, or `{ grant: null, corrupt: true }`. */
function readGrant(outPath) {
  let raw
  try {
    raw = fs.readFileSync(grantPath(outPath), 'utf8')
  } catch {
    return { grant: null, corrupt: false }
  }
  try {
    const g = JSON.parse(raw)
    if (!g || typeof g.code !== 'string' || !/^[0-9a-f]{32}$/.test(g.code) || !Number.isFinite(g.expires) || typeof g.spec !== 'string') {
      return { grant: null, corrupt: true }
    }
    return { grant: { ...g, devices: Array.isArray(g.devices) ? g.devices : [] }, corrupt: false }
  } catch {
    return { grant: null, corrupt: true }
  }
}

function writeGrant(outPath, grant) {
  const file = grantPath(outPath)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(grant, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

const live = (grant, spec, now) => Boolean(grant && grant.spec === spec && grant.expires > now)

/**
 * The spec's live code, minting one when there is none or it has lapsed.
 * `{ code, minted }`. A corrupt store is replaced: it granted nothing, so
 * nothing is lost by starting again.
 */
function ensureGrant(outPath, spec, now = Date.now()) {
  const { grant } = readGrant(outPath)
  if (live(grant, spec, now)) return { code: grant.code, minted: false }
  const code = crypto.randomBytes(16).toString('hex')
  writeGrant(outPath, { version: 1, spec, code, mintedAt: new Date(now).toISOString(), expires: now + GRANT_TTL_MS, devices: [] })
  return { code, minted: true }
}

/**
 * Trades the code for a device token. `{ ok: true, token }` or `{ ok: false }`,
 * which says nothing about why: a wrong code, a lapsed grant and no grant at
 * all are one answer, so the route is no oracle for which specs have one.
 */
function redeemGrant(outPath, spec, code, now = Date.now()) {
  const { grant } = readGrant(outPath)
  if (!live(grant, spec, now) || typeof code !== 'string') return { ok: false }
  const a = Buffer.from(hash(code))
  const b = Buffer.from(hash(grant.code))
  if (!crypto.timingSafeEqual(a, b)) return { ok: false }
  const token = crypto.randomBytes(32).toString('hex')
  const devices = [...grant.devices, { tokenHash: hash(token), at: new Date(now).toISOString() }].slice(-MAX_DEVICES)
  writeGrant(outPath, { ...grant, devices })
  return { ok: true, token }
}

/** The grant cookie's value for this spec from a Cookie header, or null. Pure. */
function tokenFromCookie(header, spec) {
  const name = cookieName(spec)
  for (const part of String(header || '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=') || null
  }
  return null
}

/** Whether this cookie header carries a live grant for the spec. */
function grantAllows(outPath, spec, cookieHeader, now = Date.now()) {
  const token = tokenFromCookie(cookieHeader, spec)
  if (!token) return false
  const { grant } = readGrant(outPath)
  if (!live(grant, spec, now)) return false
  const h = Buffer.from(hash(token))
  return grant.devices.some((d) => {
    const x = Buffer.from(String(d.tokenHash || ''))
    return x.length === h.length && crypto.timingSafeEqual(x, h)
  })
}

/** Ends the grant: the review it was minted for was answered. True when one was removed. */
function revokeGrant(outPath) {
  try {
    fs.unlinkSync(grantPath(outPath))
    return true
  } catch {
    return false
  }
}

/**
 * The Set-Cookie value. HttpOnly, so the page's script never sees it. Lax,
 * not Strict, for the reason the device cookie is: the link is opened from
 * another app, and the POST that follows is same-site.
 */
const grantCookie = (spec, token) => `${cookieName(spec)}=${token}; Path=/; Max-Age=${Math.floor(GRANT_TTL_MS / 1000)}; HttpOnly; SameSite=Lax`

/** A link with the code on it. A link that already has a query keeps it. */
function withCode(url, code) {
  if (!url || !code) return url
  return url + (url.includes('?') ? '&' : '?') + PARAM + '=' + code
}

/**
 * A tier stack with the code on every link that leaves the machine: `network`
 * and `remote`, and their alternates. `local` is this machine, which needs no
 * pairing, and a `file://` page cannot send anything.
 */
function tiersWithCode(tiers, code) {
  if (!code) return tiers
  return tiers.map((t) => {
    if ((t.tier !== 'network' && t.tier !== 'remote') || !t.url) return t
    return { ...t, url: withCode(t.url, code), ...(t.alternates ? { alternates: t.alternates.map((a) => ({ ...a, url: withCode(a.url, code) })) } : {}) }
  })
}

/**
 * The stack a session PRINTS: the tiers, with this spec's code on the links
 * that leave the machine. Nothing is minted when no such link exists (a
 * loopback or `file://` render) or the project turned it off
 * (`review.pairByLink: false`). A store that cannot be written prints the
 * plain links: the page still opens, and pairing at the machine still works.
 *
 * NEVER FOR THE PAGE'S OWN PAYLOAD. A reader holding the plain link could
 * read the code off the page and pair themselves, which would make every
 * read link a write link.
 */
function handedTiers(config, tiers, outPath, spec, now = Date.now()) {
  if (config && config.review && config.review.pairByLink === false) return tiers
  if (!tiers.some((t) => (t.tier === 'network' || t.tier === 'remote') && t.url)) return tiers
  try {
    return tiersWithCode(tiers, ensureGrant(outPath, spec, now).code)
  } catch {
    return tiers
  }
}

module.exports = { handedTiers, GRANT_TTL_MS, PARAM, grantPath, cookieName, readGrant, ensureGrant, redeemGrant, grantAllows, revokeGrant, grantCookie, tokenFromCookie, withCode, tiersWithCode }
