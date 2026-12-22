'use strict'

/**
 * The live client (feat-hub-live-updates phase 2), shared by the hub and the
 * spec page. One small dependency-free script:
 *
 * - It subscribes to the page's event stream and, on any event, re-reads the
 *   page's `data-live="<key>"` sections and swaps in the ones that changed.
 *   With a `data-fragment` base it asks for each section on its own
 *   (`<base><key>?<query>`, the hub); without one it reads the page itself
 *   and takes the sections from it (the spec page).
 * - NOTHING THE READER TYPED IS REPLACED. A section holding the focus, a
 *   field changed from what the page drew, or a form whose press is still in
 *   flight (`data-sent`), is left as it is. One marked
 *   `data-live-merge="<attr>"` instead gains the children it lacks, matched
 *   by that attribute and put before its `[data-live-anchor]`: a new question
 *   arrives beside the half-typed answer to the last one.
 * - A FOLD IS THE READER'S. Each `<details>` keeps the open or closed state
 *   the reader left it in (matched by `data-fold`, else its summary's text
 *   without numbers), and is carried onto the fresh copy before the two are
 *   compared, so a fold opened by hand neither collapses nor makes every
 *   event redraw the section (bug-hub-fold-collapses).
 * - WHAT A SWAP BRINGS IN IS ANNOUNCED. Each node put on the page (a section
 *   replaced, or a child merged in) is sent to `document` as a `live:swap`
 *   event with the node as its `detail`, so a page's own script can wire what
 *   it wired at load: Copy buttons drawn hidden, drafts, blanks
 *   (bug-live-swap-hides-copy).
 * - A KEYED SECTION GROWS IN PLACE. One marked `data-live-keyed="<attr>"`,
 *   whose children all carry that attribute, is patched child by child: a
 *   child that changed is redrawn where it is, a new one is put in its place
 *   in the order, and one that is gone is removed. What the reader already
 *   read never moves (feat-hub-thread decision 11). Each new child is also
 *   sent as a `live:added` event. A child holding the reader's typing is left
 *   as it is.
 * - A STALE VIEW IS LABELLED. When the stream drops, a banner says
 *   "Reconnecting" and when the page last heard anything, and the sections
 *   are re-read every 10s until the stream is back. Without script the page
 *   is what it always was: drawn once, current at the moment it was read.
 * - THE HUB'S LOST FEED (feat-hub-control-surface phase 7). The hub draws
 *   its own banner hidden (`[data-feed-banner]`, `views/states.js`); this
 *   shows it,
 *   says how long ago the feed dropped and when the page last read anything,
 *   greys the rows while no re-read has come in since (`data-feed="off"`
 *   on the body; `polling` once one has), adds the restart command once the
 *   feed has been gone two minutes, and the start command instead once the
 *   hub stops answering at all, each built with its Copy button from the
 *   banner's `data-restart` and `data-start`. The tab reads "? Hub · no
 *   feed" meanwhile.
 *
 * Configuration rides on the script tag: `data-events` (the stream's URL, or
 * `data-spec`, from which the spec page's stream is found on its own path) and
 * `data-fragment`.
 */

// After this long without a feed the hub's banner adds the restart command.
const FEED_RESTART_MS = 2 * 60 * 1000

