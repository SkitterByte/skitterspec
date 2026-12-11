'use strict'

/**
 * The spec page: one page per spec, served by the review server, with tabs for
 * what the spec needs and what it has done (feat-spec-page-questions phase 2).
 *
 * Tab order is decision 22's: the tabs that may need the reader first
 * (Steps, Questions, Review), a divider, then the record (Summary, History).
 * Spec (phase 6) sits between them. Steps shows only while a step is open. The bare
 * address opens on the first tab that needs the reader: steps a phase in
 * progress is stopped at, else an open question, else the review.
 *
 * Review is the diff page as it always was, with the tab strip on top. The
 * other tabs are their own small pages in the hub's design (`assets/hub`
 * tokens plus `assets/review/spec.css`), each a plain link away. A question
 * and a step's result are forms, so either can be sent with script off; the
 * Steps tab's only script is Copy.
 *
 * EVERY VALUE IS ESCAPED. Questions, answers, report rows and notes are text
 * that arrived through a file or a browser, never markup.
 *
 * History is derived, never stored (decision 8): the report sidecar's phases,
 * the decisions in the notes, and the answered questions.
 */

const fs = require('node:fs')
const path = require('node:path')

const ASSETS = path.join(__dirname, '..', '..', 'assets')
const { labelOf } = require('./manual.js')
const { liveScript } = require('../live.js')

const TABS = ['steps', 'questions', 'review', 'summary', 'spec', 'history']
const LABELS = { steps: 'Steps', questions: 'Questions', review: 'Review', summary: 'Summary', spec: 'Spec', history: 'History' }
// "Since you were here" shows after this long away (decision 28).
const AWAY_MS = 2 * 60 * 60 * 1000

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// `code` and **bold**, applied to escaped text, as the report block does.
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code class="mono">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')

/** Which tab a request shows. Pure. An unknown name falls back to the default. */
function pickTab(asked, { openQuestions = 0, openSteps = 0, stepsNeed = false } = {}) {
  if (TABS.includes(asked) && (asked !== 'steps' || openSteps > 0)) return asked
  if (stepsNeed && openSteps > 0) return 'steps'
  return openQuestions > 0 ? 'questions' : 'review'
}

function when(at) {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime())) return 'at an unknown time'
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

/** The tab strip. `hrefFor(tab)` builds each link. Pure. */
function tabsHtml(active, { openQuestions = 0, openSteps = 0, hrefFor = (t) => `?tab=${t}` } = {}) {
  // Steps is drawn only while a step is open: a spec with none has no tab.
  const items = TABS.filter((t) => t !== 'steps' || openSteps > 0).map((t) => {
    const n = t === 'questions' ? openQuestions : t === 'steps' ? openSteps : 0
    const count = n ? `<b>${n}</b>` : ''
    const cls = ['tab', t === active ? 'on' : '', t === 'summary' ? 'gap' : ''].filter(Boolean).join(' ')
    const current = t === active ? ' aria-current="page"' : ''
    return `<a class="${cls}" href="${esc(hrefFor(t))}"${current}>${LABELS[t]}${count}</a>`
  })
  return `<nav class="spec-tabs" aria-label="Spec sections" data-live="tabs">${items.join('')}</nav>`
}

// ── Questions ────────────────────────────────────────────────────────────────

// ONE FORM FOR EVERY OPEN QUESTION (feat-hub-hosted-agents phase 1). Each
// card's fields are named by its question (`option.<id>`, `text.<id>`), so
// one Send carries every choice made and a card left blank stays open. A form
// per card reloaded the page on each Send and cleared what the reader had
// picked on the others. No card is required: the server answers the cards
// that carry something and refuses a Send that carries nothing.
function optionsHtml(q) {
  return q.options
    .map(
      (o) =>
        `<label class="opt"><input type="radio" name="option.${esc(q.id)}" value="${esc(o.value)}">` +
        `<span class="r" aria-hidden="true"></span><div><strong>${esc(o.label)}</strong>` +
        (o.hint ? `<span class="small muted">${esc(o.hint)}</span>` : '') +
        `</div></label>`,
    )
    .join('')
}

function openQuestionHtml(q) {
  const textLabel = q.options.length ? (q.free ? 'Add a note, or answer in your own words' : 'Add a note') : 'Your answer'
  return [
    `<section class="q stack g16" data-q="${esc(q.id)}">`,
    `<div class="line"><span class="chip needs">Question</span><span class="small muted">asked ${esc(when(q.askedAt))}</span></div>`,
    `<h2 class="t-head">${esc(q.text)}</h2>`,
    q.detail ? `<p class="muted">${esc(q.detail)}</p>` : '',
    q.options.length ? `<fieldset class="stack g8"><legend class="sr">Options</legend>${optionsHtml(q)}</fieldset>` : '',
    `<div class="stack g4"><label class="t-label" for="t-${esc(q.id)}">${textLabel}</label>`,
    `<textarea class="in" id="t-${esc(q.id)}" name="text.${esc(q.id)}" rows="2" maxlength="4000"></textarea></div>`,
    '</section>',
  ].join('')
}

function sendHtml(n) {
  return `<div class="qs-send stack g4" data-live-anchor><button class="btn pri full" type="submit">${n === 1 ? 'Send' : 'Send answers'}</button>` +
    (n > 1 ? '<p class="small muted">Sends every question you have answered. Any left blank stay open.</p>' : '') +
    '</div>'
}

function answeredHtml(q) {
  const a = q.answer
  const label = a.option !== null && a.option !== undefined ? (q.options.find((o) => o.value === a.option) || {}).label || a.option : null
  const where = a.via === 'tab' ? 'in the terminal' : 'on this page'
  const read = a.via === 'page' ? (a.claimedAt ? `. Read by the agent ${esc(when(a.claimedAt))}` : '. Not read yet') : ''
  return [
    '<div class="ans">',
    `<strong>${esc(q.text)}</strong>`,
    label ? `<div class="line"><span class="chip done">${esc(label)}</span></div>` : '',
    a.text ? `<div>“${esc(a.text)}”</div>` : '',
    `<div class="small muted">Answered ${where}, ${esc(when(a.at))}${read}</div>`,
    '</div>',
  ].join('')
}

/** The Questions tab. `action` is where an answer is POSTed. Pure. */
function questionsPane(store, { action, error = null } = {}) {
  const questions = (store && store.questions) || []
  const open = questions.filter((q) => !q.answer)
  const answered = questions.filter((q) => q.answer).sort((a, b) => String(b.answer.at).localeCompare(String(a.answer.at)))
  const parts = []
  if (error) parts.push(`<p class="state fail" role="alert">${esc(error)}</p>`)
  if (!open.length) parts.push('<p class="state">Nothing is open. A question a skill asks while it runs shows here.</p>')
  else parts.push(`<form class="qs stack g16" method="post" action="${esc(action)}">${open.map(openQuestionHtml).join('')}${sendHtml(open.length)}</form>`)
  if (answered.length) parts.push(`<section class="stack g8"><h2 class="t-head">Answered</h2><div class="list">${answered.map(answeredHtml).join('')}</div></section>`)
  return parts.join('')
}

// ── Steps ────────────────────────────────────────────────────────────────────
//
// Every open manual step of the spec, in phase order, and each phase's open
// proof (phase 5). On a phone a step is one screen, reached from the index; on
// a desktop the index sits beside it (decision 23). A result and Done are plain
// form posts to `<spec>/step`, so the tab works with script off; the only
// script is Copy, shown where the clipboard can be written (decision 26).

const STEP_RESULT_NOTE = 'Saved with the spec and committed, so leave out secrets.'

function stepHref(phase, step) {
  return `?tab=steps&step=${phase}.${step === 0 ? 'P' : step}`
}

/** `?step=5.2` or `5.P` as `{ phase, step }` (step 0 the proof), else null. Pure. */
function parseStepRef(ref) {
  const m = /^(\d{1,3})\.(\d{1,4}|P)$/i.exec(String(ref || ''))
  return m ? { phase: Number(m[1]), step: /^p$/i.test(m[2]) ? 0 : Number(m[2]) } : null
}

function copyBlock(body, label, title = '') {
  return (
    `<div class="ex-h">${title ? `<strong>${esc(title)}</strong>` : ''}<span class="lang">${esc(label)}</span>` +
    '<button class="btn push" type="button" data-copy hidden>Copy</button></div>' +
    `<pre class="sc">${esc(body)}</pre>`
  )
}

function hidden(fields) {
  return Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join('')
}

const PROBLEM_SCRIPT = ['error', 'cannot', 'off']
const PROBLEM_PERSON = ['no', 'different', 'changed']

// Where a sent press stands (decision 25): sent, then read by the agent, then
// its verdict. A draft is the browser's alone, so the page script marks it.
function stateHtml(e) {
  if (e.verdict) {
    const word = { pass: 'Pass.', fail: 'Fail.', problem: 'Not a fail.' }[e.verdict.kind] || ''
    return `<p class="vd ${esc(e.verdict.kind)}"><strong>${word}</strong> ${esc(e.verdict.why)} <span class="small muted">The agent, ${esc(when(e.verdict.at))}</span></p>`
  }
  if (e.claimedAt) return `<p class="small muted">Read by the agent ${esc(when(e.claimedAt))}; it is checking it.</p>`
  return '<p class="small muted">Sent. The agent reads it when its run next looks.</p>'
}

