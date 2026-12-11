'use strict'

/**
 * A spec's pages, through the hub (feat-hub-restyle, decision 3 and phase 5).
 *
 * The hub serves each project's review pages at its own address,
 * `/<hub token>/p/<project>/<path…>`, by asking that project's review server
 * over loopback. One address and one look for the reader; the page and every
 * check on it stay the project server's.
 *
 * ONE WRITE IS FORWARDED: a POST to a spec's own page, which is how that page
 * sends a verdict. The project's server validates it exactly as it would from
 * its own address (`env/serve.js`), and the hub never reads or changes it.
 * This is `feat-hub-verdicts`' decision 1, brought forward so a verdict
 * pressed inside the hub is not a verdict lost.
 *
 * THE PROJECT'S TOKEN NEVER REACHES THE BROWSER. It is added here, on the way
 * out, and any copy of it in what comes back is rewritten to the hub's prefix.
 */

const http = require('node:http')

const FORWARD_TIMEOUT_MS = 15_000
const MAX_FORWARD_BYTES = 1_000_000

const TEXT = /^(text\/|application\/(json|javascript))/i

/**
 * What to send back to the browser in place of a page that could not be
 * fetched: the hub's own words, in its stylesheet, and never an empty frame.
 */
function cannotTellPage({ title, why, command = null, cssHref = '../../_hub.css' }) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  return (
    '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${esc(title)}</title><link rel="stylesheet" href="${esc(cssHref)}"></head>` +
    `<body class="hub c" style="padding:24px"><section class="state" style="max-width:560px"><h2>${esc(title)}</h2><p class="mu">${esc(why)}</p>` +
    (command ? `<p class="mu">In that project, run:</p><div class="sx"><pre>${esc(command)}</pre></div>` : '') +
    '</section></body></html>\n'
  )
}

/** Rewrite the project's token in text that came back to the hub's prefix. */
function rewrite(text, { token, prefix }) {
  if (!token) return text
  // `/<token>/x` and `/<token>` (an index link) both become the hub's address
  // for the same page; a bare copy of the token anywhere else is removed.
  return text.split(`/${token}/`).join(prefix).split(`/${token}`).join(prefix.replace(/\/$/, '')).split(token).join('')
}

/**
 * The forwarder. `repoOf(project)` resolves to the project's primary checkout
 * from the board (null for a project the board does not name), and
 * `serverFor(repo)` is `reviewServerFor`. `request` is `http.request`,
 * injectable for the tests.
 *
 * @returns {(req: { project, path: string[], query, method, headers, body, prefix, cssHref }) =>
 *   Promise<{ status, type, body }>}
 */
