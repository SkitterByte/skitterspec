'use strict'

/**
 * The permission prompt tool for one hosted session (feat-hub-hosted-agents
 * phase 2): a minimal stdio MCP server exposing `approve`, which the session's
 * `claude` calls through `--permission-prompt-tool mcp__skitterspec_host__approve`
 * for every prompt, AskUserQuestion included. It applies the host policy and
 * puts anything it must ask on the spec's page, blocking with no limit.
 *
 *   node approve.js <json config>
 *
 * The config (written by the host, never by a person) names the spec, the
 * verb, the worktree, the project, the engine entry and the log file.
 *
 * WHAT WOULD FOOL THIS: the MCP protocol is spoken by hand, as much of it as
 * `claude` uses for one tool. An unknown method with an id gets an empty
 * result rather than an error, so a newer client's extra calls do not break
 * the session; a newer client that changed the tool-call shape would show up
 * as every prompt being denied, which fails safe.
 */

const fs = require('node:fs')
const policy = require('./policy.js')
const bridge = require('./bridge.js')

const TOOL = 'approve'

function makeHandler(cfg, { askOnPage = bridge.askOnPage, exec, log = () => {} } = {}) {
  const one = bridge.queue()
  const remembered = new Set()
  const run = exec || ((args) => bridge.runEngine(args, { cwd: cfg.project, entry: cfg.engine }))
  const ask = (q) => one(() => askOnPage(cfg.spec, q, { exec: run, log }))
  return async function approve(args) {
    const toolName = String((args && args.tool_name) || '')
    const input = (args && args.input) || {}
    const d = policy.decide(toolName, input, { worktree: cfg.worktree, verb: cfg.verb, permissions: cfg.permissions || {} })
    log({ tool: toolName, policy: d.action })
    if (d.action === 'allow') return { behavior: 'allow', updatedInput: input }
    if (d.action === 'deny') return { behavior: 'deny', message: d.message }
    if (toolName === 'AskUserQuestion') {
      const byQuestion = {}
      for (const q of input.questions || []) byQuestion[q.question] = await ask(bridge.questionToAsk(q))
      return { behavior: 'allow', updatedInput: bridge.answersToInput(input, byQuestion) }
    }
    if (remembered.has(toolName)) return { behavior: 'allow', updatedInput: input }
    const claimed = await ask(bridge.permissionToAsk(toolName, input))
    const { decision, remember } = bridge.permissionDecision(claimed, input)
    if (remember) remembered.add(toolName)
    return decision
  }
}

/** Speaks MCP over newline-delimited JSON on the given streams. */
function serve(approve, { stdin = process.stdin, stdout = process.stdout } = {}) {
  const send = (o) => stdout.write(JSON.stringify(o) + '\n')
  let buf = ''
  stdin.setEncoding('utf8')
  stdin.on('data', (d) => {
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
      handle(m)
    }
  })
  async function handle(m) {
    if (m.method === 'initialize') {
      return send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'skitterspec-host', version: '1' } } })
    }
    if (m.method === 'tools/list') {
      return send({
        jsonrpc: '2.0',
        id: m.id,
        result: { tools: [{ name: TOOL, description: 'skitterspec host: answers a hosted session\'s permission prompts and questions', inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] } }] },
      })
    }
    if (m.method === 'tools/call') {
      let decision
      try {
        decision = await approve((m.params && m.params.arguments) || {})
      } catch (e) {
        decision = { behavior: 'deny', message: `The host could not reach the page: ${e && e.message}` }
      }
      return send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(decision) }] } })
    }
    if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} })
  }
}

module.exports = { makeHandler, serve, TOOL }

if (require.main === module) {
  const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  const log = cfg.log ? (e) => fs.appendFileSync(cfg.log, JSON.stringify({ at: new Date().toISOString(), approve: e }) + '\n') : () => {}
  serve(makeHandler(cfg, { log }))
}
