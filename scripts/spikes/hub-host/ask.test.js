'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const ask = require('./ask.js')

test('a question maps to an ask post with its options and free text', () => {
  const a = ask.questionToAsk({ question: 'Which?', header: 'Pick', multiSelect: false, options: [{ label: 'A', description: 'Recommended' }, { label: 'B', description: '' }] })
  assert.equal(a.text, 'Which?')
  assert.equal(a.free, true)
  assert.deepEqual(a.options.map((o) => o.value), ['A', 'B'])
  assert.equal(a.options[0].hint, 'Recommended')
  assert.equal(a.options[1].hint, undefined)
})

test('an answer with a note keeps both; an empty one says no preference', () => {
  assert.equal(ask.answerText({ option: 'A', label: 'A', answer: 'because' }), 'A — because')
  assert.equal(ask.answerText({ option: null, label: null, answer: 'my words' }), 'my words')
  assert.equal(ask.answerText({}), '[No preference]')
})

test('a long Bash command is cut down for the page', () => {
  const s = ask.summariseInput('Bash', { command: 'x'.repeat(2000) })
  assert.ok(s.length <= 601)
})

test('deny carries the reader note to the session', () => {
  const { result } = ask.permissionResult({ option: 'deny', answer: 'use the test db' }, {})
  assert.equal(result.behavior, 'deny')
  assert.match(result.message, /use the test db/)
})

// A fake engine: one question store, scripted answers arriving on wait.
function fakeEngine(script) {
  const store = []
  const calls = []
  const exec = async (args) => {
    calls.push(args.slice(1, 3).join(' '))
    const json = (o) => ({ status: 0, stdout: JSON.stringify(o), stderr: '' })
    if (args.includes('--file')) {
      const q = { id: `q${store.length + 1}`, answer: null }
      store.push(q)
      return json({ asked: q, since: '2026-12-10T00:00:00.000Z' })
    }
    if (args[1] === 'ask' && args[2] === 'wait') {
      const next = script.shift()
      if (!next) return json({ state: 'timeout' })
      const q = store.find((x) => x.id === next.id) || (store.push({ id: next.id, answer: null }), store[store.length - 1])
      q.answer = { code: next.code, option: next.option, claimedAt: null }
      return json({ state: 'arrived', code: next.code })
    }
    const claim = args.indexOf('--claim')
    if (claim !== -1) {
      const q = store.find((x) => x.answer && x.answer.code === args[claim + 1] && !x.answer.claimedAt)
      if (!q) return json({})
      q.answer.claimedAt = 'now'
      return json({ claimed: { id: q.id, option: q.answer.option, code: q.answer.code } })
    }
    return json({ questions: store })
  }
  return { exec, store, calls }
}

test('claims its own answer', async () => {
  const e = fakeEngine([{ id: 'q1', code: '111111', option: 'allow' }])
  const got = await ask.askOnPage('chore-spike-toy', { text: 'Allow?', options: ['allow'] }, { exec: e.exec })
  assert.equal(got.id, 'q1')
  assert.equal(got.option, 'allow')
})

test('stays silent on another question\'s answer and leaves it unclaimed', async () => {
  const e = fakeEngine([{ id: 'other', code: '222222', option: 'x' }, { id: 'q1', code: '333333', option: 'deny' }])
  const got = await ask.askOnPage('chore-spike-toy', { text: 'Allow?', options: ['deny'] }, { exec: e.exec })
  assert.equal(got.id, 'q1')
  assert.equal(e.store.find((q) => q.id === 'other').answer.claimedAt, null)
})

test('a refused post throws rather than waiting forever', async () => {
  const exec = async () => ({ status: 1, stdout: 'spec-env ask: bad', stderr: '' })
  await assert.rejects(ask.askOnPage('chore-spike-toy', { text: 'x' }, { exec }), /refused/)
})

test('the queue runs asks one at a time', async () => {
  const one = ask.queue()
  const order = []
  const slow = (n, ms) => () => new Promise((r) => setTimeout(() => { order.push(n); r(n) }, ms))
  await Promise.all([one(slow(1, 30)), one(slow(2, 1))])
  assert.deepEqual(order, [1, 2])
})
