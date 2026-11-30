'use strict'

/**
 * `spec-env ide` — open a spec's worktree in the reader's IDE (feat-spec-ide).
 *
 * Which IDE is decided from five places, most specific first, and the first
 * one set wins:
 *
 *   1. `--with <ide>`                this run only
 *   2. `.spec-env/local.json` `ide`  this person, this project (`--set`)
 *   3. `SKITTERSPEC_IDE`             this person, everywhere
 *   4. `env.config.json` `ide`       the project's default, for everyone
 *   5. detection                     the terminal we run in, then PATH
 *
 * An editor is a personal choice, which is why the committed key sits BELOW
 * both personal settings: a project may suggest one, never impose it. And one
 * person can use different IDEs for different projects, which is why the
 * per-project setting lives in `.spec-env/` — gitignored, per machine, and a
 * subfolder project in a monorepo has its own.
 *
 * `pickIde` is pure (everything it reads is passed in) so every rung is
 * testable; `launch` is the side-effecting half.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

// Short names that need no template: each is a launcher that takes a folder
// as its one argument.
const KNOWN_IDES = Object.freeze(['code', 'cursor', 'zed', 'idea', 'webstorm', 'rider'])

// The PATH probe's order, when nothing is set and the terminal names nothing.
const PROBE_ORDER = Object.freeze(['code', 'cursor', 'zed', 'idea'])

// JetBrains' macOS bundle ids, by the launcher each one installs.
const JETBRAINS_BUNDLES = Object.freeze({
  webstorm: 'webstorm',
  rider: 'rider',
  pycharm: 'pycharm',
  goland: 'goland',
  intellij: 'idea',
})

/**
 * Split a command string into argv, honouring single and double quotes, so
 * `"/Applications/My IDE/bin/ide" {path}` stays two words.
 */
function splitCommand(str) {
  const out = []
  let cur = ''
  let quote = null
  let started = false
  for (const ch of String(str)) {
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      started = true
    } else if (/\s/.test(ch)) {
      if (started) out.push(cur)
      cur = ''
      started = false
    } else {
      cur += ch
      started = true
    }
  }
  if (started) out.push(cur)
  return out
}

/**
 * A configured value to the argv that opens `target`. `{path}` is substituted
 * AFTER the split, so a path with spaces stays one argument; a value with no
 * `{path}` gets the path appended.
 */
function toArgv(command, target) {
  const words = splitCommand(command)
  if (!words.length) return null
  const templated = words.some((w) => w.includes('{path}'))
  const argv = words.map((w) => w.split('{path}').join(target))
  return templated ? argv : [...argv, target]
}

/**
 * Which IDE the terminal we are running in belongs to, or null.
 *
 * WHAT WOULD FOOL THIS: these are environment variables, inherited by every
 * child process. A shell started from VS Code's terminal and then left running
 * after the window closed still says `vscode`, and a tmux server keeps whatever
 * the first client's terminal set. That is why detection ranks BELOW every
 * setting — anyone it fools has four ways to say otherwise.
 */
function detectFromEnv(env = {}) {
  // Cursor before VS Code: Cursor is a VS Code fork and sets
  // `TERM_PROGRAM=vscode` too, so the order is the whole distinction.
  if (env.CURSOR_TRACE_ID || /cursor/i.test(env.VSCODE_GIT_ASKPASS_NODE || '')) {
    return { command: 'cursor', why: 'Cursor terminal' }
  }
  if (env.TERM_PROGRAM === 'vscode') return { command: 'code', why: 'VS Code terminal' }
  if (env.TERMINAL_EMULATOR === 'JetBrains-JediTerm') {
    const bundle = String(env.__CFBundleIdentifier || '').toLowerCase()
    const hit = Object.keys(JETBRAINS_BUNDLES).find((k) => bundle.includes(k))
    return { command: hit ? JETBRAINS_BUNDLES[hit] : 'idea', why: 'JetBrains terminal' }
  }
  if (env.TERM_PROGRAM === 'zed' || env.ZED_TERM) return { command: 'zed', why: 'Zed terminal' }
  return null
}

const REFUSAL_HINT =
  'no IDE set and none detected. Say which, in whichever scope fits:\n' +
  '    spec-env ide --with <ide>     this run only\n' +
  '    spec-env ide --set <ide>      this project, on this machine\n' +
  '    SKITTERSPEC_IDE=<ide>         you, everywhere (shell profile)\n' +
  '    "ide": "<ide>"                env.config.json — the project default\n' +
  `  <ide> is ${KNOWN_IDES.join(', ')}, or a command — "code -n {path}"`

/**
 * Decide the argv that opens `target`. Pure.
 *
 * @returns {{argv: string[], command: string, source: string} | {refused: string}}
 */
