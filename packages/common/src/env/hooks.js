'use strict'

/**
 * Register the review-gate hook in the project's Claude Code settings.
 *
 * `.claude/settings.json` rather than `settings.local.json`, and the difference
 * is the point: the trusted-worktree entry is an absolute path and therefore
 * one machine's business, while this is the project's policy — a phase that
 * ended owes a verdict — and it should reach everyone who clones the repo. The
 * command is written with `${CLAUDE_PROJECT_DIR}` so it stays true wherever the
 * checkout lives, worktrees included.
 *
 * Conservative in the same way `trust.js` is: every existing key is preserved,
 * a file it cannot parse is left exactly as it is, and re-running changes
 * nothing once the entry is there. Callers own the reporting.
 */

const fs = require('node:fs')
const path = require('node:path')

// `.cjs`, and the extension is load-bearing. This file is copied INTO the target
// project, where that project's `package.json` decides how node parses a `.js` —
// so the CommonJS script shipped as `review-gate.js` died on its own first
// `require` in every `"type": "module"` project, printing a stack trace over
// every Bash tool call. `.cjs` settles the parse mode at the file, independently
// of the one file skitterspec does not control.
const HOOK_STEM = '.claude/hooks/review-gate'
const HOOK_SCRIPT = `${HOOK_STEM}.cjs`
const HOOK_COMMAND = `node "\${CLAUDE_PROJECT_DIR}/${HOOK_SCRIPT}"`

// Our script under ANY extension, so a registration naming the retired `.js` is
// recognised as ours and migrated rather than duplicated. The trailing lookahead
// is the boundary: without it `review-gate-extra.js` — somebody else's hook —
// matches on the stem and gets silently rewritten.
const HOOK_SCRIPT_RE = /[.]claude[/\\]hooks[/\\]review-gate(?:[.][A-Za-z0-9]+)?(?![\w.-])/
// Seconds. The engine call behind this is one git-free read of a small JSON
// file, so anything approaching this is a wedge rather than slow work — and a
// hook that times out fails OPEN, which is the answer we want for a wedge.
const HOOK_TIMEOUT = 10
const MATCHER = 'Bash'

/**
 * Every hook this package registers, as data.
 *
 * ONE LIST, so a second hook cannot arrive as a second copy of the merge logic
 * below — which is where every property this file has earned would have to be
 * re-derived and one of them forgotten. Each entry supplies only what differs:
 * the script's stem, the tools it matches, and its timeout.
 *
 * The `re` for each is built from its stem with the same boundary lookahead the
 * review gate's has, so `main-guard-extra.js` — somebody else's hook — is not
 * silently rewritten as ours.
 */
function hookStemRe(stem) {
  const name = stem.split('/').pop()
  return new RegExp(`[.]claude[/\\\\]hooks[/\\\\]${name}(?:[.][A-Za-z0-9]+)?(?![\\w.-])`)
}

