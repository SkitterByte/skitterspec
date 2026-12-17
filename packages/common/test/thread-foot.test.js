'use strict'

/**
 * The thread reads as a chat: its reply box sits at the foot of the window
 * however short the thread is, and the messages stack up from it. Two layers
 * have to agree for that: the spec page lays the thread out as a column a
 * window tall, and the hub gives a thread's frame a window to be tall in,
 * rather than growing the frame to fit its content (which leaves no foot).
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { itemHtml } = require('../src/hub/page.js')
const page = require('../src/env/specpage.js')

const RULES = fs.readFileSync(path.join(__dirname, '..', 'assets', 'hub', 'hub.css'), 'utf8')
const rule = (selector) => {
  const m = [...RULES.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((b) => b[1].trim() === selector)
  assert.ok(m, `a ${selector} rule exists`)
  return m[2]
}

const ROW = { project: 'p', spec: 'feat-a', group: 'running', sentence: 's', served: true }
const frameOf = (html) => /<iframe class="pv"[^>]*>/.exec(html)[0]

test('a thread\'s frame is not fitted to its content, so it has a foot to keep the box at', () => {
  const tag = frameOf(itemHtml({ ...ROW, turn: { current: { id: 'q1', type: 'question' } } }))
  assert.match(tag, /\?tab=turn/)
  assert.match(tag, /data-thread/)
  assert.doesNotMatch(tag, /data-fit|scrolling="no"/)
})

// STAYS SILENT: a spec with no thread keeps the fitted frame it had.
test('a page with no thread keeps its fitted frame', () => {
  const tag = frameOf(itemHtml(ROW))
  assert.match(tag, /scrolling="no"/)
  assert.match(tag, /data-fit/)
  assert.doesNotMatch(tag, /data-thread/)
})

test('the hub pane holding a thread is one window tall, and the frame takes the rest', () => {
  assert.match(rule('.rd:has(> .pv[data-thread])'), /height:100dvh/)
  assert.match(rule('.rd .pv[data-thread]'), /flex:1 1 0/)
})

test('the thread page is a column a window tall, its messages packed down to the box', () => {
  const html = page.renderTabPage({ spec: 'feat-x', tab: 'turn', body: '<p>x</p>', foot: '<form></form>', strip: '<nav></nav>' })
  assert.match(html, /<body class="hub spec thread">/)
  assert.match(html, /body\.thread \{ [^}]*min-height:100dvh;display:flex;flex-direction:column/, 'the rule ships in the page')
  assert.match(rule('body.thread main.thread'), /flex:1 0 auto;justify-content:flex-end/)
})

// STAYS SILENT: the other tabs are documents, not a chat, and keep their flow.
test('a tab that is not the thread is not laid out as a chat', () => {
  const html = page.renderTabPage({ spec: 'feat-x', tab: 'summary', body: '<p>x</p>', strip: '<nav></nav>' })
  assert.match(html, /<body class="hub spec">/)
})
