'use strict'

/**
 * A QR code encoder, small and dependency-free (feat-hub-address, phase 3).
 *
 * Byte mode, error correction M, versions 1 to 10: up to 213 bytes, which
 * fits any hub link with room to spare. It follows ISO/IEC 18004 the way
 * most small encoders do: data codewords, Reed–Solomon error correction per
 * block, interleaving, the function patterns, then whichever of the eight
 * masks scores the lowest penalty.
 *
 * A QR code that looks right proves nothing, so the tests decode what this
 * draws with an independent decoder (`jsqr`, dev-only) and compare the text.
 */

// Per version, error correction M: [ec codewords per block, [blocks, data
// codewords per block], ...]. ISO/IEC 18004 table 9.
const BLOCKS_M = {
  1: [10, [1, 16]],
  2: [16, [1, 28]],
  3: [26, [1, 44]],
  4: [18, [2, 32]],
  5: [24, [2, 43]],
  6: [16, [4, 27]],
  7: [18, [4, 31]],
  8: [22, [2, 38], [2, 39]],
  9: [22, [3, 36], [2, 37]],
  10: [26, [4, 43], [1, 44]],
}
const ALIGN = { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] }
const MAX_VERSION = 10
// Error correction level M in the format bits.
const EC_BITS_M = 0b00

/* --------------------------------------------------------------------------
 * GF(256) and Reed–Solomon
 * ------------------------------------------------------------------------ */

const EXP = new Uint8Array(512)
const LOG = new Uint8Array(256)
;(() => {
  let x = 1
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x
    LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255]
})()

const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]])

function generator(degree) {
  let poly = [1]
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0)
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j]
      next[j + 1] ^= mul(poly[j], EXP[i])
    }
    poly = next
  }
  return poly
}

function ecCodewords(data, degree) {
  const gen = generator(degree)
  const rem = new Array(degree).fill(0)
  for (const byte of data) {
    const factor = byte ^ rem.shift()
    rem.push(0)
    for (let i = 0; i < degree; i += 1) rem[i] ^= mul(gen[i + 1], factor)
  }
  return rem
}

/* --------------------------------------------------------------------------
 * Codewords
 * ------------------------------------------------------------------------ */

function capacity(version) {
  const [, ...groups] = BLOCKS_M[version]
  return groups.reduce((n, [blocks, size]) => n + blocks * size, 0)
}

function pickVersion(byteLength) {
  for (let v = 1; v <= MAX_VERSION; v += 1) {
    const countBits = v < 10 ? 8 : 16
    if (4 + countBits + byteLength * 8 <= capacity(v) * 8) return v
  }
  return null
}

function dataCodewords(bytes, version) {
  const bits = []
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1)
  }
  push(0b0100, 4) // byte mode
  push(bytes.length, version < 10 ? 8 : 16)
  for (const b of bytes) push(b, 8)
  const total = capacity(version) * 8
  push(0, Math.min(4, total - bits.length)) // terminator
  while (bits.length % 8) bits.push(0)
  const words = []
  for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))
  for (let pad = 0xec; words.length < capacity(version); pad ^= 0xec ^ 0x11) words.push(pad)
  return words
}

function interleave(data, version) {
  const [ecLen, ...groups] = BLOCKS_M[version]
  const blocks = []
  let at = 0
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i += 1) {
      const d = data.slice(at, at + size)
      at += size
      blocks.push({ d, e: ecCodewords(d, ecLen) })
    }
  }
  const out = []
  const longest = Math.max(...blocks.map((b) => b.d.length))
  for (let i = 0; i < longest; i += 1) for (const b of blocks) if (i < b.d.length) out.push(b.d[i])
  for (let i = 0; i < ecLen; i += 1) for (const b of blocks) out.push(b.e[i])
  return out
}

/* --------------------------------------------------------------------------
 * The matrix
 * ------------------------------------------------------------------------ */

