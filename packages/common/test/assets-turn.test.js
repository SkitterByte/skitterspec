'use strict'

/**
 * The skills post their turn (feat-turn-engine phase 3). The rule is prose,
 * so what is checkable is that `turn.md` names the engine's commands, that
 * every skill that stops for the reader points at it, that each one takes its
 * turn again after an answer, and that an autonomous pause is one review item.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting that "turn"
 * appears. Every skill already said "end the turn". The assertions are on the
 * command, the pointer and the re-post with `--reply`.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const asset = (...p) => fs.readFileSync(path.join(__dirname, '..', 'assets', ...p), 'utf8')
const turn = asset('skills', 'spec-diff', 'turn.md')
const POINTER = /`\.claude\/skills\/spec-diff\/turn\.md`|\(`turn\.md`/

test('turn.md: post with the engine, never write a state', () => {
  assert.match(turn, /skitterspec spec-env turn post <spec> --file <turn\.json> --json/)
  assert.match(turn, /\*\*Never write a state\.\*\*/)
  for (const type of ['question', 'steps', 'message', 'wait', 'proof', 'review']) assert.ok(turn.includes(`\`${type}\``), type)
  assert.match(turn, /post it with `spec-env ask` first/)
})

test('turn.md: wait on the current item only, and take the turn after every item, even when nothing changed', () => {
  assert.match(turn, /## Wait on the current item only/)
  assert.match(turn, /--reply "<one line>"/)
  assert.match(turn, /\*\*`--changed`\*\*/)
  assert.match(turn, /\*\*even when nothing changed\*\*/)
  assert.match(turn, /on a \*\*new\*\* `--since`/)
})

test('turn.md: an autonomous pause is one review item; a file:// page posts nothing', () => {
  assert.match(turn, /\*\*An autonomous run's pause is one review item\*\*/)
  assert.match(turn, /\*\*A `file:\/\/` page\.\*\* No server reads it, so post nothing/)
})

test('every skill that stops for the reader points at turn.md', () => {
  const places = {
    'ask-wait': asset('skills', 'spec-diff', 'ask-wait.md'),
    'review-wait': asset('skills', 'spec-diff', 'review-wait.md'),
    'spec-next': asset('skills', 'spec-next', 'SKILL.md'),
    autonomous: asset('skills', 'spec-next', 'autonomous.md'),
  }
  for (const [name, text] of Object.entries(places)) assert.match(text, POINTER, `${name} points at turn.md`)
})

test('each wait takes the turn again with --reply after an answer', () => {
  const ask = asset('skills', 'spec-diff', 'ask-wait.md')
  assert.match(ask, /Where a turn is posted, take your turn \(`turn\.md`, \*After every item\*\):\s+post it again with `--reply`/)
  assert.match(ask, /Then take your turn\s+\(`turn\.md`, \*After every item\*\): post it again with `--reply`/)
  assert.match(asset('skills', 'spec-diff', 'review-wait.md'), /post the turn again\s+with `--reply`/)
  assert.match(asset('skills', 'spec-next', 'SKILL.md'), /After the verdict, post it\s+again with `--reply`/)
})

test('spec-next: a manual-steps stop holds no review item; an autonomous pause covers every phase built', () => {
  assert.match(asset('skills', 'spec-next', 'SKILL.md'), /its items the open steps in order and no review item/)
  assert.match(asset('skills', 'spec-next', 'autonomous.md'), /\*\*one review item covering every phase the run built\*\*/)
})

// bug-steps-before-their-commit: a manual stop whose steps need the commit
// first posted the steps, and the thread showed them with Done and no Commit.
// Steps the reader cannot do yet are not shown: the turn leads with the code's
// review, and the steps join it after the commit.
test('a stop whose steps need the commit first posts the review, not the steps', () => {
  const next = asset('skills', 'spec-next', 'SKILL.md')
  assert.match(next, /\*\*Steps\s+that\s+need\s+an\s+action\s+first\s+are\s+not\s+posted\s+either\.\*\*/)
  assert.match(next, /one\s+review\s+item\s+for\s+the\s+code\s+built\s+so\s+far/)
  assert.match(turn, /When\s+the\s+steps\s+need\s+the\s+commit\s+first,\s+the\s+turn\s+holds\s+no\s+step\s+item/)
  assert.doesNotMatch(turn, /that is\s+not an item, and the turn holds the steps alone/, 'the old rule, which put steps before their commit')
})
