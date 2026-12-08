'use strict'

/**
 * Questions a skill puts to the reader part-way through a run, answered from
 * the spec's page or in the terminal tab (feat-spec-page-questions).
 *
 * `<spec>.questions.json` sits beside the review page's other sidecars. A
 * question has an id, its text, its options, whether free text is allowed and
 * when it was asked. Its answer, once there is one, carries a six-digit code,
 * where it came from (`page` or `tab`) and whether the agent has claimed it.
 *
 * THE SAME RULES AS A PASS, because an answer is text that arrived through a
 * browser and an agent acts on it:
 *
 * - The wait window decides which answer is this sitting's; two in one window
 *   are never chosen between (`passesSince`, `waitForPass`).
 * - The first answer to a question wins. A second is refused, never merged.
 * - A store that will not parse holds somebody's questions: it is reported,
 *   and nothing is claimed from it or written over it.
 *
 * An answer typed in the tab is recorded as already claimed: the agent that
 * recorded it is the one that has it, so it never wakes a wait.
 */

const { readSidecar, writeSidecar } = require('./sidecar.js')
const { mintPendingCode, PENDING_CODE_LENGTH } = require('./review.js')

const QUESTIONS_VERSION = 1
const QUESTIONS_SUFFIX = '.questions.json'
const MAX_QUESTION = 2000
const MAX_OPTIONS = 8
const MAX_LABEL = 200
const MAX_ANSWER = 4000

function questionsPath(outPath) {
  return outPath.replace(/\.html$/, '') + QUESTIONS_SUFFIX
}

function emptyQuestions(specFolder) {
  return { version: QUESTIONS_VERSION, spec: specFolder, questions: [] }
}

/** Never throws. `corrupt` is reported, never read as empty. */
function readQuestions(outPath, specFolder) {
  return readSidecar(
    questionsPath(outPath),
    () => emptyQuestions(specFolder),
    (parsed) => ({
      version: parsed.version || QUESTIONS_VERSION,
      spec: parsed.spec || specFolder,
      questions: Array.isArray(parsed.questions) ? parsed.questions.filter((q) => q && typeof q === 'object') : [],
    }),
  )
}

function writeQuestions(outPath, store) {
  return writeSidecar(questionsPath(outPath), store)
}

const isText = (s) => typeof s === 'string' && s.trim().length > 0

/**
 * Shape a question as a skill hands it over. Pure.
 * Options may be strings or `{ value, label }`; a string is both.
 * @returns {{ ok: true, question: object } | { ok: false, reason: string }}
 */
function validateQuestion(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'a question is a JSON object' }
  if (!isText(raw.text)) return { ok: false, reason: 'a question needs its text' }
  if (raw.text.length > MAX_QUESTION) return { ok: false, reason: `the question is longer than ${MAX_QUESTION} characters` }
  const given = raw.options === undefined ? [] : raw.options
  if (!Array.isArray(given)) return { ok: false, reason: 'options is a list' }
  if (given.length > MAX_OPTIONS) return { ok: false, reason: `at most ${MAX_OPTIONS} options` }
  const options = []
  for (const o of given) {
    const opt = typeof o === 'string' ? { value: o, label: o } : o && typeof o === 'object' ? { value: o.value, label: o.label ?? o.value, hint: o.hint } : null
    if (!opt || !isText(opt.value) || !isText(opt.label)) return { ok: false, reason: 'each option needs a value and a label' }
    if (opt.value.length > MAX_LABEL || opt.label.length > MAX_LABEL) return { ok: false, reason: `an option is longer than ${MAX_LABEL} characters` }
    if (opt.hint !== undefined && (typeof opt.hint !== 'string' || opt.hint.length > MAX_QUESTION)) return { ok: false, reason: 'an option\'s hint is text, bounded' }
    if (options.some((x) => x.value === opt.value)) return { ok: false, reason: `option "${opt.value}" is listed twice` }
    options.push(isText(opt.hint) ? { value: opt.value, label: opt.label, hint: opt.hint.trim() } : { value: opt.value, label: opt.label })
  }
  const free = raw.free === true
  if (!options.length && !free) return { ok: false, reason: 'a question needs options, or free text allowed' }
  if (raw.detail !== undefined && (typeof raw.detail !== 'string' || raw.detail.length > MAX_QUESTION)) return { ok: false, reason: 'detail is text, bounded' }
  const question = { text: raw.text.trim(), options, free }
  if (isText(raw.detail)) question.detail = raw.detail.trim()
  return { ok: true, question }
}