function bch(value, poly, polyDegree) {
  let v = value << polyDegree
  const top = 1 << polyDegree
  for (let shift = 31 - Math.clz32(v); shift >= polyDegree; shift = 31 - Math.clz32(v)) {
    v ^= poly << (shift - polyDegree)
    if (v < top) break
  }
  return (value << polyDegree) | v
}

function formatBits(mask) {
  return bch((EC_BITS_M << 3) | mask, 0x537, 10) ^ 0x5412
}

function versionBits(version) {
  return bch(version, 0x1f25, 12)
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
]

function baseMatrix(version) {
  const size = version * 4 + 17
  const dark = Array.from({ length: size }, () => new Array(size).fill(false))
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false))
  const set = (r, c, v) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return
    dark[r][c] = v
    fixed[r][c] = true
  }
  // Finders and their separators.
  for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4))
        set(r0 + r, c0 + c, on)
      }
    }
  }
  // Timing.
  for (let i = 8; i < size - 8; i += 1) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  // Alignment patterns, skipping the three that would sit on a finder.
  const pos = ALIGN[version] || []
  for (const r of pos) {
    for (const c of pos) {
      if ((r === 6 && c === 6) || (r === 6 && c === pos[pos.length - 1]) || (r === pos[pos.length - 1] && c === 6)) continue
      for (let dr = -2; dr <= 2; dr += 1) for (let dc = -2; dc <= 2; dc += 1) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1)
    }
  }
  // Reserve the format areas (written per mask) and the dark module.
  for (let i = 0; i < 9; i += 1) {
    if (!fixed[8][i]) set(8, i, false)
    if (!fixed[i][8]) set(i, 8, false)
  }
  for (let i = 0; i < 8; i += 1) {
    set(8, size - 1 - i, false)
    set(size - 1 - i, 8, false)
  }
  set(size - 8, 8, true)
  // Version information, from version 7.
  if (version >= 7) {
    const bits = versionBits(version)
    for (let i = 0; i < 18; i += 1) {
      const on = ((bits >>> i) & 1) === 1
      const a = Math.floor(i / 3)
      const b = (i % 3) + size - 11
      set(a, b, on)
      set(b, a, on)
    }
  }
  return { size, dark, fixed }
}

function placeData(base, codewords) {
  const { size, fixed } = base
  const dark = base.dark.map((row) => row.slice())
  let bit = 0
  const total = codewords.length * 8
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const c = right - j
        const upward = ((right + 1) & 2) === 0
        const r = upward ? size - 1 - vert : vert
        if (fixed[r][c]) continue
        if (bit < total) dark[r][c] = ((codewords[bit >>> 3] >>> (7 - (bit & 7))) & 1) === 1
        bit += 1
      }
    }
  }
  return dark
}

function applyMask(base, dark, mask) {
  const { size, fixed } = base
  const out = dark.map((row) => row.slice())
  for (let r = 0; r < size; r += 1) for (let c = 0; c < size; c += 1) if (!fixed[r][c] && MASKS[mask](r, c)) out[r][c] = !out[r][c]
  const bits = formatBits(mask)
  const bitAt = (i) => ((bits >>> i) & 1) === 1
  // Around the top-left finder.
  for (let i = 0; i <= 5; i += 1) out[i][8] = bitAt(i)
  out[7][8] = bitAt(6)
  out[8][8] = bitAt(7)
  out[8][7] = bitAt(8)
  for (let i = 9; i < 15; i += 1) out[8][14 - i] = bitAt(i)
  // Split between the other two.
  for (let i = 0; i < 8; i += 1) out[8][size - 1 - i] = bitAt(i)
  for (let i = 8; i < 15; i += 1) out[size - 15 + i][8] = bitAt(i)
  out[size - 8][8] = true
  return out
}