const HOOKS = [
  {
    key: 'review-gate',
    stem: HOOK_STEM,
    matcher: MATCHER,
    timeout: HOOK_TIMEOUT,
  },
  {
    // Refuses an Edit/Write in the primary checkout while it is on the base
    // branch. A different matcher from the review gate's, because it guards a
    // different moment: the first write, before any work exists.
    key: 'main-guard',
    stem: '.claude/hooks/main-guard',
    matcher: 'Edit|Write|NotebookEdit|MultiEdit',
    timeout: HOOK_TIMEOUT,
  },
  {
    // Refuses a write, or a git/engine command, aimed at ANOTHER skitterspec
    // project: a session acts on the project it was started in. Both kinds of
    // tool, so one entry with both matchers rather than two entries sharing a
    // script — a script is how an entry is recognised as ours.
    key: 'project-guard',
    stem: '.claude/hooks/project-guard',
    matcher: 'Edit|Write|NotebookEdit|MultiEdit|Bash',
    timeout: HOOK_TIMEOUT,
  },
  {
    // Refuses Claude any read, search, edit or shell command that reaches a
    // secret: the credentials store, `.env*`, the project's seeded files
    // (feat-spec-settings). Every tool that can touch a file, so one entry.
    key: 'secret-guard',
    stem: '.claude/hooks/secret-guard',
    matcher: 'Read|Grep|Glob|Edit|Write|NotebookEdit|MultiEdit|Bash',
    timeout: HOOK_TIMEOUT,
  },
  {
    // Notes a context compaction against the phase an autonomous run is
    // building (feat-autonomous-run). A different EVENT, not a different
    // matcher: it fires before the harness compacts, on either trigger, so it
    // carries no matcher at all. It decides nothing and never blocks.
    key: 'run-compact',
    stem: '.claude/hooks/run-compact',
    event: 'PreCompact',
    matcher: null,
    timeout: HOOK_TIMEOUT,
  },
  {
    // Names the session after its project, spec and phase
    // (feat-session-titles). On every prompt, because a session reaches its
    // worktree after it starts and a phase moves while it is open. It decides
    // nothing and never holds a prompt up, so its timeout is short: a slow
    // engine costs a title, never a wait anyone would notice.
    key: 'session-title',
    stem: '.claude/hooks/session-title',
    event: 'UserPromptSubmit',
    matcher: null,
    timeout: 5,
  },
  {
    // The same script on a `/clear` (feat-session-title-clear). `/clear`
    // starts a new session id and carries the old title onto it, which the
    // engine would otherwise read as a hand rename; this marks the session as
    // fresh so the next prompt retitles it. It prints nothing.
    key: 'session-title-clear',
    stem: '.claude/hooks/session-title',
    event: 'SessionStart',
    matcher: 'clear',
    timeout: 5,
  },
  {
    // Tells a running session that a newer skitterspec is installed than the
    // one that last set the project up (feat-update-detect). TWO EVENTS, one
    // script: session start catches an install made between sessions, a prompt
    // catches one made mid-session. Entries are matched per event, so the
    // shared script is not read as a duplicate. File reads only, so its
    // timeout is short.
    key: 'update-check-start',
    stem: '.claude/hooks/update-check',
    event: 'SessionStart',
    matcher: null,
    timeout: 5,
  },
  {
    key: 'update-check',
    stem: '.claude/hooks/update-check',
    event: 'UserPromptSubmit',
    matcher: null,
    timeout: 5,
  },
  {
    // Names this project's waits that are due or worth asking about
    // (feat-wait-reminders), in one line, when a session starts. It reads
    // every in-progress spec's copy, so it gets the longer timeout; it prints
    // nothing on any cannot-tell.
    key: 'wait-due',
    stem: '.claude/hooks/wait-due',
    event: 'SessionStart',
    matcher: null,
    timeout: HOOK_TIMEOUT,
  },
  // The agent heartbeat (feat-agent-names phase 2): one small file per
  // session saying working, waiting or ended, for the hub. SIX EVENTS, one
  // script, and ONLY IN AGENT MODE (`when`): every other project would pay a
  // node start on every prompt and stop for a file nobody reads. PreToolUse
  // (feat-agent-liveness) is what shows activity; it writes at most once a
  // second and spawns no `ps` while the session's pid is alive. File writes
  // only, no engine, so its timeout is short.
  ...['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop', 'Notification', 'SessionEnd'].map((event) => ({
    key: `agent-beat-${event}`,
    stem: '.claude/hooks/agent-beat',
    event,
    matcher: null,
    timeout: 5,
    when: (config) => Boolean(config && config.session && config.session.title === 'agent'),
  })),
  {
    // The agent inbox (feat-agent-inbox phase 1): hands a busy session the
    // messages typed for it on its hub page, after its next tool call. ONLY
    // IN AGENT MODE, like the heartbeat, and file reads only: an empty inbox
    // costs one failed readdir per tool call.
    key: 'agent-inbox',
    stem: '.claude/hooks/agent-inbox',
    event: 'PostToolUse',
    matcher: null,
    timeout: 5,
    when: (config) => Boolean(config && config.session && config.session.title === 'agent'),
  },
  {
    // The same script on PreToolUse (feat-hub-run-controls): a session the
    // operator held is refused every tool call, and no session may run
    // `agent release`. One read per call: no hold file is no hold.
    key: 'agent-inbox-PreToolUse',
    stem: '.claude/hooks/agent-inbox',
    event: 'PreToolUse',
    matcher: null,
    timeout: 5,
    when: (config) => Boolean(config && config.session && config.session.title === 'agent'),
  },
  {
    // The same script on Stop (feat-agent-inbox phase 2): hands over messages
    // that came in while the reply was written, and asks an interactive
    // session once to arm its `agent wait` so it is woken when idle.
    key: 'agent-inbox-Stop',
    stem: '.claude/hooks/agent-inbox',
    event: 'Stop',
    matcher: null,
    timeout: 5,
    when: (config) => Boolean(config && config.session && config.session.title === 'agent'),
  },
].map((h) => ({ event: 'PreToolUse', ...h, script: `${h.stem}.cjs`, re: hookStemRe(h.stem) }))

