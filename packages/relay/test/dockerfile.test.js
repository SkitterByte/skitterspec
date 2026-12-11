'use strict'

// feat-hosted-hub-relay-reach-the phase 4: what the relay's image must and
// must never hold. Read from the Dockerfile itself, so a change to it that
// drops one of these fails here rather than on someone's server.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const FILE = path.join(__dirname, '..', 'Dockerfile')
const text = fs.readFileSync(FILE, 'utf-8')
// Instructions only: comments may say anything.
const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
const instr = (name) => lines.filter((l) => l.toUpperCase().startsWith(`${name} `))

test('it runs as a user that is not root', () => {
  const users = instr('USER')
  assert.ok(users.length, 'no USER instruction: the relay would run as root')
  const last = users[users.length - 1].split(/\s+/)[1]
  assert.doesNotMatch(last, /^(root|0)(:|$)/)
  // The last USER comes after the last RUN, so nothing runs as root after it.
  const lastUser = lines.lastIndexOf(users[users.length - 1])
  const lastRun = lines.map((l) => l.toUpperCase().startsWith('RUN ')).lastIndexOf(true)
  assert.ok(lastUser > lastRun)
})

test('it keeps its data on one volume', () => {
  const vols = instr('VOLUME')
  assert.equal(vols.length, 1)
  assert.match(vols[0], /\/data/)
  assert.ok(lines.some((l) => /RELAY_DATA=\/data/.test(l)), 'RELAY_DATA does not point at the volume')
})

test('no secret is baked into the image', () => {
  for (const l of [...instr('ENV'), ...instr('ARG')]) {
    assert.doesNotMatch(l, /SECRET\s*=|SECRET=/i, `a secret value is set in the image: ${l}`)
  }
  // ENV continuation lines (`\`-joined) are checked too.
  assert.doesNotMatch(text.replace(/^#.*$/gm, ''), /SKITTERSPEC_RELAY_SECRET\s*=/)
})

test('it installs nothing: the relay has no third-party dependency', () => {
  assert.ok(!lines.some((l) => /\b(npm|pnpm|yarn)\s+(i|install|ci|add)\b/.test(l)))
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf-8'))
  assert.deepEqual(Object.keys(pkg.dependencies || {}), ['@skitterbyte/skitterspec-common'])
})

test('it starts the relay', () => {
  const cmd = instr('CMD')
  assert.equal(cmd.length, 1)
  assert.match(cmd[0], /relay\/bin\/relay\.js/)
})
