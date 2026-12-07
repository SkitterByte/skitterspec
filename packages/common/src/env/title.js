'use strict'

/**
 * The session title — what a Claude Code session in this project is called.
 *
 * A session list is unreadable with several specs in flight: the generated
 * titles summarise a first prompt and carry neither the project nor the spec.
 * A hook may set the title on every prompt, so the engine answers one
 * question here: what should this session be called now, or `null` for
 * "leave it alone".
 *
 * `null` IS THE ANSWER TO EVERY CANNOT-TELL (`.claude/rules/negative-checks.md`
 * rule 4). The hook runs on every prompt of every session, so anything this
 * cannot establish — no project name, no session id, an unreadable record —
 * must cost nothing and say nothing. Being wrong the quiet way leaves a title
 * as it was; being wrong the other way overwrites a name somebody chose.
 */

const fs = require('node:fs')
const path = require('node:path')

// Where the ownership record lives: beside `main-allow.json`, in the primary
// checkout's state dir, so every worktree of a project shares one.
const TITLES_FILE = 'titles.json'
const SEPARATOR = ' · '
const LABEL_LENGTH = 40
// The one custom title that means "the default", not a name: `/rename .`.
const HAND_BACK = '.'
// What a session handed back outside a spec is called (feat-spec-tab decision
// 5): a label cut from the next prompt named nothing.
const NO_SPEC = 'No spec'
// On `/spec-tab <name>`: the name alone, without the project's prefix.
const NO_PREFIX = '--no-prefix'
// How many of its own titles the record keeps per session, and for how long.
// A session moves through a handful of specs and phases, not hundreds.
// The longest ticket id a title carries (feat-title-ticket decision 7).
const TICKET_LENGTH = 16
const KEEP_TITLES = 50
const KEEP_DAYS = 30

function titlesPath(rootDir, config) {
  return path.resolve(rootDir, path.dirname(config.registry), TITLES_FILE)
}

/** A prompt as a one-line label: whitespace collapsed, cut to 40 characters. */
function labelOf(prompt) {
  if (typeof prompt !== 'string') return null
  const flat = prompt.replace(/\s+/g, ' ').trim()
  if (!flat) return null
  return flat.length > LABEL_LENGTH ? flat.slice(0, LABEL_LENGTH - 1).trimEnd() + '…' : flat
}

/**
 * Is this prompt the harness's own, not something the user typed? Pure.
 *
 * A background task finishing reaches a `UserPromptSubmit` hook as a prompt
 * whose text is its `<task-notification>` block (measured,
 * bug-title-stale-after-spec phase 1). It names nothing, so it is never a
 * label. Only a prompt that STARTS with the tag counts, as in `finishOf`: one
 * that mentions it is a question about it. A label cut from one starts the
 * same way, which is how one already recorded is told.
 *
 * WHAT WOULD FOOL THIS: a prompt the user typed that opens with the tag is
 * taken for a notification and gives no label. That is the quiet way round: a
 * title left as it was until the next prompt.
 */
function isNotice(prompt) {
  return typeof prompt === 'string' && /^\s*<task-notification>/.test(prompt)
}

// Where a session is up to, as the icons the phase index already uses
// (feat-session-title-idle decision 9): a title is plain text, so an emoji is
// the only colour it can carry.
const BUILDING = '🔄'
const FINISHED = { complete: '✅', cancelled: '➖' }

/**
 * What a prompt says about finishing a spec: `{ finished, name }` for a prompt
 * that starts with `/spec-complete` or `/spec-cancel` (`name` the spec it
 * names, or null), else null. Pure.
 *
 * WHY THE PROMPT. A title changes only when a prompt is submitted, and a
 * `Stop` hook's title is ignored (feat-session-title-idle phase 1), so the
 * prompt that runs the completion is the last chance to say the session is
 * done. Only a prompt that STARTS with the command counts: one that mentions it
 * mid-sentence is a question about it, not the run.
 */
function finishOf(prompt) {
  if (typeof prompt !== 'string') return null
  const m = prompt.trim().match(/^\/spec-(complete|cancel)(?=\s|$)(.*)$/s)
  if (!m) return null
  const name = (m[2].trim().split(/\s+/).find((w) => w && !w.startsWith('-')) || null)
  return { finished: m[1] === 'complete' ? 'complete' : 'cancelled', name }
}

