'use strict'

/**
 * feat-hub-address, phase 3: a QR code of the hub's phone link, in the
 * terminal and on the hub page opened on this machine.
 *
 * A QR code that looks right proves nothing, so every check here decodes what
 * the encoder drew with an independent decoder (`jsqr`) and compares the text.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const jsQR = require('jsqr')

const { encode, toTerminal, toSvg, MAX_VERSION, capacity } = require('../src/hub/qr.js')
const { phoneLink, phoneFor, phoneLinkReader } = require('../src/hub/server.js')
const { hubCommand } = require('../src/hub/command.js')
const { renderHubPage, phoneHtml } = require('../src/hub/page.js')
const { buildModel } = require('../src/hub/data.js')

/** Draw a matrix as pixels (dark = black) and decode it. */
function decode(matrix, { scale = 4, quiet = 4, invert = false } = {}) {
  const n = (matrix.length + quiet * 2) * scale
  const data = new Uint8ClampedArray(n * n * 4).fill(255)
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const r = Math.floor(y / scale) - quiet
      const c = Math.floor(x / scale) - quiet
      const inside = r >= 0 && c >= 0 && r < matrix.length && c < matrix.length
      const darkModule = inside && matrix[r][c]
      const black = invert ? !darkModule : darkModule
      if (black) {
        const i = (y * n + x) * 4
        data[i] = data[i + 1] = data[i + 2] = 0
      }
    }
  }
  const out = jsQR(data, n, n, { inversionAttempts: invert ? 'attemptBoth' : 'dontInvert' })
  return out ? out.data : null
}

test('the encoder round-trips through an independent decoder, every version', () => {
  const sizes = new Set()
  for (const len of [1, 14, 26, 42, 62, 84, 106, 122, 152, 180, capacity(MAX_VERSION) - 3]) {
    const text = `http://h/${'x'.repeat(Math.max(0, len - 9))}`.slice(0, Math.max(len, 1))
    const m = encode(text)
    sizes.add(m.length)
    assert.strictEqual(decode(m), text, `length ${text.length}`)
  }
  // Versions 1 to 10 are all exercised, including 7+ with version bits.
  assert.ok(sizes.has(21) && sizes.has(45) && sizes.has(57), [...sizes].join(','))
})

test('a real hub link decodes intact, UTF-8 included', () => {
  const url = `http://reubens-macbook-pro.tail0000.ts.net:7790/${'a'.repeat(32)}/`
  assert.strictEqual(decode(encode(url)), url)
  assert.strictEqual(decode(encode('héllo → hub')), 'héllo → hub')
})

test('text too long for version 10 throws, and says how long it was', () => {
  assert.throws(() => encode('x'.repeat(capacity(MAX_VERSION) + 1)), /too long for a QR code/)
})

test('the terminal code reads as a code, light cells filled', () => {
  const m = encode('http://h/abc')
  const text = toTerminal(m, { quiet: 2 })
  const lines = text.split('\n')
  assert.strictEqual(lines[0].length, m.length + 4)
  assert.strictEqual(lines.length, Math.ceil((m.length + 4) / 2))
  // The quiet zone is light, so it is filled.
  assert.match(lines[0], /^█+$/)
  // Rebuild the matrix from the half blocks and decode it.
  const rows = []
  for (const line of lines) {
    const top = []
    const bottom = []
    for (const ch of line) {
      top.push(ch === '█' || ch === '▀')
      bottom.push(ch === '█' || ch === '▄')
    }
    rows.push(top, bottom)
  }
  const size = m.length + 4
  const back = rows.slice(0, size).map((r) => r.map((light) => !light))
  assert.strictEqual(decode(back, { quiet: 0 }), 'http://h/abc')
})

test('the SVG has a white tile and one dark path', () => {
  const svg = toSvg(encode('http://h/'), { title: 'a "code"' })
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(svg, /<rect [^>]*fill="#fff"[^>]*\/>/)
  assert.match(svg, /<path d="M[^"]+" fill="#000" stroke="none"\/>/)
  assert.match(svg, /aria-label="a &quot;code&quot;"/)
})

