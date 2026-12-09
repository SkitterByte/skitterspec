'use strict'

/**
 * Names a person can type for this machine (feat-hub-address, phase 1).
 *
 * The hub's link was an IP address, a port and a token, and the IP is the
 * part that moves: a router hands out a new one and every bookmark dies. A
 * name does not move. But a name printed and not proven is a dead link that
 * reads as the right one, so each name here is returned only once it has
 * been looked up and found to point back at this machine. Anything less is
 * cannot-tell, and cannot-tell leaves the IP as the link
 * (`.claude/rules/negative-checks.md` rule 4).
 */

const os = require('node:os')
const dns = require('node:dns')

const { runFile, selfFromCli, findCli } = require('./tailnet.js')

const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/
const DNS_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/
// MagicDNS answers on this address on every tailnet machine.
const MAGIC_DNS = '100.100.100.100'

/** A promise, or `fallback` once `ms` has passed without it settling. */
function within(promise, ms, fallback = null) {
  let timer
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

/** Every address this machine holds, scope ids dropped. */
function ownAddresses(nets = os.networkInterfaces()) {
  const out = new Set()
  for (const list of Object.values(nets || {})) {
    for (const e of list || []) if (e && e.address) out.add(String(e.address).split('%')[0].toLowerCase())
  }
  return out
}

/** All addresses a name resolves to, or null. */
function lookupAll(name) {
  return new Promise((resolve) => {
    dns.lookup(name, { all: true }, (err, list) => resolve(err ? null : (list || []).map((e) => e.address)))
  })
}

/** The names an address reverses to through MagicDNS, or null. */
function reverseViaMagicDns(address) {
  const resolver = new dns.Resolver({ timeout: 1000, tries: 1 })
  resolver.setServers([MAGIC_DNS])
  return new Promise((resolve) => resolver.reverse(address, (err, names) => resolve(err ? null : names)))
}

/**
 * The bare host label Bonjour advertises as `<label>.local`.
 *
 * macOS keeps it apart from the hostname (`scutil --get LocalHostName`), and
 * the two can differ. Elsewhere the hostname's first label is the best guess,
 * and the lookup below is what decides whether the guess holds.
 */
async function localLabel({ platform = process.platform, run = runFile, hostname = os.hostname } = {}) {
  if (platform === 'darwin') {
    const res = await run('scutil', ['--get', 'LocalHostName'])
    const label = res.ok ? res.stdout.trim() : ''
    if (LABEL.test(label)) return label
  }
  const first = String(hostname() || '').split('.')[0]
  return LABEL.test(first) ? first : null
}

/**
 * `{ lan, tailnet }`: a name for each, or null.
 *
 * `lan` is `<label>.local` when looking it up here gives back one of this
 * machine's own addresses.
 * WHAT WOULD FOOL THIS: another machine answering the same `.local` name.
 * Bonjour renames a clash on the network (`name-2.local`), and the answer has
 * to be one of OUR addresses, so a clash reads as no name, never as the other
 * machine's.
 * And a name that resolves here may still not resolve on a phone: Android
 * before 12 had no `.local` lookup. The IP stays printed as a fallback for
 * exactly that reader.
 *
 * `tailnet` is the MagicDNS name: from the CLI where it is installed, else a
 * reverse lookup of the tailnet address through MagicDNS. Either way it
 * counts only when the name looks up to that tailnet address.
 * WHAT WOULD FOOL THIS: MagicDNS turned off on the phone while on here. The
 * phone then cannot resolve a name this machine can; the IP is printed
 * beside it for that case too.
 */
async function machineNames({
  addresses = [],
  isTailnet = () => false,
  platform = process.platform,
  run = runFile,
  hostname = os.hostname,
  lookup = lookupAll,
  reverse = reverseViaMagicDns,
  cliSelf = () => selfFromCli({ cli: findCli({ platform }), run }),
  own = ownAddresses(),
  timeoutMs = 2000,
} = {}) {
  const lan = within(
    (async () => {
      const label = await localLabel({ platform, run, hostname })
      if (!label) return null
      const name = `${label}.local`
      const found = await lookup(name)
      return Array.isArray(found) && found.some((a) => own.has(String(a).split('%')[0].toLowerCase())) ? name : null
    })(),
    timeoutMs,
  )
  const tailnet = within(
    (async () => {
      const ip = addresses.find((a) => isTailnet(a))
      if (!ip) return null
      let name = null
      const self = await cliSelf()
      if (self && (!self.ips.length || self.ips.includes(ip))) name = self.name
      if (!name) {
        const names = await reverse(ip)
        name = Array.isArray(names) && names.length ? String(names[0]).replace(/\.$/, '') : null
      }
      if (!name || !DNS_NAME.test(name)) return null
      const found = await lookup(name)
      return Array.isArray(found) && found.includes(ip) ? name : null
    })(),
    timeoutMs,
  )
  const [l, t] = await Promise.all([lan, tailnet])
  return { lan: l, tailnet: t }
}

module.exports = { machineNames, localLabel, ownAddresses, within, MAGIC_DNS }