/**
 * What a prompt says about the session's name: `{ name, prefix }` for a prompt
 * that starts with `/spec-tab` (feat-spec-tab), else null. `name` is the name
 * asked for, whitespace collapsed, or null for a hand-back: bare, or `.`.
 * `prefix` is false when `--no-prefix` was typed before or after the name.
 * Pure.
 *
 * Only a prompt that STARTS with the command counts, as in `finishOf`: one
 * that mentions it mid-sentence is a question about it.
 */
function tabOf(prompt) {
  if (typeof prompt !== 'string') return null
  const m = prompt.trim().match(/^\/spec-tab(?=\s|$)(.*)$/s)
  if (!m) return null
  const words = m[1].split(/\s+/).filter(Boolean)
  const name = words.filter((w) => w !== NO_PREFIX).join(' ')
  return { name: name && name !== HAND_BACK ? name : null, prefix: !words.includes(NO_PREFIX) }
}

// The lifecycle commands whose first argument is a spec, by name or ticket
// (bug-title-names-spec). `/spec`, `/spec-bug` and the other authoring
// commands take a description, and `/spec-complete` and `/spec-cancel` have
// `finishOf`; none of those is here.
const NAMES_A_SPEC = new Set([
  'review', 'resume', 'start', 'next', 'diff', 'push', 'park', 'pr', 'land', 'ide', 'status', 'sync', 'reviewed',
])

/**
 * The spec a prompt's lifecycle command names, as typed (`feat-x`, `#983`,
 * `983`), or null. Pure.
 *
 * Only a prompt that STARTS with one of those commands counts, as in
 * `finishOf`. The argument is the first word that is not a flag, so
 * `/spec-next --auto feat-x` names `feat-x`. Whether it names a spec at all is
 * the caller's to find out: this only says what was typed.
 */
function namedSpecOf(prompt) {
  if (typeof prompt !== 'string') return null
  const m = prompt.trim().match(/^\/spec-([a-z]+)(?=\s|$)(.*)$/s)
  if (!m || !NAMES_A_SPEC.has(m[1])) return null
  return m[2].trim().split(/\s+/).find((w) => w && !w.startsWith('-')) || null
}

/**
 * A ticket id as a title carries it, or null (feat-title-ticket decision 7).
 * Pure.
 *
 * The id comes out of a file someone edits and lands in a one-line title, so
 * whitespace is collapsed. One over 16 characters is no ticket, never a cut
 * one: half an id is worse than none.
 */
function ticketOf(id) {
  if (typeof id !== 'string') return null
  const flat = id.replace(/\s+/g, ' ').trim()
  return flat && flat.length <= TICKET_LENGTH ? flat : null
}

/**
 * What a title in a linked spec leads with (feat-title-ticket decisions 2 and
 * 10), or null with neither a code nor a ticket. Pure.
 *
 *   SKS + #132     SKS-132      a bare number joins the code
 *   ERQ + AB#1234  ERQ-1234     so does Azure Boards' number
 *   SKS + SKS-29   SKS-29       the id starts with the code, so it stands in
 *   SKS + ENG-29   SKS ENG-29
 *   no code        the ticket alone, as stamped
 *
 * ONE PATTERN WHATEVER THE TRACKER: a tracker with a prefix of its own
 * already reads `SKS-29`, so a number with none is given the code as one. The
 * title is a label, never a reference: commits and `/spec-resume` still take
 * `#132`.
 *
 * The stand-in match is exact and case-sensitive: `<code>-…`. A tracker key
 * that is not the project's code hides nothing. WHAT WOULD FOOL THIS: an id
 * that is neither a bare number nor a key (`GH#12`) is shown beside the code
 * as stamped, which is the quiet way round.
 *
 * `AB#` IS AZURE BOARDS' CONSTANT PREFIX, not a project key: every work item
 * in every project reads `AB#<n>`, so it says nothing the code does not and
 * `ERQ AB#1234` spent five characters of a 27-character list on it. Only the
 * exact `AB#<digits>` joins. WHAT WOULD FOOL THIS: another tracker stamping
 * `AB#<n>` for a project keyed AB would lose its key to the code.
 */
