'use strict'

/**
 * The hub's home-screen icon and web app manifest (feat-hub-address, phase 2).
 *
 * The icon is drawn here and encoded as a PNG with `zlib`, rather than kept
 * as a binary in the repo: four tiles on the design's accent, at whatever
 * size a phone asks for. It is a few kilobytes and is drawn once per size.
 */

const zlib = require('node:zlib')

const SIZES = [180, 192, 512]
// tokens.css: --accent and --on-accent, light theme.
const ACCENT = [0x0b, 0x5f, 0xd0]
const ON_ACCENT = [0xff, 0xff, 0xff]

let CRC_TABLE = null
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      CRC_TABLE[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** An RGB PNG from `pixel(x, y) → [r, g, b]`. */
function encodePng(size, pixel) {
  const row = 1 + size * 3
  const raw = Buffer.alloc(row * size)
  for (let y = 0; y < size; y += 1) {
    raw[y * row] = 0 // filter: none
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = pixel(x, y)
      const o = y * row + 1 + x * 3
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/**
 * Four rounded tiles in the middle 50%, inside the 80% safe zone a maskable
 * icon is cropped to, so Android's circle and iOS's rounded square both keep
 * them whole.
 */
function drawIcon(size) {
  const inner = size * 0.5
  const start = (size - inner) / 2
  const gap = inner * 0.12
  const tile = (inner - gap) / 2
  const radius = tile * 0.22
  const inTile = (x, y) => {
    for (const ty of [0, 1]) {
      for (const tx of [0, 1]) {
        const x0 = start + tx * (tile + gap)
        const y0 = start + ty * (tile + gap)
        if (x < x0 || y < y0 || x >= x0 + tile || y >= y0 + tile) continue
        const cx = Math.min(Math.max(x, x0 + radius), x0 + tile - radius)
        const cy = Math.min(Math.max(y, y0 + radius), y0 + tile - radius)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) return true
      }
    }
    return false
  }
  return encodePng(size, (x, y) => (inTile(x + 0.5, y + 0.5) ? ON_ACCENT : ACCENT))
}

const cache = new Map()
/** The icon PNG at `size`, or null for a size the hub does not serve. */
function iconPng(size) {
  if (!SIZES.includes(size)) return null
  if (!cache.has(size)) cache.set(size, drawIcon(size))
  return cache.get(size)
}

/**
 * The manifest, served from `/<token>/manifest.webmanifest`, so every URL in
 * it is relative to the tokened address.
 *
 * `start_url` IS the tokened address, deliberately: iOS gives a home-screen
 * web app its own cookie store, apart from Safari's, so an icon that started
 * at the bare address would open on a 404 however well Safari was paired.
 */
function manifest() {
  return {
    name: 'Skitterspec hub',
    short_name: 'Hub',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0b5fd0',
    icons: [192, 512].map((s) => ({ src: `./_icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any maskable' })),
  }
}

// tokens.css: --needs and --on-needs, light theme.
const NEEDS = '#b8430a'
const ON_NEEDS = '#ffffff'
const hex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`

/**
 * The tab's icon (feat-hub-agents-home phase 2): the four tiles, and where
 * something needs you, a badge with how many over them. Nine and over is
 * `9+`, which is as much as a 16px tab can carry. Pure.
 */
function faviconSvg(count = 0) {
  const n = Number.isInteger(count) && count > 0 ? count : 0
  const tiles = [[8, 8], [17, 8], [8, 17], [17, 17]].map(([x, y]) => `<rect x="${x}" y="${y}" width="7" height="7" rx="1.5" fill="${hex(ON_ACCENT)}"/>`).join('')
  const badge = n
    ? `<circle cx="23" cy="9" r="9" fill="${NEEDS}"/><text x="23" y="13" font-family="sans-serif" font-size="${n > 9 ? 9 : 12}" font-weight="700" text-anchor="middle" fill="${ON_NEEDS}">${n > 9 ? '9+' : n}</text>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${hex(ACCENT)}"/>${tiles}${badge}</svg>`
}

/** The icon as a `data:` address, for a `<link rel="icon">`. Pure. */
const faviconHref = (count) => `data:image/svg+xml,${encodeURIComponent(faviconSvg(count))}`

module.exports = { SIZES, iconPng, manifest, encodePng, crc32, faviconSvg, faviconHref }
