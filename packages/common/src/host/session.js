'use strict'

/**
 * One hosted session: the person's own `claude` CLI, headless, in stream-json
 * mode (feat-hub-hosted-agents decisions 3 and 12). The CLI holds the login;
 * nothing here reads, stores or passes a credential. Never `--bare`, which
 * skips the subscription login.
 *
 * Its permission prompts and questions go to `approve.js` through
 * `--permission-prompt-tool`, and its transcript to `.spec-env/host/<spec>.jsonl`.
 * The input stays open between turns, so the host can wake the same session
 * (phase 3); `--resume <id>` continues one after the process is gone.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { HOST_NOTE } = require('./verbs.js')
const { TOOL } = require('./approve.js')

const SERVER = 'skitterspec_host'

/** The `claude` argument list. Pure. */
function claudeArgs({ mcpConfig, resume = null }) {
  const args = [
    '-p',
    '--input-format', 'stream-json',
    '--output-format', 'stream-json',
    '--verbose',
    '--permission-mode', 'default',
    '--mcp-config', mcpConfig,
    '--permission-prompt-tool', `mcp__${SERVER}__${TOOL}`,
    '--append-system-prompt', HOST_NOTE,
  ]
  if (resume) args.push('--resume', resume)
  return args
}

/** The MCP config naming this session's approval server. Pure. */
function mcpConfigFor(approveConfigFile) {
  return { mcpServers: { [SERVER]: { command: process.execPath, args: [path.join(__dirname, 'approve.js'), approveConfigFile] } } }
}

/**
 * How to run `claude`: a `.js` stand-in (the canary's `--claude`) through this
 * node, since Windows cannot execute one directly; anything else as itself.
 * Pure.
 */
function commandFor(claude, args) {
  return /\.[cm]?js$/i.test(claude) ? { file: process.execPath, args: [claude, ...args] } : { file: claude, args }
}

const userMessage = (text) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n'

/**
 * Start a session. `onEvent` gets every parsed line; `onResult` is called
 * after each turn and returns the next message to send, or null to end the
 * session. Resolves with `{ sessionId, code }` when the CLI exits.
 * `spawnImpl` and `claude` are injectable for tests.
 */
function runSession({ claude = 'claude', cwd, prompt, resume = null, stateDir, spec, approveConfig, transcript, onEvent = () => {}, onResult = async () => null, spawnImpl = spawn }) {
  fs.mkdirSync(stateDir, { recursive: true })
  const approveFile = path.join(stateDir, `${spec}.approve.json`)
  fs.writeFileSync(approveFile, JSON.stringify(approveConfig))
  const mcpFile = path.join(stateDir, `${spec}.mcp.json`)
  fs.writeFileSync(mcpFile, JSON.stringify(mcpConfigFor(approveFile)))
  fs.mkdirSync(path.dirname(transcript), { recursive: true })
  const log = fs.createWriteStream(transcript, { flags: 'a' })

  const cmd = commandFor(claude, claudeArgs({ mcpConfig: mcpFile, resume }))
  const child = spawnImpl(cmd.file, cmd.args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  let sessionId = resume
  let buf = ''
  let ending = false
  child.stdin.write(userMessage(prompt))

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (d) => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line) continue
      let m
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      log.write(JSON.stringify({ at: new Date().toISOString(), message: m }) + '\n')
      if (m.type === 'system' && m.subtype === 'init' && m.session_id) sessionId = m.session_id
      onEvent(m)
      if (m.type === 'result' && !ending) {
        Promise.resolve(onResult(m)).then(
          (next) => {
            if (next) child.stdin.write(userMessage(next))
            else {
              ending = true
              child.stdin.end()
            }
          },
          () => {
            ending = true
            child.stdin.end()
          },
        )
      }
    }
  })
  child.stderr.on('data', (d) => log.write(JSON.stringify({ at: new Date().toISOString(), stderr: String(d).slice(0, 2000) }) + '\n'))
  // The session counts as ended once its transcript is on disk, not merely
  // once the CLI exits: the host reads it straight after (phase 3), and a
  // resolve before the flush raced it.
  const done = new Promise((resolve) => {
    child.on('error', (e) => {
      log.end(() => resolve({ sessionId, code: null, error: e.code === 'ENOENT' ? `cannot run ${claude}: not found — set host.claude in env.config.json` : String(e.message) }))
    })
    child.on('close', (code) => {
      log.end(() => resolve({ sessionId, code }))
    })
  })
  // The CLI's own pid, so a sandbox can signal exactly this process and no
  // other (feat-run-self-checks).
  done.pid = child.pid
  // Stop from the hub: end the CLI; the promise still resolves when it exits.
  done.stop = () => {
    ending = true
    try {
      child.kill()
    } catch {}
  }
  return done
}

module.exports = { claudeArgs, commandFor, mcpConfigFor, runSession, userMessage, SERVER }
