#!/usr/bin/env node
'use strict'

/**
 * Start the relay. Configured by environment only, so a container needs no
 * file mounted beyond its data volume:
 *
 *   PORT               the port to listen on (default 7792)
 *   RELAY_DATA         the data directory (default ./data)
 *   RELAY_SECRET_ENV   the NAME of the variable holding the hub secret
 *                      (default SKITTERSPEC_RELAY_SECRET)
 *   RELAY_PUSH_SUBJECT the VAPID `sub` push services may contact you at, a
 *                      mailto: or https: URL (default the skitterspec repo)
 *
 * The secret's value is never printed. A missing or short one stops the
 * relay before it listens: it is the only lock on the door.
 */

const path = require('node:path')
const { createRelay } = require('../src/server.js')

const port = Number(process.env.PORT || 7792)
const dataDir = path.resolve(process.env.RELAY_DATA || 'data')
const secretEnv = process.env.RELAY_SECRET_ENV || 'SKITTERSPEC_RELAY_SECRET'

let relay
try {
  relay = createRelay({ dataDir, secret: process.env[secretEnv], log: (m) => process.stderr.write(`${m}\n`), ...(process.env.RELAY_PUSH_SUBJECT ? { pushSubject: process.env.RELAY_PUSH_SUBJECT } : {}) })
} catch (e) {
  const fix = /push subject/.test(e.message) ? 'RELAY_PUSH_SUBJECT' : secretEnv
  process.stderr.write(`${e.message} — set ${fix} on the container\n`)
  process.exit(1)
}
relay.server.listen(port, () => {
  process.stdout.write(`relay: listening on :${port}, data in ${dataDir}\n`)
})