const LIVE_JS = `(function () {
  var me = document.currentScript
  if (!me || !window.fetch || !window.DOMParser || !window.EventSource) return
  var cfg = me.dataset
  var events = cfg.events
  if (!events && cfg.spec) {
    var segs = location.pathname.split('/')
    var at = segs.lastIndexOf(encodeURIComponent(cfg.spec))
    if (at < 0) return
    events = segs.slice(0, at + 1).join('/') + '/events'
  }
  if (!events) return
  var POLL_MS = 10000
  var heard = Date.now()
  var es = null, poll = null, soon = null, banner = null
  var feed = document.querySelector('[data-feed-banner]')
  var dropped = null, readAt = Date.now(), reread = false, since = false, failing = false, ticker = null, title0 = null
  function answered(html) { failing = false; if (html) { readAt = Date.now(); reread = true; since = true }; return html }
  function unanswered() { failing = true }

  function fieldChanged(f) {
    if (f.type === 'radio' || f.type === 'checkbox') return f.checked !== f.defaultChecked
    if (f.tagName === 'SELECT') { for (var i = 0; i < f.options.length; i++) if (f.options[i].selected !== f.options[i].defaultSelected) return true; return false }
    if (f.type === 'hidden' || f.type === 'submit' || f.type === 'button') return false
    return f.value !== f.defaultValue
  }
  function busy(el) {
    // A press in flight (a form marked data-sent) has disabled its buttons,
    // so nothing in it holds the focus; swapping it would hand back live
    // buttons before the press lands, and they can be pressed again.
    if (el.querySelectorAll('[data-sent]').length) return true
    var a = document.activeElement
    if (a && a !== document.body && el.contains(a) && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(a.tagName)) return true
    var fs = el.querySelectorAll('input, textarea, select')
    for (var i = 0; i < fs.length; i++) if (fieldChanged(fs[i])) return true
    return false
  }
  function swapped(n) {
    try { document.dispatchEvent(new CustomEvent('live:swap', { detail: n })) } catch (e) {}
  }
  function merge(cur, fresh) {
    var attr = cur.getAttribute('data-live-merge')
    var anchor = cur.querySelector('[data-live-anchor]')
    if (!attr || !anchor) return
    var got = fresh.querySelectorAll('[' + attr + ']')
    for (var i = 0; i < got.length; i++) {
      var id = got[i].getAttribute(attr)
      var have = cur.querySelectorAll('[' + attr + ']'), dup = false
      for (var j = 0; j < have.length; j++) if (have[j].getAttribute(attr) === id) dup = true
      if (!dup) swapped(anchor.parentNode.insertBefore(document.importNode(got[i], true), anchor))
    }
    var label = fresh.querySelector('[data-live-anchor]')
    if (label && anchor.querySelector('button') && label.querySelector('button')) anchor.querySelector('button').textContent = label.querySelector('button').textContent
  }
  function foldKey(d) {
    var k = d.getAttribute('data-fold')
    if (k) return k
    var s = d.querySelector('summary')
    return s ? 'summary:' + (s.textContent || '').replace(/\\d+/g, '').trim() : null
  }
  function keepFolds(cur, fresh) {
    var mine = {}, have = cur.querySelectorAll('details')
    for (var i = 0; i < have.length; i++) { var k = foldKey(have[i]); if (k) mine[k] = have[i].hasAttribute('open') }
    var got = fresh.querySelectorAll('details')
    for (var j = 0; j < got.length; j++) {
      var key = foldKey(got[j])
      if (!key || !(key in mine)) continue
      if (mine[key]) got[j].setAttribute('open', '')
      else got[j].removeAttribute('open')
    }
  }
  function added(n) {
    try { document.dispatchEvent(new CustomEvent('live:added', { detail: n })) } catch (e) {}
  }
  function keyedOk(el, attr) {
    for (var i = 0; i < el.children.length; i++) if (!el.children[i].hasAttribute(attr)) return false
    return true
  }
  function keyed(cur, fresh, attr) {
    var have = {}, i
    for (i = 0; i < cur.children.length; i++) have[cur.children[i].getAttribute(attr)] = cur.children[i]
    var want = {}, prev = null
    for (i = 0; i < fresh.children.length; i++) {
      var f = fresh.children[i], k = f.getAttribute(attr), c = have[k]
      want[k] = true
      if (c) {
        if (c.outerHTML !== f.outerHTML && !busy(c)) {
          var r = document.importNode(f, true)
          cur.replaceChild(r, c)
          swapped(r)
          c = r
        }
      } else {
        c = document.importNode(f, true)
        cur.insertBefore(c, prev ? prev.nextSibling : cur.firstChild)
        swapped(c)
        added(c)
      }
      prev = c
    }
    var gone = []
    for (i = 0; i < cur.children.length; i++) if (!want[cur.children[i].getAttribute(attr)]) gone.push(cur.children[i])
    for (i = 0; i < gone.length; i++) if (!busy(gone[i])) cur.removeChild(gone[i])
    syncAttrs(cur, fresh)
  }
  function swap(cur, fresh) {
    if (!fresh) return
    keepFolds(cur, fresh)
    if (cur.outerHTML === fresh.outerHTML) return
    var attr = cur.getAttribute('data-live-keyed')
    if (attr && keyedOk(cur, attr) && keyedOk(fresh, attr)) return keyed(cur, fresh, attr)
    if (busy(cur)) return merge(cur, fresh)
    patch(cur, fresh)
  }
  function syncAttrs(cur, fresh) {
    var i, a = fresh.attributes, b = cur.attributes, gone = []
    for (i = 0; i < a.length; i++) if (cur.getAttribute(a[i].name) !== a[i].value) cur.setAttribute(a[i].name, a[i].value)
    for (i = 0; i < b.length; i++) if (!fresh.hasAttribute(b[i].name)) gone.push(b[i].name)
    for (i = 0; i < gone.length; i++) cur.removeAttribute(gone[i])
  }
  // A frame is never redrawn for nothing: a new one reloads, flashes, and
  // loses the height the page fitted it to. So a section holding a frame is
  // patched child by child, and a frame still showing the same address is
  // left exactly as it is. WHAT THIS MISSES: text sitting directly in an
  // element beside a frame, with no element of its own, is not compared.
  function patch(cur, fresh) {
    if (cur.outerHTML === fresh.outerHTML) return
    if (cur.tagName === 'IFRAME' && fresh.tagName === 'IFRAME' && cur.getAttribute('src') === fresh.getAttribute('src')) return
    var mine = cur.children, theirs = fresh.children
    if (cur.tagName === fresh.tagName && cur.querySelector('iframe') && mine.length === theirs.length) {
      var pairs = []
      for (var i = 0; i < mine.length; i++) pairs.push([mine[i], theirs[i]])
      for (var j = 0; j < pairs.length; j++) patch(pairs[j][0], pairs[j][1])
      return syncAttrs(cur, fresh)
    }
    var next = document.importNode(fresh, true)
    cur.parentNode.replaceChild(next, cur)
    swapped(next)
  }
  function parse(html) { return new DOMParser().parseFromString(html, 'text/html') }
  function get(url) { return fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : null }) }
  function refresh() {
    var parts = document.querySelectorAll('[data-live]')
    if (!parts.length) return
    if (cfg.fragment) {
      Array.prototype.forEach.call(parts, function (cur) {
        var key = cur.getAttribute('data-live')
        get(cfg.fragment + encodeURIComponent(key) + location.search).then(answered, function () { unanswered(); return null }).then(function (html) {
          if (html) swap(cur, parse(html).querySelector('[data-live]'))
        }).catch(function () {})
      })
      return
    }
    get(location.href).then(answered, function () { unanswered(); return null }).then(function (html) {
      if (!html) return
      var doc = parse(html)
      Array.prototype.forEach.call(parts, function (cur) {
        swap(cur, doc.querySelector('[data-live="' + cur.getAttribute('data-live').replace(/"/g, '') + '"]'))
      })
      if (doc.title) document.title = doc.title
    }).catch(function () {})
  }
  function later() {
    if (soon) return
    soon = setTimeout(function () { soon = null; refresh() }, 250)
  }
  function clock(t, secs) { var d = new Date(t); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + (secs ? ':' + ('0' + d.getSeconds()).slice(-2) : '') }
  function part(sel) { return feed.querySelector(sel) }
  // A command with its Copy button, as the hub draws one, built once and
  // announced so the page's Copy script wires it.
  function command(box, text) {
    if (!box || !text || box.querySelector('pre')) return
    var sx = document.createElement('div'); sx.className = 'sx'
    var t = document.createElement('div'); t.className = 't'; t.textContent = 'sh'
    var b = document.createElement('button'); b.className = 'b gh'; b.setAttribute('type', 'button'); b.setAttribute('data-copy', ''); b.hidden = true; b.textContent = 'Copy'
    var pre = document.createElement('pre'); pre.textContent = text
    t.appendChild(b); sx.appendChild(t); sx.appendChild(pre); box.appendChild(sx)
    swapped(sx)
  }
  function tick() {
    if (dropped === null) return
    var s = Math.max(0, Math.round((Date.now() - dropped) / 1000))
    var say = part('[data-feed-say]')
    if (say) say.textContent = 'The live feed dropped ' + (s < 60 ? s + 's' : Math.floor(s / 60) + 'm') + ' ago.'
    var at = part('[data-feed-at]')
    if (at && reread) at.textContent = clock(readAt, true)
    var r = part('[data-feed-restart]'), d = part('[data-feed-down]')
    if (r) r.hidden = failing || Date.now() - dropped < ${FEED_RESTART_MS}
    if (d) d.hidden = !failing
    if (r && !r.hidden) command(r, feed.getAttribute('data-restart'))
    if (d && !d.hidden) command(d, feed.getAttribute('data-start'))
    document.body.setAttribute('data-feed', failing || !since ? 'off' : 'polling')
    var t = String(document.title || '').replace(/ · no feed$/, '').replace(/^\\(\\S+\\) |^\\? /, '')
    document.title = '? ' + t + ' · no feed'
  }
  function feedDown() {
    if (dropped === null) { dropped = Date.now(); since = false; title0 = document.title }
    feed.hidden = false
    tick()
    if (!ticker) ticker = setInterval(tick, 1000)
  }
  function feedUp() {
    if (dropped === null) return
    dropped = null
    feed.hidden = true
    var r = part('[data-feed-restart]'), d = part('[data-feed-down]')
    if (r) r.hidden = true
    if (d) d.hidden = true
    document.body.removeAttribute('data-feed')
    if (ticker) { clearInterval(ticker); ticker = null }
    var sb = document.querySelector('[data-live="sb"]')
    document.title = (sb && sb.getAttribute('data-title')) || title0 || document.title
  }
  function down() {
    if (feed) {
      feedDown()
      if (!poll) poll = setInterval(refresh, POLL_MS)
      return
    }
    if (!banner) {
      banner = document.createElement('p')
      banner.className = 'live-off'
      banner.setAttribute('role', 'status')
      banner.setAttribute('data-live-banner', '')
      document.body.insertBefore(banner, document.body.firstChild)
    }
    banner.textContent = 'Reconnecting. Last heard ' + clock(heard) + '; what you see may be older than that.'
    if (!poll) poll = setInterval(refresh, POLL_MS)
  }
  function up() {
    heard = Date.now()
    if (feed) feedUp()
    if (banner) { banner.parentNode.removeChild(banner); banner = null }
    if (poll) { clearInterval(poll); poll = null; refresh() }
  }
  function heardIt() { heard = Date.now(); later() }
  // A page's own script asks for a re-read after it has sent something.
  document.addEventListener('live:refresh', later)
  function open() {
    es = new EventSource(events)
    es.onopen = up
    es.onmessage = heardIt
    ;['roster', 'specs', 'needs', 'board', 'change'].forEach(function (t) { es.addEventListener(t, heardIt) })
    es.onerror = function () { down(); if (es.readyState === 2) setTimeout(open, POLL_MS) }
  }
  open()
})()`

/** The script tag for a page. `opts` is `{ events, spec, fragment }`; each optional. Pure. */
function liveScript({ events = null, spec = null, fragment = null } = {}) {
  const attr = (k, v) => (v ? ` data-${k}="${String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])}"` : '')
  return `<script${attr('events', events)}${attr('spec', spec)}${attr('fragment', fragment)}>${LIVE_JS}</script>`
}

module.exports = { LIVE_JS, liveScript, FEED_RESTART_MS }
