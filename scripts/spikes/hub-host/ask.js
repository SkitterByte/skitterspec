'use strict'

/**
 * SPIKE — chore-hub-hosted-agents-spike phase 2. Throwaway.
 *
 * Carries a hosted session's AskUserQuestion and permission prompts to the
 * spec's page through `spec-env ask`, and the answer pressed there back into
 * the session. No second channel: post, `ask wait`, claim by code.
 *
 * Nobody answering means waiting with no limit, as the review wait does
 * (decision recorded in the spec). This process is the spike's own, so the
 * 2-hour cap on a session's background tasks does not apply to it.
 *
 * WHAT WOULD FOOL THIS: `ask wait` wakes on ANY answer in the window, which
 * may belong to another question open on the same page (a second session, or
 * a grill). So we never claim what woke us: we read our own question by id
 * and claim only its answer's code, leaving anyone else's unclaimed.
 */

const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { spawn } = require('node:child_process')

const REPO = path.resolve(__dirname, '..', '..', '..')
const BIN = path.join(REPO, 'node_modules', '.bin', 'skitterspec')
const MAX_DETAIL = 600

// ---- pure mapping: SDK → ask JSON, claimed answer → SDK -------------------

/** One AskUserQuestion entry → an `ask` post. */
function questionToAsk(q) {
  return {
    text: q.question,
    detail: q.header ? `From the hosted session · ${q.header}${q.multiSelect ? ' · pick one here; say others in the note' : ''}` : 'From the hosted session',
    options: (q.options || []).slice(0, 8).map((o) => ({ value: o.label, label: o.label, hint: o.description || undefined })),
    free: true,
  }
}

/** A claimed answer → the text the SDK puts in `answers[question]`. */
function answerText(claimed) {
  const picked = claimed.label || claimed.option
  if (picked && claimed.answer) return `${picked} — ${claimed.answer}`
  return picked || claimed.answer || '[No preference]'
}

/** AskUserQuestion input + one claimed answer per question → updatedInput. */
function answersToInput(input, claimedByQuestion) {
  const answers = {}
  for (const q of input.questions || []) answers[q.question] = answerText(claimedByQuestion[q.question] || {})
  return { ...input, answers }
}

function summariseInput(toolName, input) {
  let s
  if (toolName === 'Bash') s = String(input.command || '')
  else if (input && input.file_path) s = String(input.file_path)
  else s = JSON.stringify(input)
  return s.length > MAX_DETAIL ? s.slice(0, MAX_DETAIL) + '…' : s
}

/** A permission prompt → an `ask` post. */
function permissionToAsk(toolName, input) {
  return {
    text: `Allow ${toolName}?`,
    detail: summariseInput(toolName, input),
    options: [
      { value: 'allow', label: 'Allow', hint: 'This call only' },
      { value: 'allow-tool', label: `Allow ${toolName} for this run` },
      { value: 'deny', label: 'Deny' },
    ],
    free: true,
  }
}

/** A claimed permission answer → the SDK PermissionResult (+ remember flag). */
function permissionResult(claimed, input) {
  if (claimed.option === 'allow' || claimed.option === 'allow-tool') {
    return { result: { behavior: 'allow', updatedInput: input }, remember: claimed.option === 'allow-tool' }
  }
  const why = claimed.answer ? `Denied from the page: ${claimed.answer}` : 'Denied from the page.'
  return { result: { behavior: 'deny', message: why }, remember: false }
}

// ---- transport -----------------------------------------------------------

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(BIN, args, { cwd: REPO })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

function parse(out) {
  try { return JSON.parse(out.stdout) } catch { return null }
}

/**
 * Post one question and block until its own answer is claimed.
 * `exec` is injectable for tests. Returns the claimed payload.
 */
async function askOnPage(spec, question, { exec = run, log = () => {} } = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-host-')), 'q.json')
  fs.writeFileSync(file, JSON.stringify(question))
  const posted = parse(await exec(['spec-env', 'ask', spec, '--file', file, '--json']))
  if (!posted || !posted.asked) throw new Error(`spec-env ask refused the question: ${question.text}`)
  const id = posted.asked.id
  log({ asked: id, text: question.text })
  let since = posted.since
  for (;;) {
    // Look at our own question first: the answer may already be there.
    const code = await ownAnswerCode(spec, id, exec)
    if (code) {
      const got = parse(await exec(['spec-env', 'ask', spec, '--claim', code, '--json']))
      if (got && got.claimed && got.claimed.id === id) { log({ answered: id, claimed: got.claimed }); return got.claimed }
    }
    const woke = parse(await exec(['spec-env', 'ask', 'wait', spec, '--since', since, '--json']))
    if (!woke) throw new Error('spec-env ask wait gave no JSON')
    if (woke.state !== 'arrived' && woke.state !== 'ambiguous') throw new Error(`ask wait ended ${woke.state}`)
    // Something arrived. If it was another question's, leave it unclaimed for
    // its owner and wait on a later window, so the same answer cannot wake us
    // in a loop.
    if (!(await ownAnswerCode(spec, id, exec))) {
      log({ notOurs: woke.code, wanted: id })
      since = new Date().toISOString()
    }
  }
}

/** The code of our question's answer when it has one nobody has claimed. */
async function ownAnswerCode(spec, id, exec) {
  const list = parse(await exec(['spec-env', 'ask', spec, '--json']))
  const q = list && (list.questions || []).find((x) => x.id === id)
  return q && q.answer && !q.answer.claimedAt ? String(q.answer.code) : null
}

/** Serialises asks within one session, so one answer is never read as two. */
function queue() {
  let tail = Promise.resolve()
  return (fn) => {
    const next = tail.then(fn, fn)
    tail = next.catch(() => {})
    return next
  }
}

module.exports = { questionToAsk, answerText, answersToInput, permissionToAsk, permissionResult, summariseInput, askOnPage, queue }