function createForwarder({ repoOf, serverFor, request = http.request, timeoutMs = FORWARD_TIMEOUT_MS }) {
  return async ({ project, path = [], query = '', method = 'GET', headers = {}, body = null, prefix, cssHref }) => {
    const repo = await repoOf(project)
    if (!repo) return { status: 404, type: 'text/plain; charset=utf-8', body: 'not found\n' }
    const srv = serverFor(repo)
    const command = 'skitterspec spec-env review serve --host 0.0.0.0'
    if (!srv) {
      return { status: 502, type: 'text/html; charset=utf-8', body: cannotTellPage({ title: 'Its page is not being served', why: `${project}'s review server is not running, so there is no telling what its page says.`, command, cssHref }) }
    }
    const target = `/${srv.token ? `${srv.token}/` : ''}${path.map(encodeURIComponent).join('/')}${query ? `?${query}` : ''}`
    return new Promise((resolve) => {
      let settled = false
      const done = (out) => {
        if (!settled) {
          settled = true
          resolve(out)
        }
      }
      const failed = (why) =>
        done({ status: 502, type: 'text/html; charset=utf-8', body: cannotTellPage({ title: 'Its page could not be read', why: `${project}'s review server ${why}. This says nothing about the spec.`, command, cssHref }) })
      const req = request(
        {
          host: '127.0.0.1',
          port: srv.port,
          path: target,
          method,
          headers: {
            accept: headers.accept || '*/*',
            ...(body !== null ? { 'content-type': headers['content-type'] || 'application/json', 'content-length': Buffer.byteLength(body) } : {}),
          },
        },
        (res) => {
          // An event stream (a spec page's live updates) is passed through as
          // it arrives, never buffered: it has no end to wait for. It carries
          // no token to rewrite, only the spec's name and a time.
          if (/^text\/event-stream/i.test(String(res.headers['content-type'] || ''))) {
            req.setTimeout(0)
            return done({ status: res.statusCode || 200, type: res.headers['content-type'], stream: res, abort: () => req.destroy() })
          }
          const chunks = []
          res.on('data', (c) => chunks.push(c))
          res.on('end', () => {
            const type = res.headers['content-type'] || 'application/octet-stream'
            let out = Buffer.concat(chunks)
            if (TEXT.test(type)) out = rewrite(out.toString('utf8'), { token: srv.token, prefix })
            // A redirect (a form answer going back to its page) is rewritten
            // like the page's own links, so it never names the project's token.
            const location = typeof res.headers.location === 'string' ? rewrite(res.headers.location, { token: srv.token, prefix }) : null
            done({ status: res.statusCode || 502, type, body: out, ...(location ? { location } : {}) })
          })
          res.on('error', () => failed('broke off its answer'))
        },
      )
      req.setTimeout(timeoutMs, () => {
        req.destroy()
        failed(`gave no answer in ${Math.round(timeoutMs / 1000)}s`)
      })
      req.on('error', (e) => failed(`could not be reached (${e.code || e.message})`))
      if (body !== null) req.write(body)
      req.end()
    })
  }
}

// The verdicts a hub row may send (feat-hub-verdicts, phase 1): committing
// ones only, and the engine's board says which of them a row offers.
const HUB_VERDICTS = Object.freeze(['commit', 'commit-continue'])
const SERVE_COMMAND = 'skitterspec spec-env review serve --host 0.0.0.0'

/**
 * A verdict pressed on a hub row, sent to its project's review server as the
 * same pass its own page would POST (`feat-hub-verdicts`, decisions 1, 2, 5).
 *
 * THE HUB NEVER WRITES A PROJECT'S FILES. It builds the pass and hands it to
 * `forward`, which POSTs it to the project's server; that server validates it
 * and writes its pending store exactly as for a press on its own page.
 *
 * Four answers, and only one says the verdict was taken:
 *   - `{ ok: true, code, state }`            the project's server took it
 *   - `{ ok: false, kind: 'down', command }`  no server: NOTHING WAS SENT
 *   - `{ ok: false, kind: 'refused', why }`   it answered no; `why` is its
 *                                             own words, verbatim
 *   - `{ ok: false, kind: 'unreachable', why }` cannot tell whether it landed
 *
 * `rowOf(project, spec)` is the board's row, or null; a spec the board does
 * not name, or a verdict that row does not offer, is refused before anything
 * is asked.
 */