/**
 * The hooks this project registers: every one, less those whose `when` its
 * config does not meet. With no config given, the unconditional ones only. Pure.
 *
 * A HOOK LEFT OUT IS NOT REMOVED. Turning agent mode off leaves the heartbeat
 * registered, and the script reads the config again and writes nothing.
 */
function hooksFor(config = null) {
  return HOOKS.filter((h) => !h.when || h.when(config))
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// A local install registers its hooks in the per-machine file, so a repo
// shared with people who do not use skitterspec gains nothing in its committed
// settings (`init --local`).
function settingsPath(dir, { local = false } = {}) {
  return path.join(dir, '.claude', local ? 'settings.local.json' : 'settings.json')
}

function writeSettings(file, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n')
}

function commandFor(script) {
  return `node "\${CLAUDE_PROJECT_DIR}/${script}"`
}

function hookEntry(hook = HOOKS[0]) {
  const hooks = [{ type: 'command', command: commandFor(hook.script), timeout: hook.timeout }]
  // An event with no matcher (PreCompact here) is written without the key, so
  // it fires on every trigger rather than on a matcher of the empty string.
  return hook.matcher ? { matcher: hook.matcher, hooks } : { hooks }
}

// Every hook entry this package writes, grouped by the event it belongs under.
function entriesByEvent(hooks = HOOKS) {
  const out = {}
  for (const h of hooks) (out[h.event] = out[h.event] || []).push(hookEntry(h))
  return out
}

/**
 * Is our hook already registered under `PreToolUse`? Pure.
 *
 * Matched on the SCRIPT PATH, not on the whole command string. An operator who
 * added a timeout, wrapped the invocation, or changed the interpreter has
 * registered our hook their way — re-adding a second copy beside theirs would
 * run it twice and look like a bug in the gate.
 */
function alreadyRegistered(preToolUse, hook = HOOKS[0]) {
  return registeredHooks(preToolUse, hook).length > 0
}

// Every hook object under `PreToolUse` whose command names our script, whatever
// extension it names it under. Pure.
function registeredHooks(preToolUse, hook = HOOKS[0]) {
  if (!Array.isArray(preToolUse)) return []
  const out = []
  for (const group of preToolUse) {
    if (!isObject(group) || !Array.isArray(group.hooks)) continue
    for (const h of group.hooks) {
      if (isObject(h) && typeof h.command === 'string' && hook.re.test(h.command)) out.push(h)
    }
  }
  return out
}

/**
 * Ensure ONE hook is registered in an already-parsed settings object.
 * Mutates `parsed` in place when it migrates a stale path; returns
 * `{ changed, reason }` with the same vocabulary as the wrapper below.
 *
 * Split out so a second hook could be added without a second copy of this
 * logic — which is where every property this file has earned (preserve unknown
 * keys, match on the script PATH, migrate in place, stay idempotent) would have
 * had to be re-derived, and one of them forgotten.
 */
function ensureOneHook(parsed, hook) {
  const hooks = isObject(parsed.hooks) ? parsed.hooks : {}
  const event = hook.event || 'PreToolUse'
  const preToolUse = Array.isArray(hooks[event]) ? hooks[event] : []

  // Registered already — but possibly under a path that no longer exists, since
  // the script's extension changed. Rewrite the path IN PLACE rather than
  // replacing the command: an operator who wrapped our hook, added a flag or
  // changed the interpreter has registered it their way, and the thing that
  // moved is the file, not their command. Adding a fresh entry beside theirs
  // would run the gate twice and read as a bug in the gate; leaving the old one
  // alone would aim the harness at a file this same upgrade retires.
  const registered = registeredHooks(preToolUse, hook)
  if (registered.length) {
    const stale = registered.filter((h) => !h.command.includes(hook.script))
    if (!stale.length) return { changed: false, reason: 'present' }
    for (const h of stale) h.command = h.command.replace(hook.re, hook.script)
    return { changed: true, reason: 'migrated' }
  }

  parsed.hooks = { ...hooks, [event]: [...preToolUse, hookEntry(hook)] }
  return { changed: true, reason: 'added' }
}

/**
 * Ensure every hook this package ships is registered in `dir`'s project
 * settings. Idempotent and non-destructive. Returns `{ changed, reason }`:
 *   - `created`   — no settings file; one was written
 *   - `added`     — merged into an existing file
 *   - `migrated`  — registered under a retired path; the path was rewritten
 *   - `present`   — already registered (no write)
 *   - `malformed` — the file exists but is not parseable JSON (left untouched)
 *
 * WITH SEVERAL HOOKS THE REASON IS THE STRONGEST ONE that applied, in the order
 * added > migrated > present. A run that added one hook and found the other
 * already there did change the file, and reporting `present` for it would tell
 * an operator nothing happened when something did.
 */
function ensureHooks(dir, { local = false, config = null } = {}) {
  const file = settingsPath(dir, { local })
  const wanted = hooksFor(config)

  let raw
  try {
    raw = fs.readFileSync(file, 'utf-8')
  } catch (error) {
    if (error.code === 'ENOENT') {
      writeSettings(file, { hooks: entriesByEvent(wanted) })
      return { changed: true, reason: 'created' }
    }
    throw error
  }

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    // Never rewrite a settings file we could not read. It is the operator's
    // config and everything else in it would be lost.
    return { changed: false, reason: 'malformed' }
  }
  if (!isObject(parsed)) return { changed: false, reason: 'malformed' }

  const reasons = wanted.map((h) => ensureOneHook(parsed, h))
  const changed = reasons.some((r) => r.changed)
  if (changed) writeSettings(file, parsed)

  for (const rank of ['added', 'migrated', 'present']) {
    if (reasons.some((r) => r.reason === rank)) return { changed, reason: rank }
  }
  return { changed, reason: 'present' }
}