function pickIde({ target, flag = null, local = null, env = {}, config = {}, onPath = () => false }) {
  const settings = [
    ['--with', flag],
    ['.spec-env/local.json', local],
    ['SKITTERSPEC_IDE', env.SKITTERSPEC_IDE],
    ['env.config.json', config && config.ide],
  ]
  for (const [source, value] of settings) {
    if (typeof value !== 'string' || !value.trim()) continue
    const argv = toArgv(value.trim(), target)
    if (argv) return { argv, command: argv[0], source }
  }
  const detected = detectFromEnv(env)
  if (detected) return { argv: [detected.command, target], command: detected.command, source: `detected — ${detected.why}` }
  // AN ABSENCE ON PATH IS NOT "NOT INSTALLED". Cursor, Zed and the JetBrains
  // IDEs all install without their shell command until someone asks for it,
  // so a miss here means "not found here" — which is why the refusal names the
  // settings rather than telling anyone their IDE is missing.
  const found = PROBE_ORDER.find((name) => onPath(name))
  if (found) return { argv: [found, target], command: found, source: `detected — ${found} on PATH` }
  return { refused: REFUSAL_HINT }
}

/** Whether `name` resolves to a file on PATH. Never throws. */
function onPathSync(name, env = process.env, platform = process.platform) {
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
  const exts = platform === 'win32' ? String(env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';') : ['']
  for (const d of dirs) {
    for (const ext of exts) {
      try {
        if (fs.statSync(path.join(d, name + ext)).isFile()) return true
      } catch {
        // not here — try the next
      }
    }
  }
  return false
}

// --- the per-project, per-machine setting --------------------------------

function localPath(rootDir, config) {
  return path.resolve(rootDir, path.dirname((config && config.registry) || '.spec-env/registry.json'), 'local.json')
}

/**
 * `{ ok, data }`. A missing file is an empty one. An unreadable one is
 * `ok: false` — read as unset when choosing, and refused when writing, so a
 * file someone broke by hand is never overwritten with a guess.
 */
function readLocal(rootDir, config) {
  const file = localPath(rootDir, config)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { ok: true, data: {}, file }
  }
  try {
    const data = JSON.parse(text)
    if (data && typeof data === 'object' && !Array.isArray(data)) return { ok: true, data, file }
  } catch {
    // fall through
  }
  return { ok: false, data: {}, file }
}

/** Set (`value` a string) or clear (`value` null) `ide`, keeping every other key. */
function writeLocal(rootDir, config, value) {
  const cur = readLocal(rootDir, config)
  if (!cur.ok) return { ok: false, file: cur.file, error: `${cur.file} is not a JSON object — fix or remove it first` }
  const data = { ...cur.data }
  if (value == null) delete data.ide
  else data.ide = value
  fs.mkdirSync(path.dirname(cur.file), { recursive: true })
  fs.writeFileSync(cur.file, JSON.stringify(data, null, 2) + '\n')
  return { ok: true, file: cur.file }
}

// --- the side-effecting half ---------------------------------------------

function quoteWin(arg) {
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg
}

/**
 * Start the IDE detached and let it outlive us. Resolves `{ ok: true }` once
 * the process has spawned, or `{ ok: false, error }` when it could not.
 *
 * On Windows it goes through a shell: `code` and `cursor` are `.cmd` shims,
 * which `spawn` cannot start directly.
 */
function launch(argv, platform = process.platform, spawnFn = spawn) {
  return new Promise((resolve) => {
    let child
    try {
      child =
        platform === 'win32'
          ? spawnFn(argv.map(quoteWin).join(' '), { shell: true, detached: true, stdio: 'ignore', windowsHide: true })
          : spawnFn(argv[0], argv.slice(1), { detached: true, stdio: 'ignore' })
    } catch (e) {
      resolve({ ok: false, error: e.message })
      return
    }
    child.once('error', (e) => resolve({ ok: false, error: e.code === 'ENOENT' ? `${argv[0]}: command not found` : e.message }))
    child.once('spawn', () => {
      child.unref()
      resolve({ ok: true })
    })
  })
}

/** The line a remote reader gets, or null for a local one. */
function remoteNote(reader, host = os.hostname()) {
  if (!reader || reader.reader !== 'remote') return null
  return `opened on ${host}, not on the device you're reading from`
}

module.exports = {
  KNOWN_IDES,
  PROBE_ORDER,
  REFUSAL_HINT,
  splitCommand,
  toArgv,
  detectFromEnv,
  pickIde,
  onPathSync,
  localPath,
  readLocal,
  writeLocal,
  launch,
  remoteNote,
}