function createVerdictSender({ repoOf, serverFor, forward, rowOf }) {
  return async ({ project, spec, verdict, passId = null, phase = null }) => {
    const row = await rowOf(project, spec)
    if (!row) return { ok: false, kind: 'refused', status: 404, why: `${project}/${spec} is not on the board` }
    // A LATE PRESS IS REFUSED BEFORE IT IS SENT (feat-hosted-hub-relay-reach-the).
    // A verdict queued on a relay carries the phase its reader saw; if the
    // spec has moved to another phase since, it was not given against this
    // work. Only two present phases that differ refuse: either one missing is
    // cannot-tell and the pass goes as before (`negative-checks.md` rule 4).
    const now = row.review && Number.isInteger(row.review.phase) ? row.review.phase : null
    if (Number.isInteger(phase) && now !== null && phase !== now) {
      return { ok: false, kind: 'refused', stale: true, status: 409, why: `this verdict was given against phase ${phase}, and ${spec} is now at phase ${now}` }
    }
    const offered = row.review && Array.isArray(row.review.verdicts) ? row.review.verdicts : []
    if (!HUB_VERDICTS.includes(verdict) || !offered.includes(verdict)) {
      return { ok: false, kind: 'refused', status: 409, why: `${spec} is not offering ${verdict} here; open its page` }
    }
    const repo = await repoOf(project)
    if (!repo || !serverFor(repo)) return { ok: false, kind: 'down', status: 502, command: SERVE_COMMAND, why: `${project}'s review server is not running, so nothing was sent` }
    const pass = { version: 1, spec, verdict, accepted: [], unaccepted: [], comments: [], ...(Number.isInteger(row.review.phase) ? { phase: row.review.phase } : {}), ...(passId ? { passId } : {}) }
    const out = await forward({ project, path: [spec], method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(pass), prefix: '/', cssHref: '' })
    const text = Buffer.isBuffer(out.body) ? out.body.toString('utf8') : String(out.body || '')
    if (out.status === 200) {
      try {
        const got = JSON.parse(text)
        return { ok: true, code: got.code || null, state: got.state || null }
      } catch {
        return { ok: false, kind: 'unreachable', status: 502, why: `${project}'s review server answered in a shape the hub does not know, so it cannot tell whether the verdict was taken` }
      }
    }
    // The forwarder's own 502 is a request that failed on the way: whether
    // the pass landed cannot be told, so it is never reported as refused.
    if (out.status === 502 && /^text\/html/i.test(out.type || '')) return { ok: false, kind: 'unreachable', status: 502, why: `${project}'s review server could not be reached, so the hub cannot tell whether the verdict was taken` }
    return { ok: false, kind: 'refused', status: out.status, why: text.trim() || `${project}'s review server answered ${out.status}` }
  }
}

/**
 * An answer given on a hub row, sent to its project's answer route as the
 * same JSON its own page's script would send (feat-hub-verdicts, phase 2).
 *
 * THE PROJECT'S SERVER JUDGES IT. The hub checks only that the board lists
 * the question as open on that spec, so a stale form asks nothing; the
 * option, the typed text, its length and "already answered" are all the
 * project's to refuse, in its own words (`ask.answerQuestion`). Text is
 * forwarded as typed and never interpreted.
 *
 * Answers in the same four shapes as `createVerdictSender`.
 */
function createAnswerSender({ repoOf, serverFor, forward, rowOf }) {
  return async ({ project, spec, id, option = null, text = null }) => {
    const row = await rowOf(project, spec)
    if (!row) return { ok: false, kind: 'refused', status: 404, why: `${project}/${spec} is not on the board` }
    const q = (Array.isArray(row.questions) ? row.questions : []).find((x) => x && x.id === id)
    if (!q) return { ok: false, kind: 'refused', status: 409, why: `${spec} has no open question ${id || '(none named)'}; it may have been answered elsewhere` }
    const repo = await repoOf(project)
    if (!repo || !serverFor(repo)) return { ok: false, kind: 'down', status: 502, command: SERVE_COMMAND, why: `${project}'s review server is not running, so nothing was sent` }
    const body = JSON.stringify({ id, ...(option ? { option } : {}), ...(text !== null && text !== '' ? { text } : {}) })
    const out = await forward({ project, path: [spec, 'answer'], method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body, prefix: '/', cssHref: '' })
    const said = Buffer.isBuffer(out.body) ? out.body.toString('utf8') : String(out.body || '')
    if (out.status === 200) {
      try {
        const got = JSON.parse(said)
        return { ok: true, code: got.code || null, id: got.id || id }
      } catch {
        return { ok: false, kind: 'unreachable', status: 502, why: `${project}'s review server answered in a shape the hub does not know, so it cannot tell whether the answer was taken` }
      }
    }
    if (out.status === 502 && /^text\/html/i.test(out.type || '')) return { ok: false, kind: 'unreachable', status: 502, why: `${project}'s review server could not be reached, so the hub cannot tell whether the answer was taken` }
    return { ok: false, kind: 'refused', status: out.status, why: said.trim() || `${project}'s review server answered ${out.status}` }
  }
}

module.exports = { createForwarder, createVerdictSender, createAnswerSender, cannotTellPage, rewrite, HUB_VERDICTS, SERVE_COMMAND, FORWARD_TIMEOUT_MS, MAX_FORWARD_BYTES }
