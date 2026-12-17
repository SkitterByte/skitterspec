'use strict'

/**
 * A session transcript, read down to its STOPS (feat-run-evals): every moment
 * the run handed control back to a person and waited.
 *
 * A turn runs from a prompt someone typed, or a background wait waking the
 * session, to the next of either. It stops one of four ways:
 *   - `review`     its last message ends on a `## ⏸ Review ready` banner
 *   - `question`   a `## ⏸ Question waiting` banner, or an AskUserQuestion
 *                  picker raised part-way through (each picker is one stop)
 *   - `steps`      a `## ⏸ Steps waiting` banner
 *   - `permission` a tool call the person refused at its prompt
 *   - `handback`   no banner, but its report opens ⏸, ⚠️ or ❌: the work was
 *                  handed back unfinished (a headless run's only way to stop)
 * A turn that ends on none of them is not a stop: it reported and finished.
 *
 * NO MESSAGE TEXT LEAVES THIS MODULE. A stop carries the signals read off its
 * text (the report's verdict, a red Tests row, which buttons the banner
 * offered) and the links it printed, never the text itself, so a scorecard
 * or a baseline built from it is safe to commit.
 *
 * WHAT WOULD FOOL THIS:
 *   - A permission prompt the person ACCEPTED leaves nothing in the
 *     transcript, so only refusals are counted. Permission stops are a floor.
 *   - The format is Claude Code's, not ours. A renamed field would read as a
 *     session with no stops, so a file with no readable entry is reported as
 *     `cannot tell` (`stamped: 0`), never as a clean session.
 *   - A banner quoted inside a longer message (a skill explaining one) counts
 *     only when it is in the turn's LAST text block, the one the reader is
 *     left looking at.
 */

const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { readPrompt } = require('../tada/transcripts.js')

