'use strict'

// feat-hub-hosted-agents phase 1: the Questions tab takes every open question
// in one Send, never clears a choice the reader made on another card, and
// picks up new questions without a reload.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ask = require('../src/env/ask.js')
const page = require('../src/env/specpage.js')
const { serverHooks, createReviewServer, startReviewServer, answersFromForm } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { reviewOutPath } = require('../src/env/review.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()
const KEY = 'tok123'

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function threeQuestions(folder = 'feat-alpha') {
  let store = ask.emptyQuestions(folder)
  store = ask.addQuestion(store, { text: 'Which group?', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], free: false }, { at: iso(-60000) }).store
  store = ask.addQuestion(store, { text: 'Which region?', options: [{ value: 'eu', label: 'EU' }], free: true }, { at: iso(-50000) }).store
  store = ask.addQuestion(store, { text: 'Anything else?', options: [], free: true }, { at: iso(-40000) }).store
  return store
}

function served() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-qtab-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  w('specs/.core/env.config.json', JSON.stringify({ baseBranch: 'main', branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }))
  w('.gitignore', '/.spec-env/\n')
  w('specs/in-progress/feat-alpha/00-overview.md', '# feat-alpha\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  const out = reviewOutPath(dir, 'feat-alpha', null)
  ask.writeQuestions(out, threeQuestions())
  return {
    dir,
    read: () => ask.readQuestions(out, 'feat-alpha').store,
    cleanup() {
      try {
        git(dir, 'worktree', 'prune')
      } catch {}
      fs.rmSync(dir, { recursive: true, force: true })
      fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
    },
  }
}

async function serve(dir) {
  const { config } = loadEnvConfig(dir)
  const server = createReviewServer({ ...serverHooks(dir, config), token: KEY })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { base: `http://127.0.0.1:${addr.port}/${KEY}/`, close: () => new Promise((r) => server.close(r)) }
}

const form = (fields) => ({
  method: 'POST',
  redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
})

test('pane: every open question sits in ONE form with one Send', () => {
  const html = page.questionsPane(threeQuestions(), { action: 'feat-alpha/answer' })
  assert.strictEqual((html.match(/<form /g) || []).length, 1)
  assert.strictEqual((html.match(/type="submit"/g) || []).length, 1)
  assert.match(html, />Send answers</)
  for (const id of ['q1', 'q2', 'q3']) {
    assert.match(html, new RegExp(`data-q="${id}"`))
    assert.match(html, new RegExp(`name="text\\.${id}"`))
  }
  assert.match(html, /name="option\.q1" value="a"/)
})

test('pane: no card is required, so a blank one never blocks the Send', () => {
  const html = page.questionsPane(threeQuestions(), { action: 'feat-alpha/answer' })
  assert.doesNotMatch(html, /required/)
})

test('pane: one open question says Send; none open draws no form', () => {
  let store = ask.emptyQuestions('feat-alpha')
  store = ask.addQuestion(store, { text: 'Only one?', options: [{ value: 'y', label: 'Yes' }], free: false }, { at: iso() }).store
  assert.match(page.questionsPane(store, { action: 'x' }), />Send</)
  assert.doesNotMatch(page.questionsPane(ask.emptyQuestions('feat-alpha'), { action: 'x' }), /<form /)
})

test('tab page: every tab carries the live client, and only Questions merges new cards', () => {
  const q = page.renderTabPage({ spec: 'feat-alpha', tab: 'questions', body: '' })
  const h = page.renderTabPage({ spec: 'feat-alpha', tab: 'history', body: '' })
  for (const html of [q, h]) assert.match(html, /<script data-spec="feat-alpha">/)
  assert.match(q, /<main [^>]*data-live-merge="data-q"/)
  assert.doesNotMatch(h, /<main [^>]*data-live-merge/)
})

test('form: answers are read per card, and blank cards are left out', () => {
  const got = answersFromForm(new URLSearchParams('option.q1=a&text.q1=&text.q2=&text.q3=all+good'))
  assert.deepStrictEqual(got, { answers: [{ id: 'q1', option: 'a', text: null }, { id: 'q3', option: null, text: 'all good' }] })
})

test('form: the old one-question shape still reads as one answer', () => {
  assert.deepStrictEqual(answersFromForm(new URLSearchParams('id=q1&option=a&text=')), { id: 'q1', option: 'a', text: '' })
})

test('served: one Send answers every filled card and leaves the blank one open', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    const r = await fetch(srv.base + 'feat-alpha/answer', form({ 'option.q1': 'b', 'text.q2': '', 'text.q3': 'ship it' }))
    assert.strictEqual(r.status, 303)
    assert.doesNotMatch(r.headers.get('location'), /err=/)
    const qs = s.read().questions
    assert.strictEqual(qs.find((q) => q.id === 'q1').answer.option, 'b')
    assert.strictEqual(qs.find((q) => q.id === 'q2').answer, null)
    assert.strictEqual(qs.find((q) => q.id === 'q3').answer.text, 'ship it')
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('served: a card already answered is refused by name; the others still land', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    await fetch(srv.base + 'feat-alpha/answer', form({ 'option.q1': 'a' }))
    const r = await fetch(srv.base + 'feat-alpha/answer', form({ 'option.q1': 'b', 'option.q2': 'eu' }))
    assert.strictEqual(r.status, 303)
    assert.match(r.headers.get('location'), /err=/)
    const qs = s.read().questions
    assert.strictEqual(qs.find((q) => q.id === 'q1').answer.option, 'a', 'first answer wins')
    assert.strictEqual(qs.find((q) => q.id === 'q2').answer.option, 'eu')
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('served: a Send with every card blank records nothing and says so', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    const r = await fetch(srv.base + 'feat-alpha/answer', form({ 'text.q1': '', 'text.q2': '', 'text.q3': '' }))
    assert.strictEqual(r.status, 303)
    assert.match(r.headers.get('location'), /err=/)
    assert.ok(s.read().questions.every((q) => q.answer === null))
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('served: a JSON batch gets each code back', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    const r = await fetch(srv.base + 'feat-alpha/answer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answers: [{ id: 'q1', option: 'a' }, { id: 'q3', text: 'fine' }] }),
    })
    assert.strictEqual(r.status, 200)
    const body = await r.json()
    assert.deepStrictEqual(body.answers.map((a) => a.id), ['q1', 'q3'])
    assert.ok(body.answers.every((a) => /^\d{6}$/.test(a.code)))
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('served: a single JSON answer is unchanged', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    const r = await fetch(srv.base + 'feat-alpha/answer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'q2', option: 'eu' }) })
    assert.strictEqual(r.status, 200)
    const body = await r.json()
    assert.strictEqual(body.id, 'q2')
  } finally {
    await srv.close()
    s.cleanup()
  }
})
