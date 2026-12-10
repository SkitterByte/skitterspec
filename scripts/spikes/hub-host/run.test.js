'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { parseArgs, promptFor, resolveCwd, refusal, pageCallback } = require('./run.js')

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

test('publishing is refused without asking anyone', () => {
  assert.equal(refusal('Bash', { command: 'git push -u origin x' }).behavior, 'deny')
  assert.equal(refusal('Bash', { command: 'gh pr create' }).behavior, 'deny')
  assert.equal(refusal('Bash', { command: 'git status' }), null)
  assert.equal(refusal('Edit', { file_path: 'x' }), null)
})

test('a refused publish never reaches the page', async () => {
  let asked = 0
  const cb = pageCallback('chore-spike-toy', { askOnPage: async () => { asked++; return { option: 'allow' } } })
  assert.equal((await cb('Bash', { command: 'git push' })).behavior, 'deny')
  assert.equal(asked, 0)
})

test('a permission prompt goes to the page and its answer decides', async () => {
  const answers = [{ option: 'deny', answer: 'not now' }, { option: 'allow' }]
  const posted = []
  const cb = pageCallback('chore-spike-toy', { askOnPage: async (spec, q) => { posted.push(q.text); return answers.shift() } })
  const denied = await cb('Write', { file_path: 'a.txt' })
  assert.equal(denied.behavior, 'deny')
  assert.match(denied.message, /not now/)
  assert.equal((await cb('Write', { file_path: 'a.txt' })).behavior, 'allow')
  assert.deepEqual(posted, ['Allow Write?', 'Allow Write?'])
})

test('allow for this run stops asking about that tool, and only that tool', async () => {
  let asked = 0
  const cb = pageCallback('chore-spike-toy', { askOnPage: async () => { asked++; return { option: 'allow-tool' } } })
  await cb('Write', { file_path: 'a' })
  await cb('Write', { file_path: 'b' })
  assert.equal(asked, 1)
  await cb('Edit', { file_path: 'c' })
  assert.equal(asked, 2)
})

test('AskUserQuestion is answered from the page, one post per question', async () => {
  const cb = pageCallback('chore-spike-toy', { askOnPage: async (spec, q) => ({ option: q.options[1].value, label: q.options[1].label, answer: null }) })
  const input = { questions: [
    { question: 'Which greeting?', header: 'Greeting', multiSelect: false, options: [{ label: 'hello', description: 'Recommended' }, { label: 'hi', description: 'shorter' }] },
    { question: 'Exclaim?', header: 'Punct', multiSelect: false, options: [{ label: 'no', description: '' }, { label: 'yes', description: '' }] },
  ] }
  const r = await cb('AskUserQuestion', input)
  assert.equal(r.behavior, 'allow')
  assert.deepEqual(r.updatedInput.answers, { 'Which greeting?': 'hi', 'Exclaim?': 'yes' })
  assert.deepEqual(r.updatedInput.questions, input.questions)
})