// The usage tee (feat-hub-context-usage): not a hook but the project's
// `statusLine`, because only the statusline is handed the context fill and the
// plan's limits. ONLY IN AGENT MODE, like the heartbeat it is joined to.
const STATUS_LINE_STEM = '.claude/hooks/usage-tee'
const STATUS_LINE_SCRIPT = `${STATUS_LINE_STEM}.cjs`
const STATUS_LINE_RE = hookStemRe(STATUS_LINE_STEM)
const statusLineWanted = (config) => Boolean(config && config.session && config.session.title === 'agent')

function statusLineEntry() {
  return { type: 'command', command: commandFor(STATUS_LINE_SCRIPT) }
}

const isOurStatusLine = (line) => isObject(line) && typeof line.command === 'string' && STATUS_LINE_RE.test(line.command)

/**
 * Ensure the usage tee is this settings file's `statusLine`. Returns
 * `{ changed, reason }`:
 *   - `off`       — not agent mode; nothing read or written
 *   - `created`   — no settings file; one was written
 *   - `added`     — set in an existing file
 *   - `present`   — already ours (no write)
 *   - `foreign`   — the file sets a statusLine of its own; LEFT ALONE, so the
 *                   project keeps it and the hub gets no usage from it
 *   - `malformed` — the file is not parseable JSON (left untouched)
 *
 * A STATUSLINE THAT IS NOT OURS IS NEVER REPLACED. It is the project's
 * choice, and the tee could not chain to it: the tee chains to the USER's
 * statusline, read at run time, because that is per machine.
 */
