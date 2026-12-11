'use strict'

/**
 * The relay's hub secret, stored once on this machine (feat-one-command-up
 * phase 3), so a hub started by anyone (a person, `skitterspec up`, Claude)
 * pushes to the relay without the variable exported in that shell.
 *
 * ONE FILE, OWNER-ONLY, IN THE FOLDER THE SECRET GUARD ALREADY SHIELDS:
 * `$XDG_CONFIG_HOME/skitterspec/relay-secret`, else `~/.config/skitterspec/`.
 * Claude's tools refuse every read of that folder, and `relay secret set` is a
 * person-only verb that reads the value from the terminal with echo off. The
 * value is never printed, logged, put in a status file or returned inside an
 * error.
 *
 * A file other users can read is refused rather than used, ssh-style: using it
 * would hide the leak, and chmod'ing someone's file is not ours to do.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const FILE = 'relay-secret'
const GROUP_OR_WORLD = 0o077
const MIN_LENGTH = 16

function secretPath(env = process.env, home = os.homedir()) {
  const xdg = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim()
  return path.join(xdg || path.join(home, '.config'), 'skitterspec', FILE)
}

/**
 * `{ value }` when stored and usable, `{ value: null }` when absent, or
 * `{ value: null, why }` when present but refused. Never throws.
 */
function readSecret({ file = secretPath(), fsImpl = fs, platform = process.platform } = {}) {
  let st
  try {
    st = fsImpl.statSync(file)
  } catch (e) {
    if (e && e.code === 'ENOENT') return { value: null }
    return { value: null, why: `the stored relay secret cannot be read (${e && e.code ? e.code : 'error'})` }
  }
  if (platform !== 'win32' && st.mode & GROUP_OR_WORLD) {
    return { value: null, why: `the stored relay secret is readable by other users — run: chmod 600 ${file}` }
  }
  try {
    const value = String(fsImpl.readFileSync(file, 'utf8')).trim()
    return value ? { value } : { value: null, why: 'the stored relay secret is empty' }
  } catch (e) {
    return { value: null, why: `the stored relay secret cannot be read (${e && e.code ? e.code : 'error'})` }
  }
}

/** Store it, owner-only. Refuses a short value and writes nothing. */
function writeSecret(value, { file = secretPath(), fsImpl = fs } = {}) {
  const v = typeof value === 'string' ? value.trim() : ''
  if (v.length < MIN_LENGTH) return { ok: false, why: `a relay secret is at least ${MIN_LENGTH} characters, as the relay requires; nothing stored` }
  fsImpl.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  fsImpl.writeFileSync(file, `${v}\n`, { mode: 0o600 })
  // `mode` applies only when the file is created: narrow an existing one too.
  fsImpl.chmodSync(file, 0o600)
  return { ok: true, file }
}

function clearSecret({ file = secretPath(), fsImpl = fs } = {}) {
  try {
    fsImpl.unlinkSync(file)
    return { ok: true, removed: true }
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, removed: false }
    return { ok: false, why: `could not remove it (${e && e.code ? e.code : 'error'})` }
  }
}

/**
 * The secret the hub should use, and where it came from: the variable
 * `relay.secretEnv` names wins (a deliberate override), then the stored one.
 * Returns `{ value, from: 'env' | 'store' | null, why? }`.
 */
function resolveSecret(secretEnv, { env = process.env, read = readSecret } = {}) {
  const fromEnv = env[secretEnv]
  if (typeof fromEnv === 'string' && fromEnv) return { value: fromEnv, from: 'env' }
  const stored = read()
  if (stored.value) return { value: stored.value, from: 'store' }
  return { value: null, from: null, why: stored.why || null }
}

/**
 * Read a line from the terminal with echo off. Refuses without a TTY, so the
 * value can never be piped in from a transcript or typed into a chat.
 */
function promptHidden(question, { input = process.stdin, output = process.stderr } = {}) {
  return new Promise((resolve) => {
    if (!input.isTTY || typeof input.setRawMode !== 'function') return resolve({ ok: false, why: 'no terminal to read it from: run this yourself, in your own terminal' })
    output.write(question)
    let value = ''
    input.setRawMode(true)
    input.resume()
    input.setEncoding('utf8')
    const done = (result) => {
      input.setRawMode(false)
      input.pause()
      input.removeListener('data', onData)
      output.write('\n')
      resolve(result)
    }
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done({ ok: true, value })
        if (ch === '\u0003') return done({ ok: false, why: 'cancelled' })
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1)
        else value += ch
      }
    }
    input.on('data', onData)
  })
}

/** `skitterspec relay secret <set|clear|status>`. Returns the exit code. */
async function relaySecretCommand(verb, { say = (s) => process.stdout.write(s), prompt = promptHidden, file = secretPath(), env = process.env, secretEnv = 'SKITTERSPEC_RELAY_SECRET' } = {}) {
  if (verb === 'status') {
    const r = readSecret({ file })
    const envSet = Boolean(env[secretEnv])
    say(`skitterspec relay secret: ${r.value ? 'stored' : r.why ? `stored but refused — ${r.why}` : 'not stored'}${envSet ? ` · $${secretEnv} is set in this shell and wins` : ''} (the value is never shown)\n`)
    return 0
  }
  if (verb === 'clear') {
    const r = clearSecret({ file })
    say(`skitterspec relay secret: ${r.ok ? (r.removed ? 'removed' : 'none was stored') : r.why}\n`)
    return r.ok ? 0 : 1
  }
  if (verb === 'set') {
    const got = await prompt('Relay secret (16+ characters, not shown): ')
    if (!got.ok) {
      say(`skitterspec relay secret: nothing stored — ${got.why}\n`)
      return 1
    }
    const w = writeSecret(got.value, { file })
    say(w.ok ? 'skitterspec relay secret: stored. Restart the hub (skitterspec restart) for it to push with it.\n' : `skitterspec relay secret: ${w.why}\n`)
    return w.ok ? 0 : 1
  }
  say('Usage: skitterspec relay secret <set|clear|status>   (set and clear are yours to run, in your own terminal)\n')
  return verb ? 1 : 0
}

module.exports = { secretPath, readSecret, writeSecret, clearSecret, resolveSecret, promptHidden, relaySecretCommand, MIN_LENGTH }