function penalty(m) {
  const size = m.length
  let score = 0
  const runs = (get) => {
    for (let a = 0; a < size; a += 1) {
      let run = 1
      for (let b = 1; b <= size; b += 1) {
        if (b < size && get(a, b) === get(a, b - 1)) run += 1
        else {
          if (run >= 5) score += run - 2
          run = 1
        }
      }
    }
  }
  runs((r, c) => m[r][c])
  runs((c, r) => m[r][c])
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = m[r][c]
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3
    }
  }
  const finderLike = (get) => {
    const pat = [true, false, true, true, true, false, true]
    for (let a = 0; a < size; a += 1) {
      for (let b = 0; b + 7 <= size; b += 1) {
        if (!pat.every((p, k) => get(a, b + k) === p)) continue
        const lightBefore = [1, 2, 3, 4].every((k) => b - k < 0 || !get(a, b - k))
        const lightAfter = [0, 1, 2, 3].every((k) => b + 7 + k >= size || !get(a, b + 7 + k))
        if (lightBefore || lightAfter) score += 40
      }
    }
  }
  finderLike((r, c) => m[r][c])
  finderLike((c, r) => m[r][c])
  let darkCount = 0
  for (const row of m) for (const v of row) if (v) darkCount += 1
  score += Math.floor(Math.abs((darkCount * 20) / (size * size) - 10)) * 10
  return score
}

/**
 * Encode `text` (UTF-8) as a QR matrix: an array of rows, `true` for dark.
 * Throws when the text is too long for version 10.
 */
function encode(text) {
  const bytes = Buffer.from(String(text), 'utf8')
  const version = pickVersion(bytes.length)
  if (!version) throw new Error(`too long for a QR code here (${bytes.length} bytes; the most is ${capacity(MAX_VERSION) - 2})`)
  const codewords = interleave(dataCodewords(bytes, version), version)
  const base = baseMatrix(version)
  const placed = placeData(base, codewords)
  let best = null
  for (let mask = 0; mask < 8; mask += 1) {
    const m = applyMask(base, placed, mask)
    const p = penalty(m)
    if (!best || p < best.p) best = { m, p }
  }
  return best.m
}

/**
 * The code as terminal text, two rows per line in half blocks.
 *
 * A FILLED cell is a LIGHT module, so the code reads right on a dark
 * terminal, which is what draws filled cells light. On a light terminal it
 * comes out inverted, which current phone cameras (Android and iOS) read too.
 * No colour codes: the output is also relayed as plain text by `/spec-hub`.
 */
function toTerminal(matrix, { quiet = 2 } = {}) {
  const size = matrix.length + quiet * 2
  const light = (r, c) => {
    const rr = r - quiet
    const cc = c - quiet
    if (rr < 0 || cc < 0 || rr >= matrix.length || cc >= matrix.length) return true
    return !matrix[rr][cc]
  }
  const lines = []
  for (let r = 0; r < size; r += 2) {
    let line = ''
    for (let c = 0; c < size; c += 1) {
      const top = light(r, c)
      const bottom = r + 1 < size ? light(r + 1, c) : false
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' '
    }
    lines.push(line)
  }
  return lines.join('\n')
}

/**
 * The code as an SVG: dark modules on a white tile with a 4-module margin.
 * Each shape names its own fill AND stroke: a page's CSS on `svg` (the hub's
 * icon style strokes in currentColor) is inherited by any shape that leaves
 * one out, and a stroke one module wide smears the code (bug-hub-qr-blob).
 */
function toSvg(matrix, { quiet = 4, title = 'QR code' } = {}) {
  const size = matrix.length + quiet * 2
  let d = ''
  matrix.forEach((row, r) => row.forEach((on, c) => {
    if (on) d += `M${c + quiet} ${r + quiet}h1v1h-1z`
  }))
  const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x])
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${esc(title)}"><rect width="${size}" height="${size}" fill="#fff" stroke="none"/><path d="${d}" fill="#000" stroke="none"/></svg>`
}

module.exports = { encode, toTerminal, toSvg, pickVersion, capacity, MAX_VERSION }