function sentHtml(entries) {
  const { PROBLEM_REASONS } = require('./steps.js')
  return entries
    .filter((e) => e.kind === 'result' || e.kind === 'problem')
    .map((e) => {
      const head =
        e.kind === 'problem'
          ? `Problem, sent ${esc(when(e.at))}: ${esc((PROBLEM_REASONS[e.reason] || e.reason).toLowerCase())}`
          : `Result, sent ${esc(when(e.at))}${e.appliedAt ? (e.skipped ? ', not written back' : ', written to the spec') : ''}`
      return `<div class="ex-r${e.kind === 'problem' ? ' prob' : ''}"><span class="t-label">${head}</span>${e.text ? `<pre class="sent">${esc(e.text)}</pre>` : ''}${stateHtml(e)}</div>`
    })
    .join('')
}

function draftKey(action, phase, step, script) {
  return `${action}#${phase}.${step}.${script}`
}

function resultForm({ action, phase, step, script }) {
  const id = `r-${phase}-${step}-${script}`
  return (
    `<form class="stack g8" method="post" action="${esc(action)}">${hidden({ phase, step, script, kind: 'result' })}` +
    `<div class="line"><label class="t-label" for="${id}">Result</label><span class="small muted push" data-draft-note hidden>Draft, on this device</span></div>` +
    // Script 0 is the step itself: something seen, not printed.
    `<textarea class="in mono" id="${id}" name="text" rows="3" maxlength="20000" required placeholder="${script === 0 && step !== 0 ? 'Say what you saw' : 'Paste what it printed'}" data-draft="${esc(draftKey(action, phase, step, script))}"></textarea>` +
    `<div class="line"><button class="btn" type="button" data-paste hidden>Paste</button><button class="btn pri" type="submit">Send result</button></div>` +
    `<p class="small muted">${STEP_RESULT_NOTE}</p></form>`
  )
}

// "Something went wrong" (decision 24), on every step that sends something
// back. A plain form under a disclosure, so it works with script off.
function problemForm({ action, phase, step, script, person = false }) {
  const { PROBLEM_REASONS } = require('./steps.js')
  const id = `w-${phase}-${step}-${script}`
  const reasons = (person ? PROBLEM_PERSON : PROBLEM_SCRIPT)
    .map((k, i) => `<label class="opt sm"><input type="radio" name="reason" value="${k}"${i === 0 ? ' checked' : ''}><span class="r" aria-hidden="true"></span><div>${esc(PROBLEM_REASONS[k])}</div></label>`)
    .join('')
  return (
    `<details class="wrong"><summary class="btn quiet">Something went wrong</summary>` +
    `<form class="stack g8" method="post" action="${esc(action)}">${hidden({ phase, step, script, kind: 'problem' })}` +
    `<fieldset class="stack g8"><legend class="t-label">What went wrong?</legend>${reasons}</fieldset>` +
    `<label class="t-label" for="${id}">${person ? 'Say what happened' : 'Paste the error, or say what happened'}</label>` +
    `<textarea class="in mono" id="${id}" name="text" rows="3" maxlength="20000" data-draft="${esc(draftKey(action, phase, step, `w${script}`))}"></textarea>` +
    `<button class="btn pri" type="submit">Send problem</button>` +
    `<p class="small muted">The agent stops and looks at this first. The step stays open.</p></form></details>`
  )
}

// A sent result is read-only (decision 25); another is one press away.
function againHtml(args, sent) {
  return sent
    ? `<details class="again"><summary class="btn">Send a new result</summary>${resultForm(args)}</details>`
    : resultForm(args)
}

function goodHtml(text) {
  return text ? `<div class="ex-g"><span class="t-label">A good result</span><div>${inline(text)}</div></div>` : ''
}

// A message to send (decision 17, 27, `PStepMessage`): each blank a field,
// the preview filled as they are typed, and "I have sent it" posting the
// filled text. With script off the fields still post and the server fills it.
function messageHtml(p, s, entries, action) {
  const m = s.message
  const sent = entries.filter((e) => e.kind === 'sent').pop()
  if (sent) {
    return (
      `<section class="ex"><div class="ex-h"><strong>What you sent</strong><span class="small muted">${esc(when(sent.at))}</span>` +
      '<button class="btn push" type="button" data-copy hidden>Copy again</button></div>' +
      `<pre class="sc">${esc(sent.text || '')}</pre></section>`
    )
  }
  const preview = esc(m.body).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, name) => `<mark data-b="${name}">${name}</mark>`)
  const fields = m.blanks
    .map((b, i) => `<div class="stack g4"><label class="t-label" for="b-${p.n}-${s.n}-${i}">${esc(b)}</label><input class="in mono" id="b-${p.n}-${s.n}-${i}" name="blank:${esc(b)}" required data-blank="${esc(b)}"></div>`)
    .join('')
  const count = m.blanks.length ? `<p class="small muted" data-blank-count>Fill in ${m.blanks.length === 1 ? 'the blank' : `the ${m.blanks.length} blanks`}, copy, send it.</p>` : ''
  return (
    `<form class="ex stack g8" method="post" action="${esc(action)}" data-message>${hidden({ phase: p.n, step: s.n, kind: 'sent' })}` +
    `<div class="stack g8 pad-in">${count}${fields}</div>` +
    '<div class="ex-h"><strong>Message</strong><span class="lang">text</span><button class="btn push" type="button" data-copy data-needs-blanks hidden>Copy message</button></div>' +
    `<pre class="sc">${preview}</pre>` +
    `<div class="pad-in"><button class="btn pri full" type="submit" data-needs-blanks>I have sent it</button></div></form>`
  )
}

// `Waiting on: the CTO — the records are added`: who, and what to press for.
function waitingParts(text) {
  const [who, what] = String(text).split(/\s+[—–-]\s+/)
  return { who: who.trim(), what: what ? what.trim() : null }
}

// One open step's screen. Pure.
function stepScreen(p, s, entries, action) {
  const parts = []
  parts.push(`<h2 class="t-title">${inline(s.text)}</h2>`)
  const facts = []
  if (s.where) facts.push(`<dt>Where</dt><dd>${inline(s.where)}</dd>`)
  if (facts.length) parts.push(`<dl class="wd">${facts.join('')}</dl>`)
  if (s.desk) parts.push('<p class="line"><span class="chip">At the desk</span><span class="small muted">It runs a shell script, so a terminal is easier than a phone.</span></p>')
  const sentMsg = entries.some((e) => e.kind === 'sent')
  if (s.message) parts.push(messageHtml(p, s, entries, action))
  s.scripts.forEach((sc, k) => {
    const script = k + 1
    const mine = entries.filter((e) => (e.kind === 'result' || e.kind === 'problem') && e.script === script)
    if (sc.replaced) {
      parts.push(
        `<section class="ex old"><div class="ex-h"><span class="lang">${esc(labelOf(sc.lang))}</span><span class="chip push">Replaced</span></div>` +
          `<pre class="sc">${esc(sc.body)}</pre>${sentHtml(mine)}</section>`,
      )
      return
    }
    const args = { action, phase: p.n, step: s.n, script }
    parts.push(
      `<section class="ex">${copyBlock(sc.body, labelOf(sc.lang), s.scripts.filter((x) => !x.replaced).length > 1 ? `Script ${script}` : '')}` +
        (sc.result !== null
          ? goodHtml(sc.result) + sentHtml(mine) + `<div class="ex-r stack g8">${againHtml(args, mine.some((e) => e.kind === 'result'))}${problemForm(args)}</div>`
          : '') +
        '</section>',
    )
  })
  if (s.wantsResult) {
    const mine = entries.filter((e) => (e.kind === 'result' || e.kind === 'problem') && e.script === 0)
    const args = { action, phase: p.n, step: s.n, script: 0 }
    parts.push(`<section class="ex">${goodHtml(s.result)}${sentHtml(mine)}<div class="ex-r stack g8">${againHtml(args, mine.some((e) => e.kind === 'result'))}${problemForm(args)}</div></section>`)
  }
  const stepProblems = entries.filter((e) => e.kind === 'problem' && e.script === 0)
  const person = Boolean(s.message || s.waitingOn)
  if (person && !s.wantsResult) {
    if (stepProblems.length) parts.push(`<section class="ex">${sentHtml(stepProblems)}</section>`)
  }
  const done = entries.find((e) => e.kind === 'done')
  let doneLabel = 'Done'
  if (s.waitingOn) {
    const w = waitingParts(s.waitingOn)
    const since = entries.find((e) => e.kind === 'sent')
    if (!done && (!s.message || sentMsg)) {
      parts.push(
        `<div class="wait stack g4"><div class="line"><span class="chip wait">Waiting</span><strong>Waiting on ${inline(w.who)}</strong></div>` +
          (since ? `<p class="small muted">You sent the message ${esc(when(since.at))}.</p>` : '') +
          `<p class="small muted">${w.what ? `When ${esc(w.what.replace(/^./, (c) => c.toLowerCase()))}, press this.` : 'When it has happened, press this.'}</p></div>`,
      )
    }
    doneLabel = w.what ? w.what.replace(/^./, (c) => c.toUpperCase()) : 'This has happened'
  }
  // A STEP THAT ASKS FOR A RESULT HAS NO DONE (feat-turn-page). Send result
  // is how it is finished: the agent judges it, and a pass ticks it. Done
  // beside it was a way to skip the very check the step exists for.
  const asksResult = s.wantsResult || s.scripts.some((sc) => sc.result !== null && !sc.replaced)
  if (done) {
    parts.push(`<p class="state">Marked done ${esc(when(done.at))}. ${done.appliedAt ? (done.skipped ? `Not ticked: ${esc(done.skipped)}.` : 'Ticked in the spec.') : 'The agent ticks it in the spec on its next run.'}</p>`)
  } else if (asksResult) {
    const passedAll = entries.some((e) => e.kind === 'result' && e.verdict && e.verdict.kind === 'pass')
    parts.push(`<p class="small muted">${passedAll ? 'The agent passed your result; it ticks the step in the spec on its next run.' : 'Send the result. When the agent passes it, the step is done.'}</p>`)
  } else if (!(s.message && s.waitingOn && !sentMsg)) {
    // A message step that waits on someone offers its wait only once it is sent.
    parts.push(`<form method="post" action="${esc(action)}">${hidden({ phase: p.n, step: s.n, kind: 'done' })}<button class="btn ${s.message && !sentMsg ? '' : 'pri '}full" type="submit">${esc(doneLabel)}</button></form>`)
  }
  if (person && !done) parts.push(problemForm({ action, phase: p.n, step: s.n, script: 0, person: true }))
  return parts.join('')
}

