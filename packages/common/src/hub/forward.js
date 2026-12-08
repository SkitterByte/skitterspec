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

module.exports = { createForwarder, cannotTellPage, rewrite, FORWARD_TIMEOUT_MS, MAX_FORWARD_BYTES }
