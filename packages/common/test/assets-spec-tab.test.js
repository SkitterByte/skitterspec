'use strict'

/**
 * `/spec-tab` (feat-spec-tab) — the session's name, as a `spec-` command.
 *
 * The title is set by the `session-title` hook from the prompt that runs the
 * command, so the command file itself only reports. What it must not erode:
 * it is person-only (a title is set by a submitted prompt, so Claude running
 * it does nothing), and it is the one way to name a session the installed
 * docs mention — Claude Code's own `/rename` is honoured and not advertised.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ASSETS = path.join(__dirname, '..', 'assets')
const SRC = path.join(ASSETS, 'commands', 'spec-tab.md')
const DIST = path.join(__dirname, '..', '..', 'skitterspec', 'assets', 'commands', 'spec-tab.md')
const TEXT = fs.readFileSync(SRC, 'utf8')

test('it pre-executes the title verb with --tab and relays it', () => {
  assert.match(TEXT, /^!`\{\{exec\}\} skitterspec spec-env title --tab "\$ARGUMENTS"`$/m)
  assert.match(TEXT, /^allowed-tools: Bash\(\{\{exec\}\} skitterspec spec-env title:\*\)$/m)
  assert.match(TEXT, /Relay the engine output above verbatim\. Add nothing and run nothing else\./)
})

test('it is person-only, and says why', () => {
  assert.match(TEXT, /^disable-model-invocation: true$/m)
  assert.match(TEXT, /nothing here for Claude to run/)
})

test('the rules and the CLAUDE.md section name it', () => {
  assert.match(fs.readFileSync(path.join(ASSETS, 'rules', 'spec-planning.md'), 'utf8'), /`\/spec-tab <name>`/)
  assert.match(fs.readFileSync(path.join(ASSETS, 'claude-md-section.md'), 'utf8'), /`\/spec-tab`/)
})

test('the built distribution ships it', () => {
  assert.ok(fs.existsSync(DIST), `${DIST} — run pnpm build`)
})

// THE HOOK IS LEFT OUT, deliberately: `session-title.cjs` explains itself by
// what `/rename` does, in comments nobody is told to type.
test('no installed doc, rule, skill or command tells anyone to /rename', () => {
  const hits = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'hooks') walk(at)
      } else if (/\.(md|json|html)$/.test(entry.name) && /\/rename\b/.test(fs.readFileSync(at, 'utf8'))) {
        hits.push(path.relative(ASSETS, at))
      }
    }
  }
  walk(ASSETS)
  assert.deepStrictEqual(hits, [])
})

test('stays silent: an asset that renames something else is not a hit', () => {
  // `spec-review` talks about renamed files; the check is for the command.
  assert.match(fs.readFileSync(path.join(ASSETS, 'skills', 'spec-review', 'SKILL.md'), 'utf8'), /rename/)
})