// A phase's open proof as a step (`PStepProof`). Pure.
function proofScreen(p, proof, entries, action) {
  const parts = [`<div class="line"><span class="t-label">Proof, after the deploy</span><span class="chip needs push">Yours to pass</span></div>`]
  parts.push(`<h2 class="t-title">${inline(proof.hypothesis || 'Proof')}</h2>`)
  if (proof.query) {
    const q = proof.queryFile
    parts.push(
      q && !q.missing
        ? `<section class="ex">${copyBlock(q.text, labelOf(String(proof.query).split('.').pop()), proof.query)}</section>`
        : `<p class="state fail">The query file <code class="mono">${esc(proof.query)}</code> is not in the spec's folder or the repo, so it cannot be shown.</p>`,
    )
  }
  const results = entries.filter((e) => e.kind === 'result')
  const args = { action, phase: p.n, step: 0, script: 0 }
  parts.push(
    `<section class="ex">${proof.command ? copyBlock(proof.command, 'command', 'Run it') : ''}${goodHtml(proof.expected)}` +
      (proof.actual ? `<div class="ex-r"><span class="t-label">Actual, in the spec</span><div>${inline(proof.actual)}</div>${proof.evidence ? `<div class="small muted">${inline(proof.evidence)}</div>` : ''}</div>` : '') +
      sentHtml(entries) +
      `<div class="ex-r stack g8">${againHtml(args, results.length > 0)}${problemForm(args)}</div>` +
      '</section>',
  )
  const passed = entries.find((e) => e.kind === 'passed')
  const can = results.length > 0 || Boolean(proof.actual)
  parts.push(
    passed
      ? `<p class="state">Passed ${esc(when(passed.at))}. ${passed.appliedAt ? 'Ticked in the spec.' : 'The agent ticks it on its next run.'}</p>`
      : `<form class="stack g8" method="post" action="${esc(action)}">${hidden({ phase: p.n, step: 0, kind: 'passed' })}` +
          '<p class="small muted">Passing says you read the result and the change did what the spec promised. Only you can pass it.</p>' +
          `<button class="btn pri full" type="submit"${can ? '' : ' disabled'}>Passed</button>` +
          (can ? '' : '<p class="small muted">Send the result first.</p>') +
          '</form>',
  )
  return parts.join('')
}

function indexRow(p, n, text, state, focused, hint = '') {
  return (
    `<a class="row${focused ? ' on' : ''}" href="${esc(stepHref(p.n, n))}"${focused ? ' aria-current="step"' : ''}>` +
    `<span class="num${focused ? ' now' : ''}">${n === 0 ? 'P' : esc(n)}</span>` +
    `<div class="b"><span>${inline(text)}</span>${hint ? `<span class="small hint">${esc(hint)}</span>` : ''}` +
    `${state ? `<span class="small muted">${esc(state)}</span>` : ''}</div><span class="go" aria-hidden="true">›</span></a>`
  )
}

// What a row opens onto, so a list read on a phone says there is more behind
// it: the step's scripts, whether it asks for a result, and that a tap opens it.
function rowHint(s) {
  const bits = []
  if (s.scripts.length === 1) bits.push(`${labelOf(s.scripts[0].lang)} script`)
  else if (s.scripts.length > 1) bits.push(`${s.scripts.length} scripts`)
  if (s.wantsResult || s.scripts.some((sc) => sc.result)) bits.push('send its result')
  bits.push('tap to open')
  return bits.join(' · ')
}

function proofHint(proof) {
  const bits = []
  if (proof.query) bits.push('query')
  if (proof.command) bits.push('command')
  bits.push('tap to open')
  return bits.join(' · ')
}

function rowState(entries, extra = []) {
  const bits = [...extra]
  const results = entries.filter((e) => e.kind === 'result').length
  if (results) bits.push(results === 1 ? 'a result sent' : `${results} results sent`)
  if (entries.some((e) => e.kind === 'done')) bits.push('marked done')
  if (entries.some((e) => e.kind === 'passed')) bits.push('passed')
  return bits.join(' · ')
}

/**
 * The Steps tab. `guide` is `manual.guide(specDir)`, `store` the steps
 * sidecar's, `focus` the step shown (`{ phase, step }`) or null for the index.
 * Pure.
 */
function stepsPane(guide, store, { action, focus = null, error = null, corrupt = false } = {}) {
  const { entriesFor } = require('./steps.js')
  const g = guide || []
  const parts = []
  if (error) parts.push(`<p class="state fail" role="alert">${esc(error)}</p>`)
  if (corrupt) parts.push('<p class="state fail">The steps store could not be read, so nothing sent from this page is shown, and nothing can be sent. The steps are still listed.</p>')
  if (!g.length) {
    parts.push('<p class="state">No manual step is open.</p>')
    return parts.join('')
  }
  const all = []
  for (const p of g) {
    for (const s of p.steps) all.push({ p, n: s.n, s })
    if (p.proof) all.push({ p, n: 0, proof: p.proof })
  }
  const at = focus ? all.findIndex((x) => x.p.n === focus.phase && x.n === focus.step) : -1
  const ent = (x) => (corrupt ? [] : entriesFor(store, x.p.n, x.n))
  const index = g
    .map((p) => {
      const rows = all
        .filter((x) => x.p === p)
        .map((x) =>
          x.proof
            ? indexRow(p, 0, x.proof.hypothesis || 'Proof', rowState(ent(x), ['only you can pass it']), all[at] === x, proofHint(x.proof))
            : indexRow(p, x.n, x.s.text, rowState(ent(x), x.s.desk ? ['at the desk'] : []), all[at] === x, rowHint(x.s)),
        )
        .join('')
      return `<section class="stack g8"><h2 class="t-head">Phase ${esc(p.n)}${p.title ? `: ${esc(p.title)}` : ''}</h2><div class="list">${rows}</div></section>`
    })
    .join('')
  if (at === -1) {
    if (focus) parts.push('<p class="state">That step is not open any more. Here is what is.</p>')
    parts.push(`<div class="steps-wrap"><nav class="step-idx stack g16" aria-label="Steps">${index}</nav></div>`)
    return parts.join('')
  }
  const x = all[at]
  const prev = all[at - 1]
  const next = all[at + 1]
  const screen = x.proof ? proofScreen(x.p, x.proof, ent(x), action) : stepScreen(x.p, x.s, ent(x), action)
  const label = x.proof ? `Phase ${x.p.n}, proof` : `Phase ${x.p.n}, step ${x.n}`
  const foot =
    `<div class="line foot">${prev ? `<a class="btn" href="${esc(stepHref(prev.p.n, prev.n))}">Back</a>` : '<a class="btn" href="?tab=steps">All steps</a>'}` +
    (next ? `<a class="btn push" href="${esc(stepHref(next.p.n, next.n))}">${next.proof ? 'The proof' : `Step ${esc(next.n)}`}</a>` : '') +
    '</div>'
  parts.push(
    `<div class="steps-wrap has-step"><nav class="step-idx stack g16" aria-label="Steps">${index}</nav>` +
      `<article class="step-one stack g16"><div class="line"><span class="t-label">${esc(label)}</span><a class="btn quiet push" href="?tab=steps">All steps</a></div>${screen}${foot}</article></div>`,
  )
  return parts.join('')
}