function titlePrefix({ code = null, ticket = null } = {}) {
  const id = ticketOf(ticket)
  if (!code) return id
  if (!id) return code
  const bare = /^(?:AB#|#)?(\d+)$/.exec(id)
  if (bare) return `${code}-${bare[1]}`
  return id.startsWith(`${code}-`) ? id : `${code} ${id}`
}

/**
 * The title for a name the user gave (feat-spec-tab decision 4). Pure.
 *
 * It keeps the project's prefix, so a named session still reads as this
 * project's in a list of several: `SKS · release prep`, or `release prep ·
 * project` without a code. NO STATE: a name is static, and `🔄 1/4` beside it
 * would be wrong by the next phase. The name is never cut, unlike a label:
 * someone typed it. `prefix: false`, or no project to name, gives it bare.
 *
 * IN A LINKED SPEC the prefix carries the ticket (feat-title-ticket decision
 * 3), as `titlePrefix` builds it: `SKS-132 · release prep`, or `#132 ·
 * release prep · project` without a code. It is the prefix of the moment the
 * name was given: a spec linked later does not reach back into a name.
 * `prefix: false` drops the ticket with the rest (decision 4).
 */
function namedTitle({ name, project = null, code = null, ticket = null, prefix = true } = {}) {
  if (!prefix) return name
  const lead = titlePrefix({ code, ticket })
  if (code) return [lead, name].join(SEPARATOR)
  const parts = lead ? [lead, name] : [name]
  if (typeof project === 'string' && project.trim()) parts.push(project.trim())
  return parts.join(SEPARATOR)
}

/**
 * The title for a session, from what it is working on. Pure.
 *
 *   in a spec with phases    🔄 n/total spec · project   (n = phases DONE)
 *   finished (phase 4)       ✅ spec · project  or  ➖ spec · project
 *   no phases (epic, /no-spec, a legacy layout)   spec · project
 *   in no spec               label · project
 *
 * WITH A CODE (feat-product-colours) the project's or product's three letters
 * replace its name: `SKS 🔄 1/4 spec`, `SKS ✅ spec`, `SKS · spec`,
 * `SKS · label`. A title with no icon takes the separator (feat-spec-tab
 * decision 10): the bare code ran into the words after it.
 *
 * WITH A TICKET (feat-title-ticket) a spec's title carries its id right after
 * the code, as `titlePrefix` builds it: `SKS-132 🔄 1/4 spec`, `SKS-132 ✅
 * spec`, `SKS-132 · spec`. Without a code the ticket leads and the project
 * still ends it: `#132 🔄 1/4 spec · project`. A title in no spec has no
 * ticket to carry.
 *
 * STATE FIRST, PROJECT LAST (feat-session-title-idle decision 1). The phone's
 * session list shows about 27 characters, so the part that changes leads and
 * the part that never does goes where it is cut.
 *
 * `null` without a project name, and without a spec or a label to put before
 * it: the project alone names nothing a session list does not already show.
 */
function titleFor({ project, spec = null, phases = null, label = null, finished = null, code = null, ticket = null } = {}) {
  if (typeof project !== 'string' || !project.trim()) return null
  let head
  let state = ''
  if (spec) {
    const total = phases && Number.isInteger(phases.total) ? phases.total : 0
    const done = phases && Number.isInteger(phases.done) ? phases.done : 0
    // n counts phases done, not the phase being built: with the latter, a spec
    // building its last phase and a spec with every phase built would both
    // read total/total, and only the second owes a /spec-complete.
    if (FINISHED[finished]) state = FINISHED[finished]
    else if (total > 0) state = `${BUILDING} ${Math.min(done, total)}/${total}`
    head = spec
  } else {
    head = labelOf(label)
    if (!head) return null
  }
  // Spaced, not flush (feat-product-colours decision 2): `SKS🔄` reads badly.
  const lead = titlePrefix({ code, ticket: spec ? ticket : null })
  const body = state ? `${state} ${head}` : head
  if (code) return state ? `${lead} ${body}` : [lead, body].join(SEPARATOR)
  // No code: the ticket takes the code's place, and the project stays last.
  if (lead) return [state ? `${lead} ${body}` : [lead, body].join(SEPARATOR), project.trim()].join(SEPARATOR)
  return [body, project.trim()].join(SEPARATOR)
}

/**
 * Does a title already carry the project's prefix? Pure.
 *
 * With a ticket (feat-title-ticket decision 9) the prefix a name is given may
 * not start with the bare code and a space (`SKS-132 · mine`), so a title that
 * starts with what `titlePrefix` builds is prefixed too. The bare code still
 * counts, as before: a name given before its spec was linked reads `SKS ·
 * mine`, and is left as typed.
 *
 * WHAT WOULD FOOL THIS: a name the user typed that happens to start with the
 * code or the ticket (`SKS notes`, `SKS-29 notes`) reads as prefixed and is
 * left as typed. That is the quiet way to be wrong: a title left alone, never
 * one rewritten twice.
 */
function hasPrefix(title, { project = null, code = null, ticket = null } = {}) {
  const starts = (lead) => Boolean(lead) && (title === lead || title.startsWith(`${lead} `))
  if (code) return starts(code) || starts(titlePrefix({ code, ticket }))
  const tail = typeof project === 'string' && project.trim() ? SEPARATOR + project.trim() : null
  return tail ? title.endsWith(tail) : true
}

/**
 * Read the ownership record. Three states, kept apart on purpose: a missing
 * file is an empty record, a readable one is itself, and a file that is there
 * but is not the expected JSON is `corrupt` — which the caller treats as
 * cannot-tell and never writes over.
 */
function readTitles(rootDir, config) {
  let text
  try {
    text = fs.readFileSync(titlesPath(rootDir, config), 'utf-8')
  } catch (error) {
    return error && error.code === 'ENOENT' ? { sessions: {} } : { corrupt: true }
  }
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { corrupt: true }
    const sessions = parsed.sessions
    if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) return { corrupt: true }
    return { sessions }
  } catch {
    return { corrupt: true }
  }
}

