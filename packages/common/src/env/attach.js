'use strict'

/**
 * Screenshots sent with a reply (feat-hub-thread phase 5, decision 6).
 *
 * An image arrives from a browser, so nothing about it is trusted:
 *
 * - ITS TYPE IS READ FROM ITS BYTES, never from what the request declared.
 *   PNG, JPEG and WebP are taken; anything else is refused (415).
 * - ITS SIZE IS CAPPED at `MAX_IMAGE_BYTES` after decoding (413).
 * - ITS NAME IS OURS. A client's filename is never read; the stored name is
 *   `img-<16 hex>.<ext>`, and only a name of that shape is ever served back.
 * - IT IS SERVED ONLY AS AN IMAGE, with the stored type and `nosniff`, so a
 *   file that slipped through cannot be run as a page.
 *
 * Files live beside the review page's other sidecars, in `<spec>.attachments/`,
 * so the agent is handed an absolute path it can read.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
// A body is the image as base64 in JSON: four bytes per three, and a little
// for the wrapper.
const MAX_ATTACH_BODY = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4096
const ID_RE = /^img-[0-9a-f]{16}\.(png|jpg|webp)$/
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }

function attachmentsDir(outPath) {
  return outPath.replace(/\.html$/, '') + '.attachments'
}

/** The image kind its bytes say it is: `png`, `jpg`, `webp`, or null. Pure. */
function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  return null
}

/**
 * Store one image sent as base64. Returns `{ ok: true, id }`, or
 * `{ ok: false, status, reason }` with 413 for too large and 415 for not an
 * image this takes. Never throws.
 */
function storeImage(outPath, base64, { fsImpl = fs } = {}) {
  if (typeof base64 !== 'string' || !base64) return { ok: false, status: 400, reason: 'send the image as base64 in `data`' }
  const clean = base64.replace(/^data:[^,]*,/, '')
  if (!/^[A-Za-z0-9+/=\s]+$/.test(clean)) return { ok: false, status: 400, reason: 'the image is not base64' }
  if (Math.floor((clean.length * 3) / 4) > MAX_IMAGE_BYTES + 3) return { ok: false, status: 413, reason: `an image is at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB` }
  const buf = Buffer.from(clean, 'base64')
  if (buf.length > MAX_IMAGE_BYTES) return { ok: false, status: 413, reason: `an image is at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB` }
  const kind = sniffImage(buf)
  if (!kind) return { ok: false, status: 415, reason: 'only a PNG, JPEG or WebP image is taken' }
  const id = `img-${crypto.randomBytes(8).toString('hex')}.${kind}`
  try {
    const d = attachmentsDir(outPath)
    fsImpl.mkdirSync(d, { recursive: true })
    fsImpl.writeFileSync(path.join(d, id), buf)
  } catch {
    return { ok: false, status: 500, reason: 'the image could not be stored' }
  }
  return { ok: true, id }
}

/** A stored image by id: `{ type, body, file }`, or null for anything else. */
function readImage(outPath, id, { fsImpl = fs } = {}) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null
  const file = path.join(attachmentsDir(outPath), id)
  try {
    const body = fsImpl.readFileSync(file)
    const kind = sniffImage(body)
    if (!kind || kind !== id.split('.').pop()) return null
    return { type: TYPES[kind], body, file }
  } catch {
    return null
  }
}

module.exports = { MAX_IMAGE_BYTES, MAX_ATTACH_BODY, ID_RE, attachmentsDir, sniffImage, storeImage, readImage }