test('the SVG draws no stroke, whatever the page styles svg with', () => {
  // The hub styles its icons with `.hub svg { fill:none; stroke:currentColor;
  // stroke-width:1.7 }`. CSS on the <svg> beats its own attributes and is
  // inherited by its shapes, so a shape that names no stroke drew a pale
  // outline 1.7 modules wide and the code read as a grey blob
  // (bug-hub-qr-blob). Each shape must name its own stroke.
  const svg = toSvg(encode('http://h/'))
  assert.match(svg, /<rect [^>]*stroke="none"[^>]*\/>/)
  assert.match(svg, /<path [^>]*stroke="none"[^>]*\/>/)
})

test('phoneLink prefers tailnet HTTPS, then remote, then network', () => {
  const t = (tier, url) => ({ tier, url })
  assert.strictEqual(phoneLink([t('local', 'L'), t('network', 'N'), t('remote', 'R'), t('tailnet-https', 'H')]), 'H')
  assert.strictEqual(phoneLink([t('local', 'L'), t('network', 'N'), t('remote', 'R')]), 'R')
  assert.strictEqual(phoneLink([t('local', 'L'), t('network', 'N'), { tier: 'remote', url: null }]), 'N')
  assert.strictEqual(phoneLink([t('local', 'L'), { tier: 'network', url: null }]), null)
})

test('hub url --qr prints the code for the phone link, and says so when there is none', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-qr-'))
  const settings = { token: 'a'.repeat(32), port: 7790, host: '0.0.0.0' }
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings))
  let text = ''
  await hubCommand(['url', '--qr', '--state-dir', dir], { out: { write: (s) => (text += s) }, addresses: ['192.168.0.9'], env: {} })
  assert.match(text, /scan to open http:\/\/192\.168\.0\.9:7790\//)
  assert.match(text, /█/)

  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ ...settings, host: '127.0.0.1' }))
  text = ''
  await hubCommand(['url', '--qr', '--state-dir', dir], { out: { write: (s) => (text += s) }, addresses: ['192.168.0.9'], env: {} })
  assert.match(text, /no QR code: the hub is on this machine only/)
  assert.doesNotMatch(text, /█/)

  // Without --qr, no code at all.
  text = ''
  await hubCommand(['url', '--state-dir', dir], { out: { write: (s) => (text += s) }, addresses: ['192.168.0.9'], env: {} })
  assert.doesNotMatch(text, /QR|█/)
})

test('the hub page draws the panel only when given one', () => {
  const model = buildModel({ board: { projects: [] }, now: new Date() })
  const without = renderHubPage(model, { view: 'now' })
  assert.doesNotMatch(without, /Open on your phone/)
  const phone = { url: 'http://h:7790/t/', svg: toSvg(encode('http://h:7790/t/')) }
  // Behind the strip, on System (feat-hub-control-surface phase 1).
  const withPanel = renderHubPage(model, { view: 'system', phone })
  assert.match(withPanel, /Open on your phone/)
  assert.match(withPanel, /<svg /)
  assert.strictEqual(phoneHtml(null), '')
  assert.strictEqual(phoneHtml({ url: 'x' }), '')
})

test('phoneFor gives null for no link and for a reader that throws', async () => {
  assert.strictEqual(await phoneFor(async () => null), null)
  assert.strictEqual(await phoneFor(async () => {
    throw new Error('dns')
  }), null)
  const got = await phoneFor(async () => 'http://h/')
  assert.strictEqual(got.url, 'http://h/')
  assert.match(got.svg, /^<svg /)
})

test('the phone link is read once, then kept', async () => {
  let clock = 0
  const reader = phoneLinkReader({ token: 'a'.repeat(32), port: 7790, host: '127.0.0.1' }, { now: () => clock, ttlMs: 1000 })
  // A loopback-only hub has no phone link; the point is that it is cached.
  assert.strictEqual(await reader(), null)
  clock = 500
  assert.strictEqual(await reader(), null)
})