// Written to a sibling and renamed, so a reader never sees half a file. Two
// sessions prompting in the same instant can still lose one of the two
// updates; `decideTitle` re-adopts a title that matches the one it wants, so
// the cost of that is a title left alone until its phase next moves.
function writeTitles(rootDir, config, sessions) {
  const file = titlesPath(rootDir, config)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, sessions }, null, 2) + '\n')
  fs.renameSync(tmp, file)
}

/** Drop sessions not seen for 30 days. Pure. An undated entry is kept. */
function pruneTitles(sessions, now) {
  const cutoff = now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000
  const out = {}
  for (const [id, entry] of Object.entries(sessions || {})) {
    const at = entry && entry.at ? Date.parse(entry.at) : NaN
    if (Number.isFinite(at) && at < cutoff) continue
    out[id] = entry
  }
  return out
}

/**
 * Should the session be retitled, and to what? Pure.
 *
 *   wanted   the title the session's work calls for, or null
 *   current  the session's custom title as the hook was handed it; absent when
 *            the session has none
 *   spec     the spec the session is working in now (its folder), or null
 *   entry    this session's record: `{ titles, handsOff, handsOffSpec, label,
 *            at }`, or null
 *   handBack the prompt handed the session back (bare `/spec-tab`)
 *
 * Returns `{ title, entry }`: `title` is what to set (null = leave it), and
 * `entry` is the record to keep for the session.
 *
 * WHOSE TITLE IS IT. Claude Code hands a hook's own title back exactly as it
 * hands back a `/rename`, so the record is what tells them apart: a current
 * title this session was never given by the hook is the user's, and the
 * session is hands-off from then on — a later change of phase does not touch
 * it. Hands-off lifts when the title is back at the default (no custom title
 * at all, or one the hook set), or when the session moves to another spec, or
 * into or out of one: a name chosen for one piece of work is stale on the
 * next. The record keeps the spec the session went hands-off in
 * (`handsOffSpec`) to tell.
 *
 * A HANDS-OFF RECORD WITH NO `handsOffSpec` cannot say where it began (one
 * written before the field existed), so it adopts the spec it is in now and
 * stays hands-off: a reset needs a move the record actually saw.
 *
 * WHAT WOULD FOOL THIS: a record that lost this session's entry (pruned, or
 * one of two simultaneous writes) makes the hook's own title look like the
 * user's. A current title equal to the one wanted now is therefore adopted as
 * the hook's, which heals the common case; a title from an earlier phase is
 * not, and that session stays as it is until it is renamed. Quiet, and the
 * safe way round.
 */