function ensureStatusLine(dir, { local = false, config = null } = {}) {
  if (!statusLineWanted(config)) return { changed: false, reason: 'off' }
  const file = settingsPath(dir, { local })
  let raw
  try {
    raw = fs.readFileSync(file, 'utf-8')
  } catch (error) {
    if (error.code === 'ENOENT') {
      writeSettings(file, { statusLine: statusLineEntry() })
      return { changed: true, reason: 'created' }
    }
    throw error
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { changed: false, reason: 'malformed' }
  }
  if (!isObject(parsed)) return { changed: false, reason: 'malformed' }
  if (parsed.statusLine !== undefined) {
    return isOurStatusLine(parsed.statusLine) ? { changed: false, reason: 'present' } : { changed: false, reason: 'foreign' }
  }
  parsed.statusLine = statusLineEntry()
  writeSettings(file, parsed)
  return { changed: true, reason: 'added' }
}

/**
 * Take OUR hooks out of the committed settings, for `init --local` converting a
 * team install. Per hook OBJECT, never per matcher group: a group can hold ours
 * beside the project's own (a secrets guard, a typecheck), and those stay. A
 * group left with no hooks is dropped, then an empty `PreToolUse`, then an empty
 * `hooks`. Every other key — and every other event — is untouched.
 *
 * `local` reads `settings.local.json` instead, for `uninstall` taking a local
 * install back off; `dryRun` counts what would go and writes nothing.
 *
 * Returns `{ removed, emptied, reason }`. `emptied` is true when nothing is left
 * but `{}`: the caller deletes the file then, since a committed `{}` is noise.
 * A missing file is `absent`; an unparseable one is `malformed` and untouched.
 */
function removeHooks(dir, { local = false, dryRun = false } = {}) {
  const file = settingsPath(dir, { local })
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf-8'))
  } catch (error) {
    return { removed: 0, emptied: false, reason: error.code === 'ENOENT' ? 'absent' : 'malformed' }
  }
  if (!isObject(parsed)) return { removed: 0, emptied: false, reason: 'malformed' }

  let removed = 0
  // The usage tee is ours too, though it is a statusLine and not a hook. A
  // statusLine that is not ours is left exactly where it is.
  if (isOurStatusLine(parsed.statusLine)) {
    delete parsed.statusLine
    removed += 1
  }
  if (!isObject(parsed.hooks)) {
    if (!removed) return { removed: 0, emptied: false, reason: 'none' }
    const emptied = !Object.keys(parsed).length
    if (!emptied && !dryRun) writeSettings(file, parsed)
    return { removed, emptied, reason: 'removed' }
  }

  const ours = (h) => isObject(h) && typeof h.command === 'string' && HOOKS.some((k) => k.re.test(h.command))
  // Every event this package registers under — and only those, so another
  // event's hooks are never even looked at.
  for (const event of [...new Set(HOOKS.map((h) => h.event))]) {
    const pre = Array.isArray(parsed.hooks[event]) ? parsed.hooks[event] : null
    if (!pre) continue
    const kept = []
    for (const group of pre) {
      if (!isObject(group) || !Array.isArray(group.hooks)) {
        kept.push(group)
        continue
      }
      const rest = group.hooks.filter((h) => !ours(h))
      removed += group.hooks.length - rest.length
      if (rest.length) kept.push(rest.length === group.hooks.length ? group : { ...group, hooks: rest })
    }
    if (kept.length) parsed.hooks[event] = kept
    else delete parsed.hooks[event]
  }
  if (!removed) return { removed: 0, emptied: false, reason: 'none' }

  if (!Object.keys(parsed.hooks).length) delete parsed.hooks
  const emptied = !Object.keys(parsed).length
  if (!emptied && !dryRun) writeSettings(file, parsed)
  return { removed, emptied, reason: 'removed' }
}

// The name this shipped under when there was one hook. Kept as an alias rather
// than renamed away, because it is what an installed `init.js` from an older
// version calls — and a rename that breaks an upgrade path is not a rename, it
// is a removal.
const ensureReviewGateHook = ensureHooks

module.exports = {
  ensureHooks,
  ensureStatusLine,
  STATUS_LINE_SCRIPT,
  STATUS_LINE_RE,
  removeHooks,
  ensureReviewGateHook,
  alreadyRegistered,
  registeredHooks,
  hookEntry,
  settingsPath,
  HOOKS,
  hooksFor,
  HOOK_STEM,
  HOOK_SCRIPT,
  HOOK_SCRIPT_RE,
  HOOK_COMMAND,
}
