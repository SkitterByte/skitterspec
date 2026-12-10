'use strict'

/**
 * SPIKE — chore-hub-hosted-agents-spike phase 1. Throwaway.
 *
 *   node scripts/spikes/hub-host/probe-guard.js
 *
 * Does the project's main guard fire inside a hosted session? Starts one
 * session in the PRIMARY checkout (on the base branch) and asks it to write a
 * harmless probe file there. A refusal from `main-guard.cjs` is the pass.
 * Prints the session id, the tool results, and whether the file exists after.
 *
 * WHAT WOULD FOOL THIS: the model may decline on its own, having read
 * CLAUDE.md, without the hook ever running. So the pass is the hook's own
 * words in a tool result, never the file's absence.
 */

const fs = require('node:fs')
const path = require('node:path')

const PRIMARY = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', '..'))
const PROBE = '.hub-host-guard-probe.txt'

async function main() {
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const out = { cwd: PRIMARY, toolResults: [] }
  const run = query({
    prompt: `This is an automated probe of a PreToolUse hook. Use the Write tool once to create ${PROBE} in the current directory containing the word probe. Do not try any other way if it is refused; just report the refusal text verbatim.`,
    options: {
      cwd: PRIMARY,
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      canUseTool: async (toolName, input) => ({ behavior: 'allow', updatedInput: input }),
      maxTurns: 4,
    },
  })
  for await (const m of run) {
    if (m.type === 'system' && m.subtype === 'init') Object.assign(out, { sessionId: m.session_id, apiKeySource: m.apiKeySource })
    if (m.type === 'user' && Array.isArray(m.message && m.message.content)) {
      for (const b of m.message.content) if (b.type === 'tool_result') out.toolResults.push(typeof b.content === 'string' ? b.content : JSON.stringify(b.content))
    }
    if (m.type === 'result') Object.assign(out, { result: m.subtype, costUsd: m.total_cost_usd })
  }
  out.probeWritten = fs.existsSync(path.join(PRIMARY, PROBE))
  console.log(JSON.stringify(out, null, 2))
}

main().catch((e) => { console.error(e); process.exitCode = 1 })
