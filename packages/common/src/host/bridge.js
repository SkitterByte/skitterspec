'use strict'

/**
 * A hosted session's questions and permission prompts, carried to the spec's
 * page through `spec-env ask` and back (feat-hub-hosted-agents). No second
 * channel: post, `ask wait` with no limit, claim by the question's own code.
 *
 * WHAT WOULD FOOL THIS: `ask wait` wakes on ANY answer in the window, which
 * may be another question's on the same page (a second session, a grill). So
 * the bridge never claims what woke it: it reads its own question by id and
 * claims only that answer's code, leaving anyone else's unclaimed.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const MAX_DETAIL = 600

/**
 * How to run the engine: this very process's own entry, through node. Never
 * a `.bin` shim, which Windows cannot spawn without a shell (ENOENT, EINVAL
 * in the spike). `entry` is injectable for tests.
 */
function engineCommand(entry = process.argv[1]) {
  return { file: process.execPath, args: [entry] }
}

function runEngine(args, { cwd, entry } = {}) {
  const cmd = engineCommand(entry)
  return new Promise((resolve) => {
    const child = spawn(cmd.file, [...cmd.args, ...args], { cwd, windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => resolve({ status: null, stdout, stderr: String(e && e.message) }))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

const parse = (out) => {
  try {
    return JSON.parse(out.stdout)
  } catch {
    return null
  }
}

// ---- mapping: CLI prompt → ask post, claimed answer → CLI decision ---------

function questionToAsk(q) {
  return {
    text: q.question,
    detail: q.header ? `From the hosted session · ${q.header}${q.multiSelect ? ' · several apply: pick one, name the others in the note' : ''}` : 'From the hosted session',
    options: (q.options || []).slice(0, 8).map((o) => ({ value: o.label, label: o.label, hint: o.description || undefined })),
    free: true,
  }
}

function answerText(claimed) {
  const picked = claimed.label || claimed.option
  if (picked && claimed.answer) return `${picked} — ${claimed.answer}`
  return picked || claimed.answer || '[No preference]'
}

function answersToInput(input, claimedByQuestion) {
  const answers = {}
  for (const q of input.questions || []) answers[q.question] = answerText(claimedByQuestion[q.question] || {})
  return { ...input, answers }
}

function summarise(toolName, input) {
  const i = input || {}
  const s = toolName === 'Bash' ? String(i.command || '') : i.file_path ? String(i.file_path) : JSON.stringify(i)
  return s.length > MAX_DETAIL ? s.slice(0, MAX_DETAIL) + '…' : s
}

function permissionToAsk(toolName, input) {
  return {
    text: `Allow ${toolName}?`,
    detail: summarise(toolName, input),
    options: [
      { value: 'allow', label: 'Allow', hint: 'This call only' },
      { value: 'allow-tool', label: `Allow ${toolName} for this session` },
      { value: 'deny', label: 'Deny' },
    ],
    free: true,
  }
}

function permissionDecision(claimed, input) {
  if (claimed.option === 'allow' || claimed.option === 'allow-tool') {
    return { decision: { behavior: 'allow', updatedInput: input }, remember: claimed.option === 'allow-tool' }
  }
  const why = claimed.answer ? `Denied on the page: ${claimed.answer}` : 'Denied on the page.'
  return { decision: { behavior: 'deny', message: why }, remember: false }
}

// ---- transport -------------------------------------------------------------

async function ownAnswerCode(spec, id, exec) {
  const list = parse(await exec(['spec-env', 'ask', spec, '--json']))
  const q = list && (list.questions || []).find((x) => x.id === id)
  return q && q.answer && !q.answer.claimedAt ? String(q.answer.code) : null
}

/**
 * Post one question and block, with no limit, until its own answer is
 * claimed. Returns the claimed payload. `exec` is injectable for tests.
 */
async function askOnPage(spec, question, { exec, log = () => {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-host-'))
  const file = path.join(dir, 'q.json')
  fs.writeFileSync(file, JSON.stringify(question))
  try {
    const posted = parse(await exec(['spec-env', 'ask', spec, '--file', file, '--json']))
    if (!posted || !posted.asked) throw new Error(`spec-env ask refused the question: ${question.text}`)
    const id = posted.asked.id
    log({ asked: id, text: question.text })
    let since = posted.since
    for (;;) {
      const code = await ownAnswerCode(spec, id, exec)
      if (code) {
        const got = parse(await exec(['spec-env', 'ask', spec, '--claim', code, '--json']))
        if (got && got.claimed && got.claimed.id === id) {
          log({ answered: id, option: got.claimed.option })
          return got.claimed
        }
      }
      const woke = parse(await exec(['spec-env', 'ask', 'wait', spec, '--since', since, '--json']))
      if (!woke) throw new Error('spec-env ask wait gave no answer it could read')
      if (woke.state !== 'arrived' && woke.state !== 'ambiguous') throw new Error(`ask wait ended ${woke.state}`)
      // Another question's answer woke us: leave it for its owner and wait on
      // a later window, so the same answer cannot wake us in a loop.
      if (!(await ownAnswerCode(spec, id, exec))) since = new Date().toISOString()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** Runs asks one at a time, so one answer is never read as two. */
function queue() {
  let tail = Promise.resolve()
  return (fn) => {
    const next = tail.then(fn, fn)
    tail = next.catch(() => {})
    return next
  }
}

module.exports = {
  engineCommand,
  runEngine,
  questionToAsk,
  answerText,
  answersToInput,
  summarise,
  permissionToAsk,
  permissionDecision,
  askOnPage,
  queue,
}
