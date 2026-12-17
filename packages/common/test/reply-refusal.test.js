'use strict'

/**
 * bug-reply-raw-error: a refusal the reply box cannot read as a sentence is
 * said as one plain line naming the status, never pasted in whole. The page's
 * own server refuses in a short text/plain sentence, which is still said as
 * it came. The script is run as the page runs it, in a vm over a small fake
 * of the reply form, so what is asserted is what the reader would see.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const vm = require('node:vm')

const page = require('../src/env/specpage.js')

const HTML_501 = '<!DOCTYPE HTML>\n<html lang="en"><head><title>Error response</title></head><body><h1>Error response</h1><p>Error code: 501</p><p>Message: Unsupported method (\'POST\').</p></body></html>\n'

// The reply script, from a page with a reply box: the one that wires it.
function replyScript() {
  const html = page.renderTabPage({ spec: 'feat-x', tab: 'turn', body: '<p>x</p>', foot: '<form data-reply></form>', strip: '<nav></nav>' })
  const s = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((b) => b.includes("wire(document.querySelector('form[data-reply]'))"))
  assert.ok(s, 'the page carries the reply script')
  return s
}

function el(extra = {}) {
  const on = {}
  const attrs = {}
  return {
    on, hidden: true, disabled: false, value: '', textContent: '', placeholder: '', type: '', files: null,
    addEventListener: (k, f) => { on[k] = f },
    setAttribute: (k, v) => { attrs[k] = String(v) },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
    removeAttribute: (k) => { delete attrs[k] },
    focus() {},
    ...extra,
  }
}

// A reply form with a typed note, and the fetch the page will call.
function run(respond) {
  const err = el()
  const box = el({ value: 'ok looks perfect' })
  const send = el()
  const parts = { '[data-err]': err, '[data-send]': send, textarea: box, '[data-chip]': el(), '[data-kbd]': el() }
  const form = el({ action: 'reply', querySelector: (s) => parts[s] || null, querySelectorAll: () => [] })
  const document = {
    body: { classList: { toggle() {} } },
    documentElement: { style: { setProperty() {} } },
    getElementById: () => null,
    createElement: () => el(),
    querySelector: (s) => (s === 'form[data-reply]' ? form : null),
    querySelectorAll: () => [],
    addEventListener() {},
    dispatchEvent() {},
  }
  function FormData() { return { forEach: (f) => f(box.value, 'note') } }
  const fetch = () => Promise.resolve(respond)
  const window = { fetch, FormData, parent: null }
  window.parent = window
  vm.runInNewContext(replyScript(), { document, window, fetch, FormData, navigator: {}, CustomEvent: function () {}, JSON, Promise })
  form.on.submit({ preventDefault() {} })
  return new Promise((ok) => setImmediate(() => setImmediate(() => ok({ err, box }))))
}

const reply = (status, type, body) => ({ ok: status < 400, status, headers: { get: (k) => (/content-type/i.test(k) ? type : null) }, text: () => Promise.resolve(body), json: () => Promise.resolve({}) })

test('an HTML error page is said as one line naming its status, and the note is kept', async () => {
  const { err, box } = await run(reply(501, 'text/html;charset=utf-8', HTML_501))
  assert.strictEqual(err.hidden, false, 'the refusal is shown')
  assert.doesNotMatch(err.textContent, /<|DOCTYPE/i, 'no markup reaches the box')
  assert.match(err.textContent, /501/)
  assert.match(err.textContent, /Your text is kept/)
  assert.strictEqual(box.value, 'ok looks perfect')
})

// STAYS SILENT: the page's own refusal is a sentence, and is said as it came.
test('the server\'s own short text refusal is still said in its words', async () => {
  const { err, box } = await run(reply(422, 'text/plain; charset=utf-8', 'pick an option or type a reply, then send'))
  assert.strictEqual(err.textContent, 'pick an option or type a reply, then send')
  assert.strictEqual(box.value, 'ok looks perfect')
})

test('a text refusal too long to be a sentence is said as its status', async () => {
  const { err } = await run(reply(502, 'text/plain', 'x'.repeat(2000)))
  assert.match(err.textContent, /502/)
  assert.ok(err.textContent.length < 200)
})

test('the screenshot attach path reads its refusal the same way', () => {
  const s = replyScript()
  assert.doesNotMatch(s, /r\.text\(\)\.then\(function \(t\) \{ throw new Error\(t\) \}\)/, 'attach no longer throws the raw body')
})