function decideTitle({ wanted = null, current = null, spec = null, entry = null, handBack = false, now = new Date() } = {}) {
  const titles = entry && Array.isArray(entry.titles) ? entry.titles.filter((t) => typeof t === 'string') : []
  const next = {
    titles,
    handsOff: false,
    label: entry && typeof entry.label === 'string' ? entry.label : null,
    at: now.toISOString(),
  }
  const has = typeof current === 'string' && current.trim() !== ''
  // A `/clear` carries the old conversation's title onto a new session id,
  // and that title is the default here, not the user's (`markCleared`). The
  // mark is spent by the first answer that has a title to give.
  const cleared = Boolean(entry && entry.cleared)
  if (cleared && !wanted) next.cleared = true
  // `/rename .` hands the session back (feat-session-title-idle decision 6):
  // the dot is the user's "I'm done here", never a name to keep. A bare
  // `/spec-tab` says the same on its own prompt (feat-spec-tab).
  const handedBack = handBack || current === HAND_BACK
  if (has && current !== wanted && !titles.includes(current) && !cleared && !handedBack) {
    const wasOff = Boolean(entry && entry.handsOff)
    const known = wasOff && entry.handsOffSpec !== undefined
    const since = known ? entry.handsOffSpec : (spec || null)
    // Moved since the user named it, and there is a title to move to.
    if (!(known && since !== (spec || null) && wanted)) {
      return { title: null, entry: { ...next, handsOff: true, handsOffSpec: since } }
    }
  }
  if (!wanted) return { title: null, entry: next }
  if (!titles.includes(wanted)) next.titles = [...titles, wanted].slice(-KEEP_TITLES)
  // Unchanged: the session already carries it, so there is nothing to print.
  if (has && current === wanted) return { title: null, entry: next }
  return { title: wanted, entry: next }
}

/**
 * The whole answer for one prompt: read the record, decide, write it back.
 *
 * ctx: { rootDir, config, project, spec, phases, sessionId, current, prompt,
 *        code, ticket, finished, pinned, agent, now }
 *
 * `agent` is the session's fixed name (`env/agents.js`), read only when
 * `session.title` is `"agent"`.
 *
 * `pinned` is the spec folder to remember as the one a command named, when
 * `spec` came from a prompt or from that memory rather than from where the
 * session stands (bug-title-names-spec).
 *
 * Returns the title to set, or null. Writes nothing when the feature is off,
 * when there is no session id to keep a record under, and when the record is
 * unreadable.
 */