const BANNERS = [
  { kind: 'review', re: /^##\s*⏸\s*Review ready\b/m },
  { kind: 'question', re: /^##\s*⏸\s*Question waiting\b/m },
  { kind: 'steps', re: /^##\s*⏸\s*Steps waiting\b/m },
]

const REFUSED_RE = /doesn't want to proceed with this tool use/

// The verdict sentence the report block opens with: `✅ **…** — spec, 2 of 4`.
const VERDICT_RE = /^(✅|⚠️|❌|⏸)\s*\*\*/gm
const WHERE_RE = /\*\*\s*—\s*`?([A-Za-z0-9][A-Za-z0-9._-]*)`?\s*,\s*(?:phase\s*)?(\d+)\s+of\s+(\d+)/
const RED_RE = /\*\*Tests\*\*\s*\|[^\n]*?\b([1-9]\d*)\s+failed/
const MANUAL_RE = /\*\*Why\*\*\s*\|[^\n]*manual step/i
// A hand-back that waits on a choice: its Why row names the question.
const ASKS_RE = /\*\*Why\*\*\s*\|[^\n]*\b(question|choice|decide|decision)/i
// A report that hands the work back unfinished, with no banner: ⏸, ⚠️ or ❌.
const HANDBACK = new Set(['⏸', '⚠️', '❌'])
const URL_RE = /https?:\/\/[^\s)<>\]`'"|]+/g
// A review server's spec link: `/<12-hex token>/<spec>`.
const REVIEW_LINK_RE = /\/[0-9a-f]{12}\/([A-Za-z0-9][A-Za-z0-9._-]*)/

/** What the user entry says, when it is something a person typed. */
function typed(content) {
  if (typeof content === 'string') return readPrompt(content)
  if (!Array.isArray(content)) return null
  if (content.some((c) => c && c.type === 'tool_result')) return null
  const text = content
    .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n')
  return text ? readPrompt(text) : null
}

// A background wait that exited hands the session its next input, exactly as
// a prompt does: a verdict pressed on the page arrives this way, so the turn
// before it ended on a stop even though nobody typed.
function woke(content) {
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.filter((c) => c && c.type === 'text').map((c) => c.text).join('\n') : ''
  return /<task-notification>/.test(text)
}

/**
 * The signals in one message's text, and its links. Pure.
 * @returns {{ banner: string|null, signals: object, links: string[] }}
 */
function readText(text) {
  const s = typeof text === 'string' ? text : ''
  const banner = (BANNERS.find((b) => b.re.test(s)) || {}).kind || null
  const verdicts = [...s.matchAll(VERDICT_RE)].map((m) => m[1])
  const where = WHERE_RE.exec(s)
  // The query is dropped: a link code or token is a credential, and no score needs it.
  const links = [...new Set((s.match(URL_RE) || []).map((u) => u.replace(/[.,;:]+$/, '').replace(/[?#].*$/, '')))]
  const linked = links.map((u) => REVIEW_LINK_RE.exec(u)).find(Boolean)
  return {
    banner,
    links,
    signals: {
      verdict: verdicts.length ? verdicts[0] : null,
      redTests: RED_RE.test(s),
      manual: MANUAL_RE.test(s),
      asks: ASKS_RE.test(s),
      // An auto run's own end: `--then pause` asks for exactly this one stop.
      paused: /^(?:✅|⚠️)\s*\*\*[^*\n]*\bpaused\b/im.test(s),
      authoring: /Commit & Start/.test(s),
      spec: where ? where[1] : linked ? linked[1] : null,
      phase: where ? Number(where[2]) : null,
    },
  }
}

/**
 * The stops in one transcript, inside the window.
 * @returns {Promise<{ id, stamped: number, stops: object[] }>}
 */
async function readStops(file, { since = new Date(0), until = new Date(8.64e15) } = {}) {
  const id = path.basename(file, '.jsonl')
  const stops = []
  let stamped = 0
  let cwd = null
  let branch = null
  let turn = null
  // The last stop, and whether anyone has typed since. A wait that died and
  // was re-armed wakes the session, which often reports the same stop again
  // (2026-12-15: the same open question, twice, eight seconds apart). That is
  // one stop held longer, not a second one, so a repeat with nothing typed in
  // between is not counted.
  let lastSig = null
  let typedSince = true

  const close = () => {
    if (!turn) return
    const last = turn.texts.length ? readText(turn.texts[turn.texts.length - 1]) : null
    const kind = last ? last.banner || (HANDBACK.has(last.signals.verdict) ? 'handback' : null) : null
    if (kind) {
      const g = last.signals
      const sig = [kind, g.verdict, g.spec, g.phase].join('|')
      if (typedSince || sig !== lastSig) {
        stops.push({ session: id, at: turn.lastAt, kind, cwd: turn.cwd, branch: turn.branch, links: last.links, signals: last.signals })
      }
      lastSig = sig
      typedSince = false
    }
    turn = null
  }

  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line) continue
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof e.cwd === 'string') cwd = e.cwd
    if (typeof e.gitBranch === 'string' && e.gitBranch) branch = e.gitBranch
    const at = Date.parse(e.timestamp)
    if (Number.isNaN(at)) continue
    stamped++
    if (e.isSidechain || e.isMeta || e.isCompactSummary) continue
    const inWindow = at >= since.getTime() && at <= until.getTime()
    const content = e.message && e.message.content

    if (e.type === 'user') {
      if (typed(content) || woke(content)) {
        close()
        if (typed(content)) typedSince = true
        if (inWindow) turn = { cwd, branch, texts: [], lastAt: e.timestamp }
        continue
      }
      if (turn && Array.isArray(content)) {
        for (const c of content) {
          const body = c && c.type === 'tool_result' ? (typeof c.content === 'string' ? c.content : JSON.stringify(c.content || '')) : ''
          if (REFUSED_RE.test(body)) stops.push({ session: id, at: e.timestamp, kind: 'permission', cwd, branch, links: [], signals: readText('').signals })
        }
      }
      continue
    }

    if (e.type === 'assistant' && turn && Array.isArray(content)) {
      turn.lastAt = e.timestamp
      for (const c of content) {
        if (!c) continue
        if (c.type === 'text' && typeof c.text === 'string') turn.texts.push(c.text)
        if (c.type === 'tool_use' && c.name === 'AskUserQuestion') {
          stops.push({ session: id, at: e.timestamp, kind: 'question', cwd, branch, links: [], signals: { ...readText('').signals, picker: true } })
        }
      }
    }
  }
  close()
  return { id, stamped, stops }
}

/** Claude Code's folder name for a directory: every non-alphanumeric is `-`. */
function encodeDir(dir) {
  return String(dir).replace(/[^A-Za-z0-9]/g, '-')
}

/**
 * This project's transcripts: the folders for its primary checkout and its
 * worktree root, and only those (the project guard's boundary). A folder
 * whose encoded name merely starts the same way (`app` and `app-other`) is
 * read but its stops are kept only when their cwd is inside the project, in
 * `sessionsFor`.
 */
function transcriptFolders(root, dirs) {
  let names
  try {
    names = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  const prefixes = dirs.filter(Boolean).map(encodeDir)
  return names
    .filter((n) => n.isDirectory() && prefixes.some((p) => n.name === p || n.name.startsWith(`${p}-`)))
    .map((n) => path.join(root, n.name))
}

function inside(cwd, dirs) {
  if (typeof cwd !== 'string') return false
  // Either separator: Windows takes `/` as well as its own `\\`.
  return dirs.filter(Boolean).some((d) => cwd === d || cwd.startsWith(d + path.sep) || cwd.startsWith(d + '/'))
}

/**
 * Every stop in this project's sessions inside the window.
 * @returns {Promise<{ sessions: number, unreadable: string[], stops: object[] }>}
 */
async function sessionsFor({ root, dirs, since, until }) {
  const out = { sessions: 0, unreadable: [], stops: [] }
  for (const folder of transcriptFolders(root, dirs)) {
    let files
    try {
      files = fs.readdirSync(folder).filter((f) => f.endsWith('.jsonl'))
    } catch {
      continue
    }
    for (const f of files.sort()) {
      const file = path.join(folder, f)
      try {
        if (fs.statSync(file).mtime < since) continue
      } catch {
        continue
      }
      const r = await readStops(file, { since, until })
      if (!r.stamped) {
        out.unreadable.push(r.id)
        continue
      }
      out.sessions++
      out.stops.push(...r.stops.filter((s) => inside(s.cwd, dirs)))
    }
  }
  out.stops.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return out
}

module.exports = { readStops, readText, sessionsFor, transcriptFolders, encodeDir, typed }