// The spec page's only script (decision 26): Copy, Paste and drafts, and a
// message's blanks filling its preview (decision 27). Dependency-free, and
// none of it is needed: every box and button is a plain form control. Copy
// and Paste show only where the clipboard can be reached, which plain HTTP on
// the LAN cannot. A draft lives in this browser's localStorage, keyed by spec,
// step and script, until it is sent; it does not cross devices.
const COPY_SCRIPT = `<script>
(function () {
  var clip = navigator.clipboard && window.isSecureContext
  // COPY ON EVERY TIER (feat-agent-feed): plain http on the LAN or the
  // tailnet withholds navigator.clipboard, so a selection and
  // execCommand('copy') is the common path. A copy that fails leaves the
  // script selected and says so; it never says Copied.
  function select(pre) {
    var range = document.createRange(); range.selectNodeContents(pre)
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range)
  }
  function legacy(text) {
    var t = document.createElement('textarea')
    t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'
    document.body.appendChild(t); t.select()
    var ok = false
    try { ok = document.execCommand('copy') } catch (e) { ok = false }
    document.body.removeChild(t)
    return ok
  }
  // Wired at load and again for whatever a live swap brings in, since the
  // fresh markup draws its buttons hidden (bug-live-swap-hides-copy).
  function wire(root) {
  root.querySelectorAll('[data-copy]').forEach(function (b) {
    b.hidden = false
    var label = b.textContent
    b.addEventListener('click', function () {
      var pre = b.closest('.ex-h').nextElementSibling
      if (!pre) return
      var text = pre.textContent
      var said = function (word) { b.textContent = word; setTimeout(function () { b.textContent = label }, 2500) }
      var fallback = function () { if (legacy(text)) said('Copied'); else { select(pre); said('Copy failed \\u2014 selected, copy it by hand') } }
      if (clip) navigator.clipboard.writeText(text).then(function () { said('Copied') }, fallback)
      else fallback()
    })
  })
  if (clip && navigator.clipboard.readText) {
    root.querySelectorAll('[data-paste]').forEach(function (b) {
      b.hidden = false
      b.addEventListener('click', function () {
        var box = b.closest('form').querySelector('textarea')
        navigator.clipboard.readText().then(function (t) { box.value = t; box.dispatchEvent(new Event('input')) }, function () { b.textContent = 'Paste failed' })
      })
    })
  }
  var store = null
  try { store = window.localStorage } catch (e) {}
  root.querySelectorAll('textarea[data-draft]').forEach(function (box) {
    if (!store) return
    var key = 'skitterspec:draft:' + box.getAttribute('data-draft')
    var note = box.closest('form').querySelector('[data-draft-note]')
    var saved = store.getItem(key)
    if (saved && !box.value) {
      box.value = saved
      if (note) note.hidden = false
      var d = box.closest('details')
      if (d) d.open = true
    }
    box.addEventListener('input', function () {
      if (box.value) store.setItem(key, box.value)
      else store.removeItem(key)
      if (note) note.hidden = !box.value
    })
    box.closest('form').addEventListener('submit', function () { store.removeItem(key) })
  })
  root.querySelectorAll('form[data-message]').forEach(function (f) {
    var inputs = f.querySelectorAll('[data-blank]')
    var gated = f.querySelectorAll('[data-needs-blanks]')
    var count = f.querySelector('[data-blank-count]')
    function fill() {
      var left = 0
      inputs.forEach(function (i) {
        var v = i.value.trim()
        if (!v) left++
        f.querySelectorAll('mark').forEach(function (m) {
          if (m.getAttribute('data-b') === i.getAttribute('data-blank')) m.textContent = v || i.getAttribute('data-blank')
        })
      })
      gated.forEach(function (b) { b.disabled = left > 0 })
      if (count && inputs.length) count.textContent = left ? 'Fill in ' + left + ' of ' + inputs.length + (inputs.length === 1 ? ' blank' : ' blanks') + '. Copy and Sent turn on when every blank is filled.' : 'Every blank is filled.'
    }
    inputs.forEach(function (i) { i.addEventListener('input', fill) })
    fill()
  })
  }
  wire(document)
  document.addEventListener('live:swap', function (e) { if (e.detail && e.detail.querySelectorAll) wire(e.detail) })
})()
</script>`

// ── Summary ──────────────────────────────────────────────────────────────────

function reportTable(entry) {
  const rows = entry.rows
    .map((r) => `<tr><th scope="row">${esc(r.field)}</th><td>${inline(r.value)}${(r.more || []).map((m) => `<br>${inline(m)}`).join('')}</td></tr>`)
    .join('')
  return `<table class="rep"><tbody>${rows}</tbody></table>`
}

function phaseRows(phases) {
  if (!phases || !phases.length) return ''
  const done = phases.filter((p) => p.status === 'done').length
  const counted = phases.filter((p) => p.status !== 'cancelled')
  const segs = counted.map((p) => `<i class="${p.status === 'done' ? 'd' : p.status === 'in-progress' ? 'r' : ''}"></i>`).join('')
  const rows = phases
    .map((p) => {
      const cls = p.status === 'done' ? 'done' : p.status === 'in-progress' ? 'now' : ''
      const state = { done: 'Done', 'in-progress': 'In progress', cancelled: 'Cancelled', 'not-started': 'Not started' }[p.status] || ''
      return `<div class="row"><span class="num ${cls}">${esc(p.n)}</span><div class="b"><span${cls === 'now' ? ' class="now"' : ''}>${esc(p.title)}</span><span class="small muted">${state}</span></div></div>`
    })
    .join('')
  return (
    `<section class="stack g8"><div class="line"><h2 class="t-head">Phases</h2><span class="muted">${done} of ${counted.length} done</span></div>` +
    `<div class="segs big" role="img" aria-label="${counted.length} phases, ${done} done">${segs}</div><div class="list">${rows}</div></section>`
  )
}

function sinceHtml(events, since) {
  if (!since) return ''
  const after = events.filter((e) => String(e.at) > since)
  const body = after.length
    ? `<ul class="stack g4">${after.map((e) => `<li>${esc(e.what)} <span class="small muted">${esc(when(e.at))}</span></li>`).join('')}</ul>`
    : '<p>Nothing has changed.</p>'
  return `<section class="since stack g8"><div class="line"><h2 class="t-head">Since you were here</h2><span class="small muted push">${esc(when(since))}</span></div>${body}</section>`
}

/** The Summary tab. Pure. `since` is when this browser last looked, if long ago. */
function summaryPane({ latest = null, phases = [], events = [], since = null, openQuestions = 0 } = {}) {
  const parts = []
  if (openQuestions) parts.push(`<a class="strip" href="?tab=questions">${openQuestions === 1 ? '1 question is open' : `${openQuestions} questions are open`}</a>`)
  parts.push(sinceHtml(events, since))
  if (latest) {
    const heading = latest.phase && latest.phase !== 'current' ? `Last report, phase ${esc(latest.phase)}` : 'Last report'
    parts.push(
      `<section class="stack g8"><div class="line"><h2 class="t-head">${heading}</h2><span class="small muted">${esc(when(latest.at))}</span></div>` +
        (latest.title ? `<p>${inline(latest.title)}</p>` : '') +
        `<div class="list">${reportTable(latest)}</div></section>`,
    )
  } else {
    parts.push('<p class="state">No report has been recorded for this spec yet.</p>')
  }
  parts.push(phaseRows(phases))
  return parts.join('')
}

// ── History ──────────────────────────────────────────────────────────────────

const VERDICT_WORDS = {
  commit: 'Commit',
  'commit-continue': 'Commit & Continue',
  'commit-start': 'Commit & Start',
  'commit-land': 'Commit & Land',
  'request-changes': 'Request changes',
  continue: 'Continue',
  discuss: 'Discuss',
}

/**
 * Every event the page can tell of, newest first. Pure.
 * @returns {Array<{ at: string, kind: string, what: string, entry?: object, question?: object }>}
 */
