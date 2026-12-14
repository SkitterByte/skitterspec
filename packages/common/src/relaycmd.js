'use strict'

/**
 * `skitterspec relay up --local` and `relay down` (feat-one-command-up phase 4):
 * a relay on this laptop, from the installed skitterspec, reachable from a
 * phone anywhere through Tailscale Funnel.
 *
 *   up --local   build the image from the installed package, run it (volume
 *                `skitterspec-relay`, the secret passed in by name), open
 *                Funnel on 8443, point the hub at it, print the phone address
 *   down         stop and remove the container (the volume, and the phone's
 *                pairing in it, are kept), close Funnel on 8443, unset the
 *                hub's relay address
 *
 * PERSON-ONLY, like `hub tailnet`: it changes this machine's Tailscale config,
 * which is outside the repo. Claude may read `hub relay status` and run `up`.
 *
 * THE SECRET NEVER TOUCHES ARGV. Docker is given `-e SKITTERSPEC_RELAY_SECRET`
 * (a name), and the value rides in the spawned process's environment, so it
 * shows in no process list and no error message.
 *
 * Every external command goes through `run(cmd, args, { env })`, which a test
 * replaces; a missing tool, or Funnel not enabled for the tailnet, is said with
 * what to do, and nothing is changed.
 */

const fs = require('node:fs')
const path = require('node:path')

const CONTAINER = 'skitterspec-relay'
const IMAGE = 'skitterspec-relay'
const VOLUME = 'skitterspec-relay'
const PORT = 7792
const FUNNEL_PORT = 8443
const SECRET_NAME = 'SKITTERSPEC_RELAY_SECRET'

function defaultRun(cmd, args, { env } = {}) {
  const r = require('node:child_process').spawnSync(cmd, args, { encoding: 'utf8', env: env || process.env, timeout: 600_000 })
  if (r.error) return { code: null, stdout: '', stderr: String(r.error.code || r.error.message), missing: r.error.code === 'ENOENT' }
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

/**
 * Where to build the image from: the installed package (its `src/relay/`), or
 * this monorepo (`packages/relay/`). Null when neither is here.
 */
function relaySource(srcDir = __dirname, { exists = fs.existsSync } = {}) {
  const pkgRoot = path.resolve(srcDir, '..')
  if (exists(path.join(srcDir, 'relay', 'Dockerfile'))) return { context: pkgRoot, dockerfile: path.join('src', 'relay', 'Dockerfile') }
  const repo = path.resolve(pkgRoot, '..', '..')
  if (exists(path.join(repo, 'packages', 'relay', 'Dockerfile'))) return { context: repo, dockerfile: path.join('packages', 'relay', 'Dockerfile') }
  return null
}

/** The machine's tailnet name (`mac.tail1234.ts.net`), or null. */
function tailnetName(tailscale, run) {
  const r = run(tailscale, ['status', '--json'])
  if (r.code !== 0) return null
  try {
    const name = JSON.parse(r.stdout).Self.DNSName
    return typeof name === 'string' && name ? name.replace(/\.$/, '') : null
  } catch {
    return null
  }
}

async function relayUpLocal({ say, stateDir, run = defaultRun, tailscale = null, resolveSecret, writeKey, source = relaySource(), env = process.env }) {
  if (!source) {
    say('skitterspec relay up: this skitterspec has no relay to build (an install older than the shipped relay); nothing changed\n')
    return 1
  }
  const secret = resolveSecret()
  if (!secret.value) {
    say(`skitterspec relay up: no relay secret (${secret.why || `$${SECRET_NAME} unset and none stored`}) — run skitterspec relay secret set in your own terminal first; nothing changed\n`)
    return 1
  }
  const docker = run('docker', ['version', '--format', '{{.Server.Version}}'])
  if (docker.missing || docker.code !== 0) {
    say(`skitterspec relay up: Docker is ${docker.missing ? 'not installed' : 'not running'} — ${docker.missing ? 'install Docker Desktop' : 'start Docker'}, then run this again; nothing changed\n`)
    return 1
  }
  if (!tailscale) {
    say('skitterspec relay up: Tailscale is not installed, so a phone off this network could not reach the relay — get it from https://tailscale.com/download; nothing changed\n')
    return 1
  }
  say(`skitterspec relay up: building ${IMAGE} from ${source.context}\n`)
  const built = run('docker', ['build', '-q', '-f', source.dockerfile, '-t', IMAGE, source.context])
  if (built.code !== 0) {
    say(`skitterspec relay up: the image did not build:\n${(built.stderr || built.stdout).trim()}\n`)
    return 1
  }
  run('docker', ['rm', '-f', CONTAINER])
  const ran = run('docker', ['run', '-d', '--restart', 'unless-stopped', '--name', CONTAINER, '-p', `127.0.0.1:${PORT}:${PORT}`, '-v', `${VOLUME}:/data`, '-e', SECRET_NAME, IMAGE], {
    env: { ...env, [SECRET_NAME]: secret.value },
  })
  if (ran.code !== 0) {
    say(`skitterspec relay up: the container did not start:\n${(ran.stderr || ran.stdout).trim()}\n`)
    return 1
  }
  const funnel = run(tailscale, ['funnel', '--bg', `--https=${FUNNEL_PORT}`, `http://127.0.0.1:${PORT}`])
  if (funnel.code !== 0) {
    const said = `${funnel.stdout}\n${funnel.stderr}`.trim()
    say(`skitterspec relay up: the relay runs on this machine, but Funnel did not open — Tailscale said:\n${said.split('\n').map((l) => `  ${l}`).join('\n')}\n  (Funnel may need turning on for your tailnet: the link above does it.) Run this again after.\n`)
    return 1
  }
  const name = tailnetName(tailscale, run)
  const publicUrl = name ? `https://${name}:${FUNNEL_PORT}` : null
  writeKey('url', `http://127.0.0.1:${PORT}`)
  writeKey('publicUrl', publicUrl)
  say(
    `skitterspec relay up: running (container ${CONTAINER}, data on volume ${VOLUME})\n` +
      `  hub pushes to: http://127.0.0.1:${PORT}\n` +
      `  phone:         ${publicUrl || 'cannot tell — see tailscale funnel status'}\n` +
      '  restart the hub to pick it up: skitterspec restart\n' +
      '  pair a phone: skitterspec hub relay pair\n',
  )
  return 0
}

async function relayDown({ say, run = defaultRun, tailscale = null, writeKey }) {
  const rm = run('docker', ['rm', '-f', CONTAINER])
  const gone = rm.code === 0 ? 'removed (its volume and pairings are kept)' : rm.missing ? 'not removed — Docker is not installed' : 'not running'
  let funnel = 'left alone (no Tailscale)'
  if (tailscale) {
    const off = run(tailscale, ['funnel', `--https=${FUNNEL_PORT}`, 'off'])
    funnel = off.code === 0 ? 'closed' : `not closed — ${(off.stderr || off.stdout).trim() || 'Tailscale refused'}`
  }
  writeKey('url', null)
  writeKey('publicUrl', null)
  say(`skitterspec relay down:\n  container:  ${gone}\n  funnel ${FUNNEL_PORT}: ${funnel}\n  relay.url:  unset — restart the hub (skitterspec restart) and it stops pushing\n`)
  return 0
}

module.exports = { relayUpLocal, relayDown, relaySource, tailnetName, CONTAINER, IMAGE, VOLUME, PORT, FUNNEL_PORT, SECRET_NAME }