/** The next id: `q1`, `q2`, … never reused within a store. Pure. */
function nextId(store) {
  let max = 0
  for (const q of store.questions) {
    const m = /^q(\d+)$/.exec(q.id || '')
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `q${max + 1}`
}

/** Add a validated question. Pure. */
function addQuestion(store, question, { at }) {
  const id = nextId(store)
  const q = { id, ...question, askedAt: at, answer: null }
  return { store: { ...store, questions: [...store.questions, q] }, question: q }
}

/**
 * Record an answer. Pure. The first answer wins; every refusal leaves the
 * store as it was and says why.
 *
 * `option` is one of the question's values; `text` is free text, allowed only
 * where the question says so. Exactly one of the two.
 */
function answerQuestion(store, { id, option = null, text = null, at, via = 'page' }, mint = mintPendingCode) {
  const refuse = (reason) => ({ ok: false, reason, store })
  const i = store.questions.findIndex((q) => q.id === id)
  if (i === -1) return refuse(`no question ${id}`)
  const q = store.questions[i]
  if (q.answer) return refuse(`${id} is already answered`)
  const hasOption = option !== null && option !== undefined && option !== ''
  const hasText = text !== null && text !== undefined && String(text).trim() !== ''
  // An option may carry a note; text alone is an answer in the reader's own
  // words, and only where the question allows it.
  if (!hasOption && !hasText) return refuse('answer with one of the options, or with text')
  if (hasOption && !q.options.some((o) => o.value === option)) return refuse(`"${String(option).slice(0, 60)}" is not one of ${id}'s options`)
  if (!hasOption && !q.free) return refuse(`${id} takes one of its options, not free text`)
  if (hasText && String(text).length > MAX_ANSWER) return refuse(`the answer is longer than ${MAX_ANSWER} characters`)
  if (via !== 'page' && via !== 'tab') return refuse(`unknown source "${via}"`)
  const code = mint({ passes: heldAll(store) })
  const answer = {
    code,
    at,
    via,
    option: hasOption ? option : null,
    text: hasText ? String(text).trim() : null,
    // The tab's answer is in the agent's hands already.
    claimedAt: via === 'tab' ? at : null,
  }
  const questions = store.questions.slice()
  questions[i] = { ...q, answer }
  return { ok: true, store: { ...store, questions }, question: questions[i], code }
}

// Every answer's code, claimed or not, so a new code never repeats one.
const heldAll = (store) => store.questions.filter((q) => q.answer && q.answer.code).map((q) => ({ code: q.answer.code }))

/** The answers waiting to be claimed, as the window reads them. Pure. */
function heldAnswers(store) {
  return store.questions
    .filter((q) => q.answer && !q.answer.claimedAt)
    .map((q) => ({ code: q.answer.code, at: q.answer.at, id: q.id }))
}

/**
 * Claim one answer by its code. Pure. A code that matches nothing claims
 * nothing; there is no "the only one" fallback. Claiming twice finds nothing.
 */
function claimAnswer(store, code, { at }) {
  const i = store.questions.findIndex((q) => q.answer && q.answer.code === code && !q.answer.claimedAt)
  if (i === -1) return { question: null, store }
  const questions = store.questions.slice()
  questions[i] = { ...questions[i], answer: { ...questions[i].answer, claimedAt: at } }
  return { question: questions[i], store: { ...store, questions } }
}

const openQuestions = (store) => store.questions.filter((q) => !q.answer)

/** One question and how to answer it, as the tab shows it. Pure. */
function formatQuestion(spec, q) {
  const out = [`${q.id}: ${q.text}`]
  q.options.forEach((o, k) => out.push(`  ${k + 1}. ${o.label}${o.label === o.value ? '' : ` (${o.value})`}`))
  if (q.detail) out.splice(1, 0, `  ${q.detail}`)
  if (q.free) out.push('  or answer in your own words')
  if (q.answer) {
    const said = q.answer.option !== null ? (q.options.find((o) => o.value === q.answer.option) || {}).label || q.answer.option : q.answer.text
    out.push(`  answered ${q.answer.at} from the ${q.answer.via}: ${said}${q.answer.option !== null && q.answer.text ? ` — "${q.answer.text}"` : ''}`)
  }
  return out.join('\n') + '\n'
}

/**
 * A claimed answer as the tab shows it: the answer first, then the question
 * it answers. Found in the phone test: printing the question and its options
 * first read as the question being asked again. Pure.
 */
function formatClaimed(q) {
  const a = q.answer
  const label = a.option !== null && a.option !== undefined ? (q.options.find((o) => o.value === a.option) || {}).label || a.option : null
  const said = label ? `${label}${a.text ? ` — "${a.text}"` : ''}` : `"${a.text}"`
  const where = a.via === 'tab' ? 'the terminal' : 'the page'
  return `${q.id} answered: ${said}\n  to: ${q.text}\n  from ${where}, ${a.at}\n`
}

/** What the agent acts on once an answer is claimed. Pure. */
function answerPayload(q) {
  return {
    id: q.id,
    text: q.text,
    option: q.answer.option,
    label: q.answer.option !== null ? (q.options.find((o) => o.value === q.answer.option) || {}).label || null : null,
    answer: q.answer.text,
    via: q.answer.via,
    code: q.answer.code,
    at: q.answer.at,
  }
}

module.exports = {
  QUESTIONS_SUFFIX,
  MAX_ANSWER,
  PENDING_CODE_LENGTH,
  questionsPath,
  emptyQuestions,
  readQuestions,
  writeQuestions,
  validateQuestion,
  addQuestion,
  answerQuestion,
  heldAnswers,
  claimAnswer,
  openQuestions,
  formatQuestion,
  formatClaimed,
  answerPayload,
}
