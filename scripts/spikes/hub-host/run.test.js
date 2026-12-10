'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { parseArgs, promptFor, resolveCwd, phase1Permission } = require('./run.js')

test('accepts a spec name and a known verb', () => {
  assert.deepEqual(parseArgs(['chore-spike-toy', 'next']), { ok: true, spec: 'chore-spike-toy', verb: 'next' })
})

test('refuses an unknown verb', () => {
  const r = parseArgs(['chore-spike-toy', 'deploy'])
  assert.equal(r.ok, false)
  assert.match(r.why, /unknown verb/)
})

test('refuses free text after the verb', () => {
  const r = parseArgs(['chore-spike-toy', 'next', 'and', 'also', 'rm', '-rf'])
  assert.equal(r.ok, false)
  assert.match(r.why, /no free text/)
})

test('refuses a name that is not a spec name', () => {
  assert.equal(parseArgs(['../etc', 'next']).ok, false)
  assert.equal(parseArgs(['chore-x; rm -rf /', 'next']).ok, false)
})

test('a verb that is an Object prototype key is not a verb', () => {
  assert.equal(parseArgs(['chore-spike-toy', 'constructor']).ok, false)
})

test('prompts are fixed by the verb', () => {
  assert.equal(promptFor('start', 'chore-spike-toy'), '/spec-start chore-spike-toy')
  assert.equal(promptFor('next', 'chore-spike-toy'), '/spec-next')
  assert.equal(promptFor('resume', 'chore-spike-toy'), '/spec-resume chore-spike-toy')
})

const exec = (payload) => () => ({ status: 0, stdout: payload === null ? 'skitterspec: spec not found' : JSON.stringify(payload), stderr: '' })

test('runs in the spec worktree when it has one', () => {
  const r = resolveCwd('chore-spike-toy', 'next', { exec: exec({ ok: true, worktree: '/wt/spike-toy' }) })
  assert.deepEqual(r, { ok: true, worktree: '/wt/spike-toy', cwd: '/wt/spike-toy' })
})

test('refuses next with no worktree rather than building in the primary checkout', () => {
  const r = resolveCwd('chore-spike-toy', 'next', { exec: exec({ ok: true, worktree: null }) })
  assert.equal(r.ok, false)
  assert.match(r.why, /primary checkout/)
})

test('start with no worktree runs from the primary checkout', () => {
  const r = resolveCwd('chore-spike-toy', 'start', { exec: exec({ ok: true, worktree: null }) })
  assert.equal(r.ok, true)
  assert.equal(r.worktree, null)
})

test('refuses a spec the engine cannot find', () => {
  assert.equal(resolveCwd('chore-nope', 'start', { exec: exec(null) }).ok, false)
})

test('phase 1 refuses publishing and questions, allows the rest', () => {
  assert.equal(phase1Permission('Bash', { command: 'git push -u origin x' }).behavior, 'deny')
  assert.equal(phase1Permission('Bash', { command: 'gh pr create' }).behavior, 'deny')
  assert.equal(phase1Permission('AskUserQuestion', {}).behavior, 'deny')
  assert.equal(phase1Permission('Bash', { command: 'git status' }).behavior, 'allow')
  assert.equal(phase1Permission('Edit', { file_path: 'x' }).behavior, 'allow')
})
