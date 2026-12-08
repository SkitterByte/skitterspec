'use strict'

/**
 * Questions put to the reader part-way through a run (feat-spec-page-questions
 * phase 1): posted, answered once, waited on and claimed once, through the
 * engine and through the real CLI over a real repo.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting only that an answer
 * can be claimed. The refusals are the point — a second answer, an option the
 * question never offered, two answers in one window, a store that will not
 * parse — because each is a way for the agent to act on something nobody
 * meant as the answer. Timestamps are computed, never written in.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ask = require('../src/env/ask.js')
const { waitForPass, passesSince } = require('../src/env/review.js')
const { run } = require('../src/cli.js')

const iso = (msFromNow = 0) => new Date(Date.now() + msFromNow).toISOString()
const seq = (codes) => () => codes.shift()
const Q = { text: 'Ship it now?', options: ['yes', { value: 'no', label: 'Not yet' }], free: false }

function asked(raw = Q, at = iso(-60000)) {
  const v = ask.validateQuestion(raw)
  assert.ok(v.ok, v.reason)
  return ask.addQuestion(ask.emptyQuestions('feat-x'), v.question, { at }).store
}

// ── the engine ────────────────────────────────────────────────────────────────

test('a question is validated: text, options or free text, bounded', () => {
  assert.strictEqual(ask.validateQuestion({ text: '', options: ['a'] }).ok, false)
  assert.strictEqual(ask.validateQuestion({ text: 'q?' }).ok, false, 'no options and no free text')
  assert.strictEqual(ask.validateQuestion({ text: 'q?', options: ['a', 'a'] }).ok, false, 'duplicate option')
  assert.strictEqual(ask.validateQuestion({ text: 'x'.repeat(2001), free: true }).ok, false)
  assert.strictEqual(ask.validateQuestion({ text: 'q?', options: Array.from({ length: 9 }, (_, i) => `o${i}`) }).ok, false)
  const ok = ask.validateQuestion({ text: ' q? ', detail: 'Blocks phase 6.', options: ['a', { value: 'b', label: 'Bee', hint: 'Recommended' }], free: true })
  assert.deepStrictEqual(ok.question, { text: 'q?', options: [{ value: 'a', label: 'a' }, { value: 'b', label: 'Bee', hint: 'Recommended' }], free: true, detail: 'Blocks phase 6.' })
})

test('ids count up and are never reused', () => {
  let store = asked()
  store = ask.addQuestion(store, ask.validateQuestion(Q).question, { at: iso() }).store
  assert.deepStrictEqual(store.questions.map((q) => q.id), ['q1', 'q2'])
})

test('an answer must be a listed option, or free text where allowed, and bounded', () => {
  const store = asked()
  const at = iso()
  assert.match(ask.answerQuestion(store, { id: 'q9', option: 'yes', at }).reason, /no question q9/)
  assert.match(ask.answerQuestion(store, { id: 'q1', option: 'maybe', at }).reason, /not one of q1's options/)
  assert.match(ask.answerQuestion(store, { id: 'q1', text: 'sure', at }).reason, /not free text/)
  assert.match(ask.answerQuestion(store, { id: 'q1', at }).reason, /one of the options, or with text/)
  // A note rides along with an option, even where free text is not allowed.
  const noted = ask.answerQuestion(store, { id: 'q1', option: 'yes', text: ' and redirect it ', at })
  assert.deepStrictEqual([noted.question.answer.option, noted.question.answer.text], ['yes', 'and redirect it'])
  const free = asked({ text: 'Why?', free: true })
  assert.match(ask.answerQuestion(free, { id: 'q1', text: 'x'.repeat(4001), at }).reason, /longer than 4000/)
  const ok = ask.answerQuestion(store, { id: 'q1', option: 'no', at }, seq(['123456']))
  assert.ok(ok.ok)
  assert.deepStrictEqual(ask.answerPayload(ok.question), { id: 'q1', text: 'Ship it now?', option: 'no', label: 'Not yet', answer: null, via: 'page', code: '123456', at })
})

test('the first answer wins; a second is refused, never merged', () => {
  const first = ask.answerQuestion(asked(), { id: 'q1', option: 'yes', at: iso(), via: 'tab' })
  const second = ask.answerQuestion(first.store, { id: 'q1', option: 'no', at: iso(), via: 'page' })
  assert.strictEqual(second.ok, false)
  assert.match(second.reason, /already answered/)
  assert.strictEqual(second.store.questions[0].answer.option, 'yes')
})

test('a tab answer is claimed already, so it never wakes a wait', () => {
  const since = iso(-1000)
  const res = ask.answerQuestion(asked(), { id: 'q1', option: 'yes', at: iso(), via: 'tab' })
  assert.deepStrictEqual(ask.heldAnswers(res.store), [])
  assert.deepStrictEqual(passesSince(res.store, since, ask.heldAnswers).codes, [])
})

test('a page answer is claimed once, by its code, and never by a near miss', () => {
  const res = ask.answerQuestion(asked(), { id: 'q1', option: 'yes', at: iso() }, seq(['000042']))
  assert.strictEqual(ask.claimAnswer(res.store, '000043', { at: iso() }).question, null)
  const claimed = ask.claimAnswer(res.store, '000042', { at: iso() })
  assert.strictEqual(claimed.question.id, 'q1')
  assert.strictEqual(ask.claimAnswer(claimed.store, '000042', { at: iso() }).question, null, 'claiming twice finds nothing')
})

test('the window: answers before it are not this sitting\'s, and two in it are a count, not a pick', () => {
  let store = asked()
  store = ask.addQuestion(store, ask.validateQuestion(Q).question, { at: iso(-60000) }).store
  const before = ask.answerQuestion(store, { id: 'q1', option: 'yes', at: iso(-30000) }, seq(['111111'])).store
  const since = iso(-10000)
  assert.deepStrictEqual(passesSince(before, since, ask.heldAnswers).codes, [], 'an older answer is not swept up')
  const both = ask.answerQuestion(before, { id: 'q2', option: 'no', at: iso() }, seq(['222222'])).store
  assert.deepStrictEqual(passesSince(both, since, ask.heldAnswers).codes, ['222222'])
  const more = ask.addQuestion(both, ask.validateQuestion(Q).question, { at: iso() }).store
  const two = ask.answerQuestion(more, { id: 'q3', option: 'yes', at: iso() }, seq(['333333'])).store
  assert.strictEqual(passesSince(two, since, ask.heldAnswers).codes.length, 2)
})

test('the wait returns when an answer arrives mid-flight, and not before', async () => {
  const since = iso(-1000)
  let store = asked()
  let polls = 0
  const result = await waitForPass(
    () => {
      polls++
      if (polls === 3) store = ask.answerQuestion(store, { id: 'q1', option: 'yes', at: iso() }, seq(['654321'])).store
      return { pending: store, corrupt: false }
    },
    since,
    { sleep: async () => {}, itemsOf: ask.heldAnswers },
  )
  assert.deepStrictEqual(result, { state: 'arrived', code: '654321' })
  assert.strictEqual(polls, 3)
})

test('stays silent: no questions, an answered-and-claimed one, and a corrupt store are not answers', async () => {
  const since = iso(-1000)
  const answered = ask.answerQuestion(asked(), { id: 'q1', option: 'yes', at: iso() }, seq(['777777']))
  const claimed = ask.claimAnswer(answered.store, '777777', { at: iso() }).store
  for (const read of [
    () => ({ pending: ask.emptyQuestions('feat-x'), corrupt: false }),
    () => ({ pending: claimed, corrupt: false }),
    () => ({ pending: ask.emptyQuestions('feat-x'), corrupt: true }),
  ]) {
    const r = await waitForPass(read, since, { sleep: async () => {}, timeoutMs: 0, itemsOf: ask.heldAnswers })
    assert.deepStrictEqual(r, { state: 'timeout' })
  }
})

test('the store: missing reads empty, an empty file reads corrupt, never empty', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-ask-'))
  try {
    const out = path.join(dir, 'feat-x.html')
    const missing = ask.readQuestions(out, 'feat-x')
    assert.deepStrictEqual([missing.present, missing.corrupt, missing.store.questions], [false, false, []])
    fs.writeFileSync(ask.questionsPath(out), '')
    assert.strictEqual(ask.readQuestions(out, 'feat-x').corrupt, true)
    ask.writeQuestions(out, asked())
    assert.strictEqual(ask.readQuestions(out, 'feat-x').store.questions[0].id, 'q1')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ── the CLI, over a real repo ────────────────────────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

async function cli(argv) {
  const orig = process.stdout.write
  const code = process.exitCode
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  const exit = process.exitCode
  process.exitCode = code
  return { out, exit }
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-ask-cli-')))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  w('specs/.core/env.config.json', JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, guards: { baseIsLandingZone: true } }))
  w('.gitignore', '/.spec-env/\n')
  w('specs/in-progress/feat-x/00-overview.md', '# X\n\n> **Type:** Feature\n')
  w('q.json', JSON.stringify({ text: 'Which way?', options: ['left', 'right'] }))
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  return dir
}

test('cli: ask, then a page answer in the window is claimed once with --claim-since', async () => {
  const dir = scaffold()
  try {
    const posted = await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--json', '--dir', dir])
    assert.strictEqual(posted.exit, undefined, posted.out)
    const { asked: q, since } = JSON.parse(posted.out)
    assert.strictEqual(q.id, 'q1')

    // The page's half, through the engine: phase 2 puts it behind the server.
    const out = path.join(dir, '.spec-env', 'reviews', 'feat-x.html')
    const r = ask.readQuestions(out, 'feat-x')
    ask.writeQuestions(out, ask.answerQuestion(r.store, { id: 'q1', option: 'right', at: iso() }).store)

    const claim = await cli(['spec-env', 'ask', 'feat-x', '--claim-since', since, '--json', '--dir', dir])
    const got = JSON.parse(claim.out).claimed
    assert.deepStrictEqual([got.id, got.option, got.via], ['q1', 'right', 'page'])

    const again = await cli(['spec-env', 'ask', 'feat-x', '--claim-since', since, '--dir', dir])
    assert.match(again.out, /no answer has arrived since .* nothing claimed/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: a tab answer closes the question, and a later answer is refused', async () => {
  const dir = scaffold()
  try {
    await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--dir', dir])
    const tab = await cli(['spec-env', 'ask', 'answer', 'feat-x', 'q1', '--option', 'left', '--dir', dir])
    assert.match(tab.out, /q1 answered from the tab; it is closed on the page/)
    const late = await cli(['spec-env', 'ask', 'answer', 'feat-x', 'q1', '--option', 'right', '--dir', dir])
    assert.strictEqual(late.exit, 1)
    assert.match(late.out, /already answered; nothing recorded/)
    const list = await cli(['spec-env', 'ask', 'feat-x', '--dir', dir])
    assert.match(list.out, /no open questions/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: a corrupt store is reported, and nothing is asked over it or claimed from it', async () => {
  const dir = scaffold()
  try {
    const store = path.join(dir, '.spec-env', 'reviews', 'feat-x.questions.json')
    fs.mkdirSync(path.dirname(store), { recursive: true })
    fs.writeFileSync(store, '{ not json')
    const posted = await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--dir', dir])
    assert.strictEqual(posted.exit, 1)
    assert.match(posted.out, /not readable JSON .* nothing was changed/)
    assert.strictEqual(fs.readFileSync(store, 'utf8'), '{ not json')
    const claim = await cli(['spec-env', 'ask', 'feat-x', '--claim-since', iso(-60000), '--dir', dir])
    assert.match(claim.out, /not readable JSON/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: ask wait refuses with no window, and returns on a timeout with nothing claimed', async () => {
  const dir = scaffold()
  try {
    const none = await cli(['spec-env', 'ask', 'wait', 'feat-x', '--dir', dir])
    assert.strictEqual(none.exit, 1)
    assert.match(none.out, /--since <iso> is required/)
    const t = await cli(['spec-env', 'ask', 'wait', 'feat-x', '--since', iso(-1000), '--timeout', '0', '--json', '--dir', dir])
    assert.strictEqual(JSON.parse(t.out).state, 'timeout')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: two answers in one window refuse a plain claim, and --all claims each to its own question', async () => {
  const dir = scaffold()
  try {
    const since = iso(-1000)
    await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--dir', dir])
    await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--dir', dir])
    await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--dir', dir])
    const out = path.join(dir, '.spec-env', 'reviews', 'feat-x.html')
    let store = ask.readQuestions(out, 'feat-x').store
    store = ask.answerQuestion(store, { id: 'q1', option: 'left', at: iso() }).store
    store = ask.answerQuestion(store, { id: 'q2', option: 'right', at: iso() }).store
    ask.writeQuestions(out, store)

    const plain = await cli(['spec-env', 'ask', 'feat-x', '--claim-since', since, '--dir', dir])
    assert.match(plain.out, /2 answers arrived in that window .* --all for a batch/)
    assert.strictEqual(ask.heldAnswers(ask.readQuestions(out, 'feat-x').store).length, 2, 'the refusal claimed nothing')

    const all = JSON.parse((await cli(['spec-env', 'ask', 'feat-x', '--claim-since', since, '--all', '--json', '--dir', dir])).out)
    assert.deepStrictEqual(all.claimed.map((a) => [a.id, a.option]).sort(), [['q1', 'left'], ['q2', 'right']])
    assert.deepStrictEqual(all.open, ['q3'])
    const again = await cli(['spec-env', 'ask', 'feat-x', '--claim-since', since, '--all', '--dir', dir])
    assert.match(again.out, /no answer has arrived since/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Found in the phone test: the claim printed the question and its options
// first, which read as the question being asked again.
test('a claim prints the answer first, never the options again', async () => {
  const dir = scaffold()
  try {
    const since = iso(-1000)
    await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--dir', dir])
    const out = path.join(dir, '.spec-env', 'reviews', 'feat-x.html')
    ask.writeQuestions(out, ask.answerQuestion(ask.readQuestions(out, 'feat-x').store, { id: 'q1', option: 'right', text: 'and soon', at: iso() }).store)
    const claim = await cli(['spec-env', 'ask', 'feat-x', '--claim-since', since, '--dir', dir])
    const lines = claim.out.split('\n')
    assert.match(lines[1], /^q1 answered: right — "and soon"$/)
    assert.match(lines[2], /^ {2}to: Which way\?$/)
    assert.match(lines[3], /^ {2}from the page, /)
    assert.doesNotMatch(claim.out, /1\. left/, 'the options are not listed again')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