function historyEvents({ report = null, decisions = [], questions = [] } = {}) {
  const events = []
  for (const entry of Object.values((report && report.phases) || {})) {
    if (!entry || !Array.isArray(entry.rows)) continue
    const what = entry.phase && entry.phase !== 'current' ? `Phase ${entry.phase} reported` : 'Report recorded'
    events.push({ at: entry.at, kind: 'report', what, entry })
  }
  for (const d of decisions || []) {
    if (!d || !d.verdict) continue
    events.push({ at: d.at, kind: 'verdict', what: `Verdict: ${VERDICT_WORDS[d.verdict] || d.verdict}`, note: d.note || null })
  }
  for (const q of questions || []) {
    if (!q || !q.answer) continue
    events.push({ at: q.answer.at, kind: 'answer', what: `Answered: ${q.text}`, question: q })
  }
  return events.filter((e) => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

/** The History tab. Pure. */
function historyPane(events) {
  if (!events.length) return '<p class="state">Nothing has happened on this spec that the page can show.</p>'
  const items = events.map((e) => {
    const head = `<div class="line"><strong>${esc(e.what)}</strong><span class="small muted push">${esc(when(e.at))}</span></div>`
    if (e.kind === 'report') {
      return `<div class="ev">${head}${e.entry.title ? `<p>${inline(e.entry.title)}</p>` : ''}<details><summary>Report</summary>${reportTable(e.entry)}</details></div>`
    }
    if (e.kind === 'answer') return `<div class="ev">${answeredHtml(e.question)}</div>`
    return `<div class="ev">${head}${e.note ? `<p>${esc(e.note)}</p>` : ''}</div>`
  })
  return `<div class="list">${items.join('')}</div>`
}

// ── Spec ─────────────────────────────────────────────────────────────────────
//
// The spec's own files, read from its folder on every request and drawn by the
// engine's markdown renderer (decisions 18 to 20). The overview first, then
// each phase file with its status. A file is opened by NAME, from the listing
// of the folder, never by a path; a link to another of the spec's files opens
// it here, and any other relative link is its words alone.

const DOC_NAME = /^[A-Za-z0-9][\w.-]*\.md$/

/**
 * The files the Spec tab lists, `[{ name, label, n, status }]`: the overview,
 * then the phase files in order. [] when the folder cannot be read. Never throws.
 */
function specFiles(specDir) {
  let names
  try {
    names = fs.readdirSync(specDir)
  } catch {
    return []
  }
  const out = []
  if (names.includes('00-overview.md')) out.push({ name: '00-overview.md', label: 'Overview', n: 0, status: null })
  const phases = phaseList(specDir)
  for (const name of names.filter((x) => /^\d\d-.+\.md$/.test(x) && x !== '00-overview.md').sort()) {
    const n = Number(name.slice(0, 2))
    const p = phases.find((x) => x.n === n)
    // An empty or headless phase file is named by its slug.
    const title = p && p.title && p.title !== name ? p.title : name.replace(/^\d\d-|\.md$/g, '').replace(/-/g, ' ')
    out.push({ name, label: `${n} ${title}`, n, status: p ? p.status : null })
  }
  return out
}

const STATUS_WORD = { done: 'Done', 'in-progress': 'In progress', cancelled: 'Cancelled', 'not-started': 'Not started' }

function statusDot(status) {
  if (!status) return ''
  const cls = { done: 'done', 'in-progress': 'needs', cancelled: 'none', 'not-started': '' }[status] || ''
  return `<span class="dot ${cls}" role="img" aria-label="${esc(STATUS_WORD[status] || status)}"></span>`
}

/**
 * The Spec tab. `here` is where the page is served from: `tab` for
 * `<spec>?tab=spec`, `doc` for `<spec>/doc/<file>`, which decides how a link
 * to another file is written. `file` is the name asked for; one not in the
 * folder's listing is refused and the overview shown. Pure but for reading
 * the folder.
 */
function specPane(specDir, { spec, file = null, here = 'tab' } = {}) {
  const { render } = require('./markdown.js')
  const files = specFiles(specDir)
  if (!files.length) return '<p class="state">The spec\'s files could not be read.</p>'
  const asked = file && DOC_NAME.test(file) ? files.find((f) => f.name === file) : null
  const cur = asked || files[0]
  const parts = []
  if (file && !asked) parts.push(`<p class="state fail" role="alert">This spec has no file named ${esc(file)}. Here is its overview.</p>`)
  const hrefOf = (name) => (here === 'doc' ? encodeURIComponent(name) : `${encodeURIComponent(spec)}/doc/${encodeURIComponent(name)}`)
  let text = ''
  try {
    text = fs.readFileSync(path.join(specDir, cur.name), 'utf8')
  } catch {
    parts.push(`<p class="state fail">${esc(cur.name)} could not be read.</p>`)
  }
  const { SAFE_URL } = require('./markdown.js')
  const link = (href) => {
    if (/^#[\w-]+$/.test(href)) return href
    if (SAFE_URL.test(href)) return href
    const m = /^(?:\.\/)?([^/#?]+\.md)(#[\w-]+)?$/.exec(href)
    if (m && files.some((f) => f.name === m[1])) return hrefOf(m[1]) + (m[2] || '')
    return null
  }
  const code = (body, lang) => `<section class="ex">${copyBlock(body.replace(/\n+$/, ''), labelOf(lang || 'text'))}</section>`
  const { html, headings } = render(text, { shift: 1, link, code, codeClass: 'mono', frontmatter: false, ids: true })
  const at = files.indexOf(cur)
  const next = files[at + 1]
  const list = files
    .map((f) => `<a class="fi${f === cur ? ' on' : ''}" href="${esc(hrefOf(f.name))}"${f === cur ? ' aria-current="page"' : ''}>${statusDot(f.status)}<span>${esc(f.label)}</span></a>`)
    .join('')
  const toc = headings.filter((h) => h.level === 2)
  parts.push(
    `<details class="doc-pick"><summary class="btn full"><span>${esc(cur.label)}</span><span class="muted push">File ${at + 1} of ${files.length}</span></summary>` +
      `<nav class="stack g4" aria-label="Spec files">${list}</nav></details>`,
    '<div class="doc-wrap">',
    `<nav class="doc-files stack g4" aria-label="Spec files">${list}</nav>`,
    `<article class="md">${html || '<p class="muted">This file is empty.</p>'}</article>`,
    toc.length ? `<nav class="doc-toc stack g4" aria-label="On this page"><span class="small muted">On this page</span>${toc.map((h) => `<a class="fi" href="#${h.id}">${h.html}</a>`).join('')}</nav>` : '<span></span>',
    '</div>',
    next ? `<a class="btn full doc-next" href="${esc(hrefOf(next.name))}">Next file: ${esc(next.label)}</a>` : '',
  )
  return parts.join('')
}

// ── the turn ─────────────────────────────────────────────────────────────────
//
// A POSTED TURN DECIDES WHERE A SPEC OPENS (feat-turn-page decision 2). The
// agent's message, the TurnBar, the current item open, done items folded to
// one line and later items one grey line each. Steps, Questions and Review
// stop being tabs and become items, drawn by the same parts the tabs use. The
// old record tabs sit behind "About this spec".
//
// ONLY THE CURRENT ITEM IS A FORM (decision 4). Done and later items are text
// with no controls, which matches the server's own order refusal.

const TYPE_WORDS = { question: 'Question', steps: 'Steps', message: 'Message', wait: 'Wait', proof: 'Proof', review: 'Review' }
const ABOUT_TABS = ['summary', 'spec', 'history', 'review']
const ABOUT_LABELS = { summary: 'Summary', spec: 'Spec', history: 'History', review: 'Reviews' }

/**
 * The turn the page opens on, or null for today's page. Pure. Only a turn
 * that was read and lists at least one item counts: no turn, and a turn that
 * will not parse, are today's page (decision 3), so a reader is never
 * stranded on a turn the engine cannot vouch for. A turn with nothing left
 * opens on "That's everything for now" (phase 2).
 */
function openTurn(read) {
  if (!read || read.corrupt || !read.store || !Array.isArray(read.store.items)) return null
  const t = read.store
  return t.items.some((i) => i && typeof i === 'object') ? t : null
}

// The reader's answer is with the agent: the engine's `turnStatus` says so.
const IN_FLIGHT = ['sent', 'picked-up', 'replying', 'not-picked-up']
const inFlight = (status) => Boolean(status && IN_FLIGHT.includes(status.state))

/** Where the turn is: `{ n, of, item }` for its current item, or null. Pure. */
function turnPlace(turn) {
  const items = (turn && turn.items) || []
  const k = items.findIndex((i) => i.state === 'current')
  return k === -1 ? null : { n: k + 1, of: items.length, item: items[k] }
}

/** Which view a request shows while a turn is posted: the turn, or an About tab. Pure. */
function pickTurnTab(asked) {
  return ABOUT_TABS.includes(asked) ? asked : 'turn'
}

/**
 * The strip while a turn is posted: the thread, then "About this spec" and its
 * four record views. No counts (feat-hub-thread rule 6): later items depend
 * on answers, so "2 of 3" promised a plan the page cannot keep. Pure.
 */
function turnTabsHtml(active, turn, { hrefFor = (t) => `?tab=${t}` } = {}) {
  const first = `<a class="tab${active === 'turn' ? ' on' : ''}" href="${esc(hrefFor('turn'))}"${active === 'turn' ? ' aria-current="page"' : ''}>Thread</a>`
  const rest = ABOUT_TABS.map((t, k) => {
    const cls = ['tab', t === active ? 'on' : '', k === 0 ? 'gap' : ''].filter(Boolean).join(' ')
    return `<a class="${cls}" href="${esc(hrefFor(t))}"${t === active ? ' aria-current="page"' : ''}>${ABOUT_LABELS[t]}</a>`
  })
  return `<nav class="spec-tabs" aria-label="Spec sections">${first}<span class="about-l small muted gap">About this spec</span>${rest.join('').replace(' gap"', '"')}</nav>`
}

/** BackToTurn: the bar on every About view that leads back to the thread. Pure. */
function backToTurnHtml(turn, { href = '?tab=turn' } = {}) {
  const at = turnPlace(turn)
  if (!at) return ''
  return `<div class="back2">Waiting on you: ${esc(at.item.title)}<a href="${esc(href)}">Back to the thread</a></div>`
}

function paragraphs(text) {
  return String(text)
    .split(/\n\s*\n/)
    .map((p) => `<p>${inline(p.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

const TICK = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 8.5 6.5 12 13 4.5"/></svg>'

/**
 * A time as the turn says it: `13:56 UTC` on the day it is drawn, `9 Dec
 * 13:56 UTC` before. The full stamp in a done line took three rows on a
 * phone. Pure.
 */
function shortWhen(at, now = Date.now()) {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime())) return ''
  const hm = d.toISOString().slice(11, 16) + ' UTC'
  if (d.toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10)) return hm
  return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${hm}`
}

// What was done, then what you gave and when, on a line of its own.
function doneItemHtml(i) {
  const a = i.answer
  const said = [a && a.text ? esc(a.text) : '', a && a.at ? esc(shortWhen(a.at)) : ''].filter(Boolean).join(' · ')
  return `<div class="dnr">${TICK}<div><span>${esc(i.title)}</span>${said ? `<span class="small muted">${said}</span>` : ''}</div></div>`
}

/** How long, as the Waiting box says it: `40s`, `3m`, `2h`. Pure. */
function forWords(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return `${Math.floor(s / 3600)}h`
}

const WARN = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2 1.5 13.5h13z"/><line x1="8" y1="6.5" x2="8" y2="9.5"/><line x1="8" y1="11.7" x2="8" y2="11.8"/></svg>'

/**
 * WaitingForAgent (`TWait`), or NotPickedUp (`TNotPicked`) in amber. Every
 * word of state is the engine's (decision 6): the stage from `turnStatus`,
 * the reason and the resume command from `unreadWords`. Pure.
 */
function waitingHtml(turn, status, { spec, unread = null, now = Date.now() } = {}) {
  const by = turn.by || 'the agent'
  const amber = status.state === 'not-picked-up'
  const picked = status.state === 'picked-up' || status.state === 'replying'
  const stage = (cls, name, sub, attrs = '') => `<li class="${cls}">${name}<span${attrs}>${sub}</span></li>`
  const track =
    '<ol class="trk">' +
    stage('dn', 'Sent', esc(when(status.sentAt))) +
    stage(picked ? 'dn' : '', 'Picked up', picked ? esc(when(status.since)) : amber ? 'not yet' : '') +
    (status.state === 'replying'
      ? stage('on', 'Replying', `for ${forWords(now - Date.parse(status.since))}`, ` data-since="${esc(status.since)}"`)
      : stage('', 'Replying', '')) +
    '</ol>'
  const parts = [track]
  if (amber) {
    const u = unread || { text: 'Your answer is saved. Skitterspec cannot tell whether an agent is open on it.', resume: `/spec-resume ${spec}` }
    parts.push(`<p>${esc(u.text)}</p>`)
    // No agent at all: the same command starts one, from a new session.
    const cmd = u.resume || (u.because === 'no-agent' ? `/spec-resume ${spec}` : null)
    if (cmd) parts.push(`<section class="ex">${copyBlock(cmd, u.resume ? 'in its tab' : 'in a new session in this project')}</section>`)
  } else {
    parts.push(`<p class="muted">You answered “${esc(status.item.title)}”. The next item opens when ${esc(by)} replies, and it may change because of your answer.</p>`)
  }
  parts.push('<p><a class="btn" href="?tab=turn" data-refresh>Refresh</a></p>')
  const head = amber ? `${WARN}Sent, but not picked up` : `<span class="live"></span>Waiting for ${esc(by)}`
  const sig = `${turn.turn || ''}|${status.state}`
  return `<section class="wt${amber ? ' amb' : ''}" role="status" data-poll="${esc(encodeURIComponent(spec))}/turn" data-sig="${esc(sig)}"><h2>${head}</h2>${parts.join('')}</section>`
}

// Every form in the current item comes back to the turn, not to the tab it
// was drawn for: the server reads `back=turn` and redirects there.
const backToTurn = (html) => html.replace(/(<form\b[^>]*>)/g, '$1<input type="hidden" name="back" value="turn">')

/**
 * The current item, drawn by the part its tab used. `data` carries what the
 * page read: `questions` (null when the store would not parse), `guide`
 * (`manual.guide`), `steps` (the steps store, null when corrupt) and the
 * two POST actions. Pure.
 */
function currentItemHtml(item, data) {
  const { entriesFor } = require('./steps.js')
  const r = item.ref || {}
  if (item.type === 'question') {
    if (!data.questions) return '<p class="state fail">The question store could not be read, so this question cannot be shown or answered here. Nothing was changed.</p>'
    const q = data.questions.find((x) => x.id === r.question)
    if (!q) return `<p class="state">The agent asked about ${esc(r.question)}, which is not in the question store. Answer it in the agent's tab.</p>`
    if (q.answer) return `<div class="list">${answeredHtml(q)}</div>`
    // The questions tab sends every open question in one form (feat-hub-
    // followups); the turn's current item is one question, so its form holds
    // just that one, with the same fields and one Send.
    return `<form class="qs stack g16" method="post" action="${esc(data.answerAction)}">${openQuestionHtml(q)}${sendHtml(1)}</form>`
  }
  if (item.type === 'review') {
    const phases = (r.phases || []).join(', ')
    return (
      `<h2 class="t-title">Review ${esc(item.title)}</h2>` +
      `<p class="muted">${(r.phases || []).length > 1 ? `Phases ${esc(phases)}` : `Phase ${esc(phases)}`}: the diff, its checks and the verdict buttons are on the review.</p>` +
      '<a class="btn pri full" href="?tab=review">Open the review</a>'
    )
  }
  const g = data.guide || []
  const p = g.find((x) => x.n === r.phase)
  const store = data.steps
  const ent = (n) => (store ? entriesFor(store, r.phase, n) : [])
  if (item.type === 'proof') {
    if (!p || !p.proof) return `<p class="state">The proof of phase ${esc(r.phase)} is not open any more.</p>`
    return proofScreen(p, p.proof, ent(0), data.stepAction)
  }
  const steps = r.steps || []
  return steps
    .map((n) => {
      const s = p && p.steps.find((x) => x.n === n)
      const body = s ? stepScreen(p, s, ent(n), data.stepAction) : `<p class="state">Step ${esc(n)} of phase ${esc(r.phase)} is done, or no longer open.</p>`
      return steps.length > 1 ? `<article class="stack g16"><span class="t-label">Phase ${esc(r.phase)}, step ${esc(n)}</span>${body}</article>` : body
    })
    .join('')
}


// ── the thread (feat-hub-thread) ─────────────────────────────────────────────
//
// THE SPEC PAGE IS A THREAD WITH ONE REPLY BOX. Oldest first: earlier turns
// folded to one line, the latest agent message and its report, your replies
// to it, the item waiting on you, one Next line, then the reply box. Every
// answer goes through that box; a question's options and a review's verdicts
// are chips in it.

// The diff page's table of verdicts by button set, less `discuss`: a note
// sent with no chip IS discuss (decision 3).
const VERDICT_OFFERS = {
  midrun: ['continue', 'changes'],
  authoring: ['commit-start', 'commit', 'changes'],
  refresh: ['commit', 'changes'],
  nospec: ['commit-land', 'commit', 'changes'],
  committing: ['commit', 'commit-continue', 'changes'],
  fix: ['commit', 'changes'],
  manual: ['commit', 'changes'],
  snapshot: [],
  final: ['complete', 'push', 'pr', 'changes'],
}
const CHIP_WORDS = {
  commit: 'Commit',
  'commit-continue': 'Commit & continue',
  'commit-start': 'Commit & Start',
  'commit-land': 'Commit & Land',
  complete: 'Complete',
  push: 'Push branch',
  pr: 'Open PR',
  continue: 'Continue',
  changes: 'Request changes',
  discuss: 'Discuss',
}

/** The verdicts a button set offers as chips. Pure. An unknown set is the committing one. */
function verdictChips(set) {
  return (VERDICT_OFFERS[set] || VERDICT_OFFERS.committing).slice()
}

/** A verdict's reader-facing name. Pure. */
function verdictWord(v) {
  return CHIP_WORDS[v] || String(v)
}

// The placeholder that follows a chip: what a note under it is for.
const CHIP_PLACEHOLDER = { changes: 'What should change?' }

/** The name the thread gives its agent: never "The agent" (rule 10). Pure. */
function agentNameOf(data, turn) {
  return (data && data.agentName) || (turn && turn.by) || 'Agent'
}

function agentTag(name, at) {
  return `<div class="who"><span class="tag mono">${esc(name)}</span>${at ? `<span class="small muted">${esc(shortWhen(at))}</span>` : ''}</div>`
}

/**
 * One agent turn in the thread: its reply to your last answer, then its
 * message, then (the latest turn only) its report table. Pure.
 */
function agentTurnHtml(e, name, { report = null } = {}) {
  const parts = []
  if (e.reply && e.reply.text) parts.push(`<div class="prose${e.reply.changed ? ' chg' : ''}">${e.reply.changed ? '<b>The plan changed.</b> ' : ''}${paragraphs(e.reply.text)}</div>`)
  if (e.message) parts.push(`<div class="prose">${paragraphs(e.message)}</div>`)
  if (report && Array.isArray(report.rows) && report.rows.length) parts.push(reportTable(report))
  return `<article class="msg ag">${agentTag(e.by || name, e.at)}${parts.join('')}</article>`
}

/** One reply of yours: the chip in bold, then your note. Pure. */
function yourReplyHtml(e) {
  const chip = e.chip ? `<strong>${esc(e.chip)}</strong>` : ''
  const note = e.note ? `<div class="note">${paragraphs(e.note)}</div>` : ''
  const about = e.item && e.item.title ? `<span class="small muted">${esc(e.item.title)}</span>` : ''
  return `<article class="msg you"><div class="bub">${chip}${note}</div><div class="rcpt small muted">${about ? `${about} · ` : ''}Sent ${esc(shortWhen(e.at))}</div></article>`
}

/** An earlier entry as one line, for the fold. Pure. */
function foldedLineHtml(e, name) {
  if (e.kind === 'turn') {
    const first = String(e.message || (e.reply && e.reply.text) || '').split('\n')[0].slice(0, 160)
    return `<div class="fl"><span class="tag mono">${esc(e.by || name)}</span><span>${esc(first)}</span><span class="small muted push">${esc(shortWhen(e.at))}</span></div>`
  }
  const what = [e.chip, e.note ? String(e.note).split('\n')[0].slice(0, 120) : null].filter(Boolean).join(' — ')
  return `<div class="fl you"><span class="small muted">You</span><span>${esc(what)}</span><span class="small muted push">${esc(shortWhen(e.at))}</span></div>`
}

/**
 * The thread's entries for this view: the log's, with the posted turn put in
 * when the log has not got it (a turn posted before the log existed, or a
 * line that failed to write). Pure.
 */
function threadEntries(turn, log) {
  const entries = (log && Array.isArray(log.entries) ? log.entries : []).slice()
  if (!turn) return entries
  const has = entries.some((e) => e.kind === 'turn' && e.turn === turn.turn && (!turn.turn || e.turn !== null))
  if (!has) {
    entries.push({ kind: 'turn', at: turn.posted, turn: turn.turn, by: turn.by, message: turn.message, reply: turn.reply || null, next: turn.next || null, items: turn.items })
    entries.sort((x, y) => String(x.at).localeCompare(String(y.at)))
  }
  return entries
}

/** The item waiting on you, drawn as the thread draws it. Pure. */
function threadItemHtml(item, data) {
  const r = item.ref || {}
  if (item.type === 'question') {
    if (!data.questions) return '<p class="state fail">The question store could not be read, so this question cannot be shown or answered here. Nothing was changed.</p>'
    const q = data.questions.find((x) => x.id === r.question)
    if (!q) return `<p class="state">The agent asked about ${esc(r.question)}, which is not in the question store. Answer it in the agent's tab.</p>`
    return `<section class="ask" data-item="${esc(item.id)}"><h2 class="ask-h">${esc(q.text)}</h2>${q.detail ? `<div class="prose">${paragraphs(q.detail)}</div>` : ''}</section>`
  }
  if (item.type === 'review') {
    const ph = r.phases || []
    const which = ph.length > 1 ? `phases ${esc(ph.join(', '))}` : `phase ${esc(ph.join(''))}`
    return (
      `<section class="ask" data-item="${esc(item.id)}"><h2 class="ask-h">Your verdict on ${which}</h2>` +
      `<p class="muted">Read the changes, then pick a verdict below. A note with no verdict asks ${esc(agentNameOf(data))} to talk it over. <a href="?tab=review">Open the changes</a></p></section>`
    )
  }
  // Steps and proofs keep their own card until phase 3 moves them into the
  // reply box; every form on it still comes back to the thread.
  return `<section class="stack g16" data-item="${esc(item.id)}">${backToTurn(currentItemHtml(item, data))}</section>`
}

/** The chips a current item offers, `[{ value, label, placeholder }]`. Pure. */
function chipsFor(item, data) {
  if (item.type === 'question') {
    const q = (data.questions || []).find((x) => x.id === (item.ref || {}).question)
    return q ? q.options.map((o) => ({ value: o.value, label: o.label })) : []
  }
  if (item.type === 'review') return verdictChips(data.verdictSet).map((v) => ({ value: v, label: verdictWord(v), placeholder: CHIP_PLACEHOLDER[v] || null }))
  return []
}

/** Does this item take its answer through the reply box yet? Pure. */
const repliesHere = (item) => item.type === 'question' || item.type === 'review'

/**
 * The reply box (rule 1: the one way to answer). A form that works with
 * script off: each chip is a submit button carrying its value, so a press
 * sends that chip with whatever note is typed; Send sends the note alone.
 * The page's script turns the chips into toggles, names the chip on Send,
 * and sends on ⌘⏎. Pure.
 */
function replyBoxHtml(item, data) {
  const name = agentNameOf(data)
  const chips = chipsFor(item, data)
  const chipHtml = chips
    .map((c) => `<button class="opt-chip" type="submit" name="chip" value="${esc(c.value)}" aria-pressed="false"${c.placeholder ? ` data-ph="${esc(c.placeholder)}"` : ''}>${esc(c.label)}</button>`)
    .join('')
  const passId = data.passId ? `<input type="hidden" name="passId" value="${esc(data.passId)}">` : ''
  return (
    `<form class="rbox" method="post" action="${esc(data.replyAction || 'reply')}" data-reply>` +
    `<input type="hidden" name="item" value="${esc(item.id)}">${passId}<input type="hidden" name="chip" value="" data-chip disabled>` +
    `<label class="rb-l small" for="rb-note">Reply to ${esc(name)}</label>` +
    (chipHtml ? `<div class="chips" role="group" aria-label="Options">${chipHtml}</div>` : '') +
    `<textarea class="rb-t" id="rb-note" name="note" rows="2" maxlength="4000" placeholder="Add a note, or type any reply…" data-ph0="Add a note, or type any reply…"></textarea>` +
    `<div class="rb-f"><span class="small muted push" data-kbd hidden>⌘⏎ sends</span><button class="btn pri send" type="submit" data-send>Send</button></div>` +
    '</form>'
  )
}

/**
 * The thread view. `turn` is one `openTurn` accepted. `data` carries what the
 * turn view always read (questions, guide, steps, the step action, status,
 * unread) plus `thread` (the log as `readThread` gave it), `agentName`,
 * `replyAction`, `verdictSet`, `report` (the latest report entry) and
 * `passId`. Pure. Returns `{ body, foot }`: the reply box is the foot, drawn
 * outside the live-swapped region so a half-typed note survives a swap.
 */
function threadPane(turn, data = {}) {
  const name = agentNameOf(data, turn)
  const at = turnPlace(turn)
  const status = data.status || null
  const waiting = Boolean(at) && inFlight(status)
  const parts = []
  if (data.error) parts.push(`<p class="state fail" role="alert">${esc(data.error)}</p>`)
  const log = data.thread || { entries: [], unreadable: 0, skipped: 0 }
  const entries = threadEntries(turn, log)
  const { earlier, recent, earlierTurns } = require('./thread.js').foldThread(entries)
  // FINISHED THINGS FOLD (rule 9): earlier turns, and this turn's done items.
  const done = turn.items.filter((i) => i.state === 'done')
  if (earlier.length || log.skipped) {
    const bits = []
    if (earlierTurns) bits.push(earlierTurns === 1 ? '1 earlier turn' : `${earlierTurns} earlier turns`)
    if (log.skipped) bits.push(`${log.skipped} older ${log.skipped === 1 ? 'entry' : 'entries'} not shown`)
    parts.push(`<details class="fold"><summary>${TICK}<span>${esc(bits.join(' · ') || 'Earlier')}</span><span class="show">Show</span></summary><div class="stack">${earlier.map((e) => foldedLineHtml(e, name)).join('')}</div></details>`)
  }
  if (log.unreadable) parts.push(`<p class="small muted">${log.unreadable === 1 ? '1 entry' : `${log.unreadable} entries`} of this thread could not be read.</p>`)
  const lastTurnAt = recent.length && recent[0].kind === 'turn' ? recent[0] : null
  // The report belongs to the latest turn when it was written for it: after
  // the turn before it was posted.
  const prevAt = earlier.filter((e) => e.kind === 'turn').map((e) => e.at).pop() || ''
  const report = data.report && String(data.report.at || '') > String(prevAt) ? data.report : null
  for (const e of recent) {
    if (e.kind === 'turn') parts.push(agentTurnHtml(e, name, { report: e === lastTurnAt ? report : null }))
    else parts.push(yourReplyHtml(e))
  }
  if (done.length) parts.push(`<div class="dn-list">${done.map(doneItemHtml).join('')}</div>`)
  if (!at) {
    parts.push(`<p class="muted">Nothing is waiting on you. ${esc(name)} is carrying on with the work.</p>`)
    if (data.nextUp) parts.push(`<p class="small"><a href="${esc(encodeURIComponent(data.nextUp.spec))}">Next for you: ${esc(data.nextUp.spec)} — ${esc(data.nextUp.title)}</a></p>`)
    return { body: parts.join(''), foot: '' }
  }
  if (data.stepsCorrupt) parts.push('<p class="state fail">The steps store could not be read, so nothing sent from this page is shown, and nothing can be sent.</p>')
  if (waiting) parts.push(waitingHtml(turn, status, { ...data, agentName: name }))
  else parts.push(threadItemHtml(at.item, { ...data, agentName: name }))
  // ONLY NOW AND NEXT (rule 6): one line, the agent's, and nothing at all
  // when it gave none.
  if (turn.next) parts.push(`<p class="nxt"><b>Next</b><span>${esc(turn.next)}</span></p>`)
  const foot = !waiting && repliesHere(at.item) ? replyBoxHtml(at.item, { ...data, agentName: name }) : ''
  return { body: parts.join(''), foot }
}

/** The turn view as one string: the thread, then its reply box. Pure. */
function turnPane(turn, data = {}) {
  const t = threadPane(turn, data)
  return t.body + t.foot
}

// THE ONLY SCRIPT THE TURN ADDS (decision 5), and only while an answer is in
// flight: poll the served turn every few seconds and reload when its number
// or the stage changes, and count the Replying time up. Dependency-free; with
// script off, or a poll that fails, the Refresh link does the same by hand.
const TURN_SCRIPT = `<script>
(function () {
  var box = document.querySelector('[data-poll]')
  if (!box || !window.fetch) return
  var refresh = box.querySelector('[data-refresh]')
  if (refresh) refresh.hidden = true
  var since = box.querySelector('[data-since]')
  if (since) setInterval(function () {
    var s = Math.max(0, Math.round((Date.now() - Date.parse(since.getAttribute('data-since'))) / 1000))
    since.textContent = 'for ' + (s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : Math.floor(s / 3600) + 'h')
  }, 1000)
  var sig = box.getAttribute('data-sig')
  setInterval(function () {
    fetch(box.getAttribute('data-poll'), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null }).then(function (j) {
      if (!j) { if (refresh) refresh.hidden = false; return }
      var now = (j.turn ? j.turn.turn : '') + '|' + (j.status ? j.status.state : '')
      if (now !== sig) location.reload()
    }, function () { if (refresh) refresh.hidden = false })
  }, 3000)
})()
</script>`

// THE REPLY BOX'S SCRIPT (feat-hub-thread). None of it is needed: with script
// off a chip is a submit button. With it, a chip toggles (single-select, a
// second press turns it off), Send names what it sends, is off with nothing
// to send, the placeholder follows the chip, and Cmd/Ctrl+Enter sends.
const REPLY_SCRIPT = `<script>
(function () {
  var f = document.querySelector('form[data-reply]')
  if (!f) return
  var hidden = f.querySelector('[data-chip]')
  var send = f.querySelector('[data-send]')
  var box = f.querySelector('textarea')
  var kbd = f.querySelector('[data-kbd]')
  var chips = f.querySelectorAll('.opt-chip')
  var picked = null
  hidden.disabled = false
  if (kbd) kbd.hidden = false
  function draw() {
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c === picked ? 'true' : 'false') })
    hidden.value = picked ? picked.value : ''
    var label = picked ? picked.textContent : ''
    send.textContent = label ? 'Send \u201c' + label + '\u201d' : 'Send'
    send.disabled = !picked && !box.value.trim()
    box.placeholder = (picked && picked.getAttribute('data-ph')) || box.getAttribute('data-ph0')
  }
  chips.forEach(function (c) {
    c.type = 'button'
    c.removeAttribute('name')
    c.addEventListener('click', function () { picked = picked === c ? null : c; draw() })
  })
  box.addEventListener('input', draw)
  box.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !send.disabled) { e.preventDefault(); f.requestSubmit ? f.requestSubmit(send) : f.submit() }
  })
  f.addEventListener('submit', function () { send.disabled = true })
  draw()
})()
</script>`

// ── what the page reads ──────────────────────────────────────────────────────

/**
 * The spec's phases in file order, each `{ n, title, status }`, or [] when
 * the folder cannot be read. Status is `done`, `cancelled`, `in-progress` or
 * `not-started`, read the way the engine reads it everywhere else.
 */
function phaseList(specDir) {
  const { parsePhase, phaseIsDone, phaseIsCancelled } = require('./resolve.js')
  let names
  try {
    names = fs.readdirSync(specDir).filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md').sort()
  } catch {
    return []
  }
  const out = []
  for (const name of names) {
    let text
    try {
      text = fs.readFileSync(path.join(specDir, name), 'utf8')
    } catch {
      continue
    }
    const parsed = parsePhase(text, name)
    const status = phaseIsDone(text)
      ? 'done'
      : phaseIsCancelled(text)
        ? 'cancelled'
        : /^#\s.*🔄\s*$/mu.test(text) || /^>.*\*\*Status:\*\*\s*in progress/im.test(text)
          ? 'in-progress'
          : 'not-started'
    out.push({ n: Number(name.slice(0, 2)), title: parsed ? parsed.title : name, status })
  }
  return out
}

// ── the page ─────────────────────────────────────────────────────────────────

let cssCache = null
function specCss() {
  if (cssCache === null) {
    try {
      cssCache = ['hub/tokens.css', 'review/spec.css'].map((f) => fs.readFileSync(path.join(ASSETS, f), 'utf8')).join('\n') + '\n' + turnCss()
    } catch {
      cssCache = ''
    }
  }
  return cssCache
}

// THE TURN'S RULES LIVE IN hub.css (decision 1), between two markers, and the
// spec page takes that section alone: the rest of hub.css is the hub's shell
// and would restyle this page. No markers, no turn rules: the turn view is
// then unstyled, never broken, and a test holds the markers in place.
const TURN_CSS_START = '/* ── Your turn (feat-turn-page)'
const TURN_CSS_END = '/* ── end Your turn ── */'

function turnCss() {
  let text = ''
  try {
    text = fs.readFileSync(path.join(ASSETS, 'hub', 'hub.css'), 'utf8')
  } catch {
    return ''
  }
  const a = text.indexOf(TURN_CSS_START)
  const b = text.indexOf(TURN_CSS_END)
  return a === -1 || b < a ? '' : text.slice(a, b + TURN_CSS_END.length)
}

/**
 * The spec page's agent line (feat-agent-feed decision 4): "Agent: SKS 2 →"
 * linking to the agent's page on the hub, or "No agent". `agent` is
 * `{ name }`, null for no agent on the spec, or undefined where nothing can
 * be said (no heartbeats read), which draws nothing at all. Without an `href`
 * (the hub's settings could not be read) the name is drawn without a link.
 * Pure.
 */
function agentLinkHtml(agent, href = null) {
  if (agent === undefined) return ''
  const body = !agent
    ? '<span class="small muted">No agent</span>'
    : href
      ? `<a class="small" href="${esc(href)}" data-agent-link>Agent: ${esc(agent.name)} \u2192</a>`
      : `<span class="small">Agent: ${esc(agent.name)}</span>`
  return `<p class="spec-agent" data-live="spec-agent" style="padding:4px 16px;margin:0">${body}</p>`
}

/**
 * A whole tab page: Questions, Summary or History, or the turn and its About
 * views. Pure but for the stylesheet, which is read once. `strip` replaces
 * the tab strip, and `lead` sits above the body (BackToTurn), while a turn is
 * posted.
 */
function renderTabPage({ spec, project = null, tab, body, openQuestions = 0, openSteps = 0, sub = '', tabHref = null, usage = '', strip = null, lead = '', foot = '' }) {
  const title = `${tab === 'turn' ? 'Thread' : strip ? ABOUT_LABELS[tab] : LABELS[tab]} · ${spec}`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${specCss()}</style>
</head>
<body class="hub spec">
<script>if (window.top !== window) document.body.classList.add('framed')</script>
<header class="spec-head stack">
${project ? `<p class="small muted">${esc(project)}</p>` : ''}<h1 class="t-title mono">${esc(spec)}</h1>
${sub ? `<p class="small muted">${esc(sub)}</p>` : ''}
</header>${usage}
${strip || tabsHtml(tab, { openQuestions, openSteps, ...(tabHref ? { hrefFor: tabHref } : {}) })}
<main class="stack g16 pad${tab === 'spec' ? ' wide' : ''}" data-live="main"${tab === 'questions' ? ' data-live-merge="data-q"' : ''}>
${lead}${body}
</main>${foot ? `\n<div class="rfoot">${foot}</div>` : ''}${tab === 'steps' || tab === 'spec' || tab === 'turn' ? '\n' + COPY_SCRIPT : ''}${foot ? '\n' + REPLY_SCRIPT : ''}${tab === 'turn' && /data-poll=/.test(body) ? '\n' + TURN_SCRIPT : ''}
${liveScript({ spec })}
</body>
</html>
`
}

/**
 * The strip the diff page carries above its header, in the diff page's own
 * styling (its stylesheet defines `.spec-tabs`). Pure.
 */
function reviewTabsHtml({ openQuestions = 0, openSteps = 0 } = {}) {
  return tabsHtml('review', { openQuestions, openSteps })
}

/**
 * Where "Since you were here" counts from: the cookie's time, when it is more
 * than two hours old. Pure.
 */
function sinceFrom(cookieHeader, spec, now = Date.now()) {
  const name = seenCookieName(spec)
  for (const part of String(cookieHeader || '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k !== name) continue
    const at = decodeURIComponent(v.join('='))
    const t = Date.parse(at)
    return Number.isFinite(t) && now - t > AWAY_MS ? new Date(t).toISOString() : null
  }
  return null
}

const seenCookieName = (spec) => `seen_${String(spec).replace(/[^A-Za-z0-9_-]/g, '_')}`

module.exports = {
  COPY_SCRIPT,
  // The renderers the agent page reuses (feat-agent-feed), so a question
  // and a step read there exactly as they do on this page's tabs.
  openQuestionHtml,
  agentLinkHtml,
  stepScreen,
  proofScreen,
  problemForm,
  specCss,
  openTurn,
  turnPlace,
  pickTurnTab,
  turnTabsHtml,
  backToTurnHtml,
  turnPane,
  threadPane,
  verdictChips,
  verdictWord,
  turnCss,
  forWords,
  shortWhen,
  phaseList,
  TABS,
  AWAY_MS,
  pickTab,
  tabsHtml,
  reviewTabsHtml,
  questionsPane,
  stepsPane,
  parseStepRef,
  stepHref,
  specFiles,
  specPane,
  summaryPane,
  historyEvents,
  historyPane,
  renderTabPage,
  sinceFrom,
  seenCookieName,
}
