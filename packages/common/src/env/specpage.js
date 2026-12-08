'use strict'

/**
 * The spec page: one page per spec, served by the review server, with tabs for
 * what the spec needs and what it has done (feat-spec-page-questions phase 2).
 *
 * Tab order is decision 22's: the tabs that may need the reader first
 * (Questions, Review), a divider, then the record (Summary, History). Steps
 * and Spec join in phases 5 and 6. The bare address opens on the first tab
 * that needs the reader: an open question, else the review.
 *
 * Review is the diff page as it always was, with the tab strip on top. The
 * other tabs are their own small pages in the hub's design (`assets/hub`
 * tokens plus `assets/review/spec.css`), each a plain link away. They carry no
 * script: a question is a form, so an answer can be sent with script off.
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
const TABS = ['questions', 'review', 'summary', 'history']
const LABELS = { questions: 'Questions', review: 'Review', summary: 'Summary', history: 'History' }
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
function pickTab(asked, { openQuestions = 0 } = {}) {
  if (TABS.includes(asked)) return asked
  return openQuestions > 0 ? 'questions' : 'review'
}

function when(at) {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime())) return 'at an unknown time'
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

/** The tab strip. `hrefFor(tab)` builds each link. Pure. */
function tabsHtml(active, { openQuestions = 0, hrefFor = (t) => `?tab=${t}` } = {}) {
  const items = TABS.map((t) => {
    const count = t === 'questions' && openQuestions ? `<b>${openQuestions}</b>` : ''
    const cls = ['tab', t === active ? 'on' : '', t === 'summary' ? 'gap' : ''].filter(Boolean).join(' ')
    const current = t === active ? ' aria-current="page"' : ''
    return `<a class="${cls}" href="${esc(hrefFor(t))}"${current}>${LABELS[t]}${count}</a>`
  })
  return `<nav class="spec-tabs" aria-label="Spec sections">${items.join('')}</nav>`
}

// ── Questions ────────────────────────────────────────────────────────────────

function optionsHtml(q) {
  return q.options
    .map(
      (o, k) =>
        `<label class="opt"><input type="radio" name="option" value="${esc(o.value)}"${k === 0 && !q.free ? ' required' : ''}>` +
        `<span class="r" aria-hidden="true"></span><div><strong>${esc(o.label)}</strong>` +
        (o.hint ? `<span class="small muted">${esc(o.hint)}</span>` : '') +
        `</div></label>`,
    )
    .join('')
}

function openQuestionHtml(q, action) {
  const textLabel = q.options.length ? (q.free ? 'Add a note, or answer in your own words' : 'Add a note') : 'Your answer'
  return [
    `<form class="q stack g16" method="post" action="${esc(action)}">`,
    `<input type="hidden" name="id" value="${esc(q.id)}">`,
    `<div class="line"><span class="chip needs">Question</span><span class="small muted">asked ${esc(when(q.askedAt))}</span></div>`,
    `<h2 class="t-head">${esc(q.text)}</h2>`,
    q.detail ? `<p class="muted">${esc(q.detail)}</p>` : '',
    q.options.length ? `<fieldset class="stack g8"><legend class="sr">Options</legend>${optionsHtml(q)}</fieldset>` : '',
    `<div class="stack g4"><label class="t-label" for="t-${esc(q.id)}">${textLabel}</label>`,
    `<textarea class="in" id="t-${esc(q.id)}" name="text" rows="2" maxlength="4000"${q.options.length ? '' : ' required'}></textarea></div>`,
    `<button class="btn pri full" type="submit">Send</button>`,
    '</form>',
  ].join('')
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
  for (const q of open) parts.push(openQuestionHtml(q, action))
  if (answered.length) parts.push(`<section class="stack g8"><h2 class="t-head">Answered</h2><div class="list">${answered.map(answeredHtml).join('')}</div></section>`)
  return parts.join('')
}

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
      cssCache = ['hub/tokens.css', 'review/spec.css'].map((f) => fs.readFileSync(path.join(ASSETS, f), 'utf8')).join('\n')
    } catch {
      cssCache = ''
    }
  }
  return cssCache
}

/**
 * A whole tab page: Questions, Summary or History. Pure but for the stylesheet,
 * which is read once.
 */
function renderTabPage({ spec, project = null, tab, body, openQuestions = 0, sub = '' }) {
  const title = `${LABELS[tab]} · ${spec}`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${specCss()}</style>
</head>
<body class="hub spec">
<header class="spec-head stack">
${project ? `<p class="small muted">${esc(project)}</p>` : ''}<h1 class="t-title mono">${esc(spec)}</h1>
${sub ? `<p class="small muted">${esc(sub)}</p>` : ''}
</header>
${tabsHtml(tab, { openQuestions })}
<main class="stack g16 pad">
${body}
</main>
</body>
</html>
`
}

/**
 * The strip the diff page carries above its header, in the diff page's own
 * styling (its stylesheet defines `.spec-tabs`). Pure.
 */
function reviewTabsHtml({ openQuestions = 0 } = {}) {
  return tabsHtml('review', { openQuestions })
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
  phaseList,
  TABS,
  AWAY_MS,
  pickTab,
  tabsHtml,
  reviewTabsHtml,
  questionsPane,
  summaryPane,
  historyEvents,
  historyPane,
  renderTabPage,
  sinceFrom,
  seenCookieName,
}