function sessionTitle(ctx) {
  const {
    rootDir,
    config,
    project,
    spec = null,
    phases = null,
    sessionId,
    current = null,
    prompt = null,
    code = null,
    ticket = null,
    finished = null,
    pinned = null,
    agent = null,
  } = ctx
  const now = ctx.now || new Date()
  if (!config || !config.session || config.session.title === false) return null
  // No id means no way to tell this session's titles from the user's, and
  // answering anyway is how a `/rename` gets overwritten.
  if (typeof sessionId !== 'string' || !sessionId.trim()) return null
  const read = readTitles(rootDir, config)
  if (read.corrupt) return null
  const entry = read.sessions[sessionId] || null
  const tab = tabOf(prompt)
  // `/spec-tab <name>`: the name is the user's (feat-spec-tab decision 3). It
  // is recorded as hands-off and kept out of `titles`, so from the next prompt
  // it reads exactly as a `/rename` does and every rule above applies to it.
  if (tab && tab.name) {
    const named = {
      titles: entry && Array.isArray(entry.titles) ? entry.titles.filter((t) => typeof t === 'string') : [],
      handsOff: true,
      handsOffSpec: spec || null,
      label: entry && typeof entry.label === 'string' ? entry.label : null,
      at: now.toISOString(),
    }
    const title = namedTitle({ name: tab.name, project, code, ticket: spec ? ticket : null, prefix: tab.prefix })
    // `named` is the title as given, so a `--no-prefix` name is not taken for
    // a hand rename on the next prompt and prefixed after all.
    named.named = title
    try {
      writeTitles(rootDir, config, pruneTitles({ ...read.sessions, [sessionId]: named }, now))
    } catch {
      return null
    }
    return current === title ? null : title
  }
  // The label is the session's first prompt, set once and then left, so a
  // session that leaves a spec goes back to the name it started with. A hand
  // back (`/spec-tab`, `/rename .`) makes it `No spec`, and the first prompt
  // outside a spec after a finish starts it afresh from that prompt
  // (feat-session-title-idle decision 5).
  const handBack = current === HAND_BACK || Boolean(tab)
  const fresh = Boolean(entry && entry.finished && !spec)
  //
  // A background task's notification is no label (`isNotice`): the title is
  // left as it is and the next typed prompt gives one. A label one already
  // left on the record is dropped the same way.
  const kept = entry && typeof entry.label === 'string' && !isNotice(entry.label) ? entry.label : null
  const label = handBack ? NO_SPEC : (!fresh && kept) || (isNotice(prompt) ? null : labelOf(prompt))
  // AGENT MODE (feat-agent-names): the title is the session's fixed name and
  // nothing else, so no spec, phase or finish moves it. No name is no title:
  // a spec title in its place would be the very staleness the mode exists to
  // end. A hand title and `/spec-tab` still win, through `decideTitle`.
  const agentMode = config.session.title === 'agent'
  const wanted = agentMode ? agent || null : titleFor({ project, spec, phases, label, code, ticket, finished })
  const decided = decideTitle({ wanted, current, spec, entry, handBack, now })
  decided.entry.label = label || null
  // A HAND RENAME GETS THE PREFIX TOO, a prompt late (feat-spec-tab decision
  // 11): `/rename mine`, or the phone's rename button, is retitled `SKS ·
  // mine` here, and stays the user's. Only a title left hands-off is touched,
  // and never one this session was given as a name (`named`), or one that
  // carries the prefix already.
  //
  // WHAT WOULD FOOL THIS: a record that lost this session's entry forgets a
  // `--no-prefix` name, which is then prefixed. One `/spec-tab --no-prefix`
  // puts it back.
  if (decided.entry.handsOff && typeof current === 'string' && current.trim()) {
    const was = entry && typeof entry.named === 'string' ? entry.named : null
    if (current === was) decided.entry.named = was
    else if (!hasPrefix(current, { project, code, ticket: spec ? ticket : null })) {
      decided.title = namedTitle({ name: current.trim(), project, code, ticket: spec ? ticket : null })
      decided.entry.named = decided.title
    }
  }
  // Noted only when the finished title is the one shown, so a hands-off
  // session's next prompt does not lose its label to a finish it never showed.
  if (!agentMode && finished && spec && decided.entry.titles.includes(wanted)) decided.entry.finished = true
  else delete decided.entry.finished
  // THE SPEC A COMMAND NAMED STAYS THE SESSION'S (bug-title-names-spec), so
  // the prompts after `/spec-review #983` in the primary checkout still read
  // as that spec. A finish, a hand-back, a `/clear` or a worktree that names a
  // spec of its own drops it: the caller passes `pinned` only while none has.
  if (pinned && !finished) decided.entry.pinned = pinned
  else delete decided.entry.pinned
  try {
    writeTitles(rootDir, config, pruneTitles({ ...read.sessions, [sessionId]: decided.entry }, now))
  } catch {
    // A title the record could not keep would come back next prompt looking
    // like the user's, so it is not set at all.
    return null
  }
  return decided.title
}

/**
 * A `/clear` happened: the session starting now is a fresh conversation
 * (feat-session-title-clear). Called from the `SessionStart` hook with the id
 * the cleared session runs under from here on.
 *
 * Claude Code gives the cleared session a NEW id and carries the old title
 * onto it (measured, phase 1 of that spec). With no record for the new id,
 * `decideTitle` would read the carried title as a `/rename` and leave it for
 * good. So the entry is started afresh — no titles, no label, not hands-off —
 * and marked `cleared`, which makes the next prompt's answer take the carried
 * title as the default. A hand rename is lifted too: a clear is a fresh start.
 *
 * WHAT WOULD FOOL THIS: a clear that kept the same id would land here too, and
 * resetting that entry is still right. Returns whether it wrote; a session
 * with no id, the feature off, or an unreadable record writes nothing.
 */
function markCleared({ rootDir, config, sessionId, now = new Date() } = {}) {
  if (!config || !config.session || config.session.title === false) return false
  if (typeof sessionId !== 'string' || !sessionId.trim()) return false
  const read = readTitles(rootDir, config)
  if (read.corrupt) return false
  const entry = { titles: [], handsOff: false, label: null, cleared: true, at: now.toISOString() }
  try {
    writeTitles(rootDir, config, pruneTitles({ ...read.sessions, [sessionId]: entry }, now))
  } catch {
    return false
  }
  return true
}

module.exports = {
  TITLES_FILE,
  titlesPath,
  labelOf,
  isNotice,
  ticketOf,
  titlePrefix,
  titleFor,
  readTitles,
  writeTitles,
  pruneTitles,
  decideTitle,
  sessionTitle,
  markCleared,
  finishOf,
  tabOf,
  namedSpecOf,
  namedTitle,
  hasPrefix,
}
