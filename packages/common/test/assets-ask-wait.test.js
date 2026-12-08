'use strict'

/**
 * The skills put their decision points to the reader through the spec's page
 * and wait for the answer (feat-spec-page-questions phase 3). The rule is
 * prose, so what is checkable is that each decision point names the shared
 * file, that the file names the engine's commands rather than inventing a
 * watcher, and that a `file://` page starts no wait anywhere.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting that "ask" appears.
 * Every skill already said "ask". The assertions are on the commands, the
 * refusals and the place each decision point routes to.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const asset = (...p) => fs.readFileSync(path.join(__dirname, '..', 'assets', ...p), 'utf8')
const wait = asset('skills', 'spec-diff', 'ask-wait.md')
const POINTER = /\.claude\/skills\/spec-diff\/ask-wait\.md/

test('ask-wait.md names the engine\'s commands for each step, never a hand-written watcher', () => {
  assert.match(wait, /skitterspec spec-env ask <spec> --file <q\.json> --json/)
  assert.match(wait, /skitterspec spec-env ask wait <spec> --since <since>/)
  assert.match(wait, /skitterspec spec-env ask <spec> --claim-since <since> --json/)
  assert.match(wait, /add `--all`/)
  assert.match(wait, /skitterspec spec-env ask answer <spec> <id> --option <value>/)
  assert.match(wait, /The wait is the engine's command\. Do not write one\./)
  assert.match(wait, /\*\*Pass no timeout\.\*\*/)
})

test('ask-wait.md: post and wait, never a picker as well; the first answer wins', () => {
  assert.match(wait, /Do not raise the terminal picker as well/)
  assert.match(wait, /The first answer wins/)
  assert.match(wait, /Never merge two answers/)
  assert.match(wait, /re-arm on the\s+\*\*same\*\* `--since`/)
})

test('ask-wait.md: only the four decision points, and permission prompts stay in the tab', () => {
  for (const where of ['offered-unblocks.md', 'spec-reports.md', 'autonomous.md', 'spec/SKILL.md']) assert.ok(wait.includes(where), where)
  assert.match(wait, /Permission prompts and free-form conversation stay in the tab/)
})

test('each decision point routes through ask-wait.md, and says a file:// page starts no wait', () => {
  const places = {
    'offered-unblocks': asset('rules', 'offered-unblocks.md'),
    'spec-reports': asset('rules', 'spec-reports.md'),
    autonomous: asset('skills', 'spec-next', 'autonomous.md'),
    spec: asset('skills', 'spec', 'SKILL.md'),
  }
  for (const [name, text] of Object.entries(places)) {
    assert.match(text, POINTER, `${name} points at ask-wait.md`)
    assert.match(text, /`file:\/\/`\s+page starts no wait/, `${name} says a file:// page starts no wait`)
  }
  assert.match(wait, /## A `file:\/\/` page starts no wait/)
})

// The once-per-obligation contract must survive the move to the page: posting
// raises the offer, so posting spends it, and neither option is recommended.
test('an offered unblock through the page keeps its contract', () => {
  const rule = asset('rules', 'offered-unblocks.md')
  assert.match(rule, /the\s+label verbatim and no `hint` on either, so neither reads as\s+recommended/)
  assert.match(rule, /post it to\s+the page, which raises it too/)
  assert.match(rule, /never add a third option/)
})

test('the follow-up offer and the autonomous stop name their options', () => {
  assert.match(asset('rules', 'spec-reports.md'), /with `Spec it now` and `Not now`/)
  const auto = asset('skills', 'spec-next', 'autonomous.md')
  assert.match(auto, /A decision the spec left open is asked, not only reported/)
  assert.match(auto, /A claimed answer is\s+recorded in the spec's Changelog/)
})

// STAYS SILENT: a new spec's first grill has no folder, so no page to answer
// on. The skill must not promise one.
test('the grill uses the page only once the spec has a folder', () => {
  const spec = asset('skills', 'spec', 'SKILL.md')
  assert.match(spec, /A new spec's first grill has no page yet/)
  assert.match(spec, /Claim with `--all`/)
})
