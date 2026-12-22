'use strict'

/**
 * The relay page (feat-hosted-hub-relay-reach-the phase 1). PURE: the stored
 * snapshots and a clock in, HTML out.
 *
 * It draws with the hub's own `renderHubPage` over one model merged from
 * every machine, so the relay page cannot drift from the local one (D2). The
 * relay adds three things, and only these:
 *
 *   - ROWS GROUPED BY MACHINE (D8). With more than one machine connected,
 *     each project is named `<machine> · <project>`, so two laptops working
 *     the same repo show as two places. With one, names are as the hub has
 *     them.
 *   - A SILENT MACHINE IS CANNOT-TELL, NEVER EMPTY (D7, `negative-checks.md`
 *     rule 4). Past two heartbeat intervals its rows stay, greyed, and a
 *     state says when it was last seen and that nothing can be told.
 *   - NO SPEC PAGES (D3). The relay holds rows, not review pages, so no row
 *     is drawn as served and none links to a project's server.
 */

const { renderHubPage } = require('@skitterbyte/skitterspec-common/src/hub/page.js')
const { GROUP_ORDER } = require('@skitterbyte/skitterspec-common/src/hub/data.js')
const crypto = require('node:crypto')

const HEARTBEAT_MS = 30_000
/** Missed heartbeats before a machine is cannot-tell. */
const MISSED = 2

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** `2026-12-11T14:02:09Z` as `2026-12-11 14:02 UTC`: the relay's clock is not the reader's. */
function utcWords(iso) {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 'an unknown time'
  return `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

const labelOf = (s) => (s.machine && typeof s.machine.label === 'string' && s.machine.label ? s.machine.label : s.machine.id)

/** Is this machine past its heartbeats? A `receivedAt` that will not parse cannot tell, so it is stale. */
function isStale(s, now, heartbeatMs = HEARTBEAT_MS) {
  const at = Date.parse(s.receivedAt)
  if (!Number.isFinite(at)) return true
  return now.getTime() - at > MISSED * heartbeatMs
}

/**
 * One model from every machine's, as `renderHubPage` takes it.
 * `unreadable` is the store's list of files it could not read: each becomes
 * a cannot-tell state, never a machine with nothing in flight.
 */
/**
 * What a row's last write on this relay became, as the hub page's `sent`
 * receipt (`sentHtml`): queued while the machine has not reported, then the
 * project server's own answer. Only the newest write for the row is shown.
 */
function sentOf(write, label) {
  if (!write) return null
  const p = write.payload || {}
  const what = write.kind === 'answer' ? { answer: { id: p.id || null, label: p.option || null, typed: Boolean(p.text && String(p.text).trim()) } } : { verdict: p.verdict }
  if (!write.outcome) return { queued: true, ok: true, machine: label, at: write.at || null, ...what }
  return { ...write.outcome, ...what }
}

function mergeModels(snapshots, { now = new Date(), heartbeatMs = HEARTBEAT_MS, unreadable = [], writes = [], mint = () => `relay-${crypto.randomBytes(8).toString('hex')}` } = {}) {
  const machines = [...snapshots].sort((a, b) => labelOf(a).localeCompare(labelOf(b)) || a.machine.id.localeCompare(b.machine.id))
  const multi = machines.length > 1
  const model = {
    readAt: null,
    ok: false,
    reason: null,
    groups: Object.fromEntries(GROUP_ORDER.map((k) => [k, []])),
    projects: [],
    cannotTell: [],
    checksUnreadable: null,
    agents: [],
    relayMachines: [],
  }
  const reasons = []
  for (const s of machines) {
    const m = s.model || {}
    const label = labelOf(s)
    const stale = isStale(s, now, heartbeatMs)
    const name = (p) => (multi ? `${label} · ${p}` : p)
    if (stale) model.cannotTell.push({ project: label, reason: `last seen ${utcWords(s.receivedAt)} — cannot tell` })
    // Each machine as System and the away banner draw it (feat-hub-control-surface
    // phase 7): when the relay last heard from it, and whether that is too long.
    model.relayMachines.push({ id: s.machine.id, label, seenAt: Number.isFinite(Date.parse(s.receivedAt)) ? s.receivedAt : null, stale })
    if (!m.ok) {
      reasons.push(`${label}: ${m.reason || 'the board could not be read'}`)
      continue
    }
    model.ok = true
    if (!model.readAt || Date.parse(m.readAt) > Date.parse(model.readAt)) model.readAt = m.readAt
    const groups = m.groups && typeof m.groups === 'object' ? m.groups : {}
    const byProject = new Map()
    for (const g of GROUP_ORDER) {
      for (const r of Array.isArray(groups[g]) ? groups[g] : []) {
        // `machineId` and `origProject` are where a press on this row goes
        // (phase 3); `relayed` keeps the hub's local-only lines off it.
        const row = { ...r, project: name(r.project), group: g, served: false, url: null, stale, relayed: true, machineId: s.machine.id, origProject: r.project }
        const mine = writes.filter((w) => w.machine === s.machine.id && w.project === r.project && w.spec === r.spec)
        row.sent = sentOf(mine[mine.length - 1], label)
        // One press id per render, as the hub mints: a double tap is one write.
        if (Array.isArray(row.verdicts) && row.verdicts.length) row.pressId = mint()
        model.groups[g].push(row)
        if (!byProject.has(row.project)) byProject.set(row.project, [])
        byProject.get(row.project).push(row)
      }
    }
    for (const [pname, rows] of byProject) model.projects.push({ name: pname, rows })
    for (const c of Array.isArray(m.cannotTell) ? m.cannotTell : []) model.cannotTell.push({ project: name(c.project), reason: c.reason })
    if (Array.isArray(m.agents)) model.agents.push(...m.agents)
  }
  for (const u of unreadable) model.cannotTell.push({ project: `stored machine ${u.id}`, reason: u.reason })
  if (!model.ok) model.reason = reasons.join('; ') || 'no machine has a board the relay can read'
  if (!model.readAt) model.readAt = now.toISOString()
  return model
}

/*
 * THE NOTIFICATIONS TOGGLE (feat-needs-push phase 2). One block, drawn twice
 * under the list's read line: with Unpair on a wide screen, alone on a
 * phone. It starts hidden and the script
 * decides what it says, because only the browser knows whether it can push.
 *
 * PERMISSION IS ASKED ONLY ON THE PRESS. A page that asks on load is denied
 * by reflex, and a denial cannot be asked again.
 *
 * iOS (D8): Safari pushes only to a page added to the home screen. Outside
 * standalone mode the block says how to add it, and offers no toggle that
 * could not work.
 */
const PUSH_BLOCK = '<div class="push" data-push hidden style="padding:8px 10px;font-size:12px"><p class="mu" data-push-say style="margin:0 0 6px">Notifications</p><button class="b" type="button" data-push-btn hidden>Turn on notifications</button></div>'

/** Forget this device: its cookie and its subscriptions. Wide screens only, away from a thumb. */
const UNPAIR = '<form method="post" action="./unpair" style="padding:0 10px 8px"><button class="b" type="submit" style="font-size:12px">Unpair this device</button></form>'

const PUSH_JS = `(function () {
  var blocks = [].slice.call(document.querySelectorAll('[data-push]'))
  if (!blocks.length) return
  function show(text, button) {
    blocks.forEach(function (b) {
      b.hidden = false
      b.querySelector('[data-push-say]').textContent = text
      var btn = b.querySelector('[data-push-btn]')
      btn.hidden = !button
      if (button) btn.textContent = button
      btn.disabled = false
    })
  }
  var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
  if (ios && !standalone) return show('To get notifications on this phone, add this page to your Home Screen (Share, then Add to Home Screen) and open it from there.', null)
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return show('This browser cannot show notifications from the relay.', null)
  var keyOf = function (b64) {
    var s = (b64 + '===='.slice(b64.length % 4 || 4)).replace(/-/g, '+').replace(/_/g, '/')
    var raw = atob(s), out = new Uint8Array(raw.length)
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
    return out
  }
  var post = function (path, body) {
    return fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
      return r.json().catch(function () { return {} }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.reason || ('the relay answered ' + r.status)); return j })
    })
  }
  var reg = navigator.serviceWorker.register('./sw.js', { scope: './' })
  var state = function () {
    if (Notification.permission === 'denied') return Promise.resolve(show('Notifications are blocked for this page in the browser\\'s settings.', null))
    return reg.then(function (r) { return r.pushManager.getSubscription() }).then(function (sub) {
      if (sub) show('Notifications are on: this device hears when a run needs you.', 'Turn off')
      else show('Get a notification when a run needs you.', 'Turn on notifications')
      return sub
    })
  }
  var busy = function (b) { blocks.forEach(function (x) { x.querySelector('[data-push-btn]').disabled = b }) }
  blocks.forEach(function (b) {
    b.querySelector('[data-push-btn]').addEventListener('click', function () {
      busy(true)
      reg.then(function (r) {
        return r.pushManager.getSubscription().then(function (sub) {
          if (sub) return post('./push/unsubscribe', { endpoint: sub.endpoint }).catch(function () {}).then(function () { return sub.unsubscribe() })
          return Notification.requestPermission().then(function (p) {
            if (p !== 'granted') return
            return fetch('./push/key', { credentials: 'same-origin' }).then(function (k) { return k.json() }).then(function (k) {
              if (!k.ok) throw new Error(k.reason || 'the relay has no push key')
              return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyOf(k.key) })
            }).then(function (s) {
              return post('./push/subscribe', s.toJSON()).catch(function (e) { return s.unsubscribe().then(function () { throw e }) })
            })
          })
        })
      }).then(state, function (e) { show('Could not turn notifications on: ' + e.message, 'Try again') })
    })
  })
  state().catch(function () { show('This browser cannot show notifications from the relay.', null) })
})()`

/** The toggle, and its script, on a page `renderHubPage` drew. */
// Under the read line at the foot of the list (feat-hub-control-surface took
// the sidebar away): Unpair with it on a wide screen, away from a thumb.
function withPush(html) {
  return html
    .replace(/(<p class="mu sm13 rl"[^>]*>[^<]*<\/p>)/, `$1<div class="only-wide">${PUSH_BLOCK}${UNPAIR}</div><div class="only-narrow">${PUSH_BLOCK}</div>`)
    .replace('</body>', `<script>${PUSH_JS}</script>\n</body>`)
}

/** The page for an empty store: no machine has connected, which is not "nothing in flight". */
function emptyPage({ cssHref = './_hub.css', unreadable = [] } = {}) {
  const bad = unreadable.length
    ? `<p class="mu">The store holds ${unreadable.length} file${unreadable.length === 1 ? '' : 's'} it cannot read: ${unreadable.map((u) => esc(u.reason)).join('; ')}.</p>`
    : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hub relay</title>
<link rel="stylesheet" href="${esc(cssHref)}">
</head>
<body class="hub c">
<main class="app"><section class="pg"><section class="state" style="max-width:560px"><h2>No machine has connected</h2><p class="mu">This relay has not heard from a hub yet, so it cannot say what is in flight. Set the relay's address and secret on the hub, and its rows appear here.</p>${bad}</section></section></main>
</body>
</html>
`
}

/**
 * The relay's page for every stored machine. `view`, `row`, `project` and
 * `product` are the hub's own query, passed through.
 *
 * The hub's live script is taken out: the relay has no event stream, and a
 * stream that never connects would show "Reconnecting" for ever.
 */
function renderRelayPage({ snapshots = [], unreadable = [], writes = [], now = new Date(), heartbeatMs = HEARTBEAT_MS, cssHref = './_hub.css', jsHref = './_hub.js', view = 'now', row = null, flow = false, project = null, product = null } = {}) {
  if (!snapshots.length) return emptyPage({ cssHref, unreadable })
  const model = mergeModels(snapshots, { now, heartbeatMs, unreadable, writes })
  // NO SELF-REFRESH. A page that reloads itself jumps a phone back to the
  // top, so a reader scrolling to an answer never reaches it, and a reload
  // under a half-typed answer loses it. The reader pulls to refresh, and the
  // read line says when the rows were read.
  return withPush(renderHubPage(model, { view, row, flow, project, product, cssHref, jsHref, now }).replace(/<script data-events="[^"]*" data-fragment="[^"]*">[\s\S]*?<\/script>/, ''))
}

/** The page an unpaired browser gets: a code box, and no row text at all. */
function pairPage({ cssHref = './_hub.css', error = null } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pair this device</title>
<link rel="stylesheet" href="${esc(cssHref)}">
</head>
<body class="hub c">
<main class="app"><section class="pg"><section class="state" style="max-width:560px"><h2>Pair this device</h2><p class="mu">This relay shows a hub's specs to paired devices only. At the machine, run <span class="mono">skitterspec hub relay pair</span>, or press Pair on the hub's relay page, and type the code it shows. A code works once, for five minutes.</p>${error ? `<p class="mu"><strong>${esc(error)}</strong></p>` : ''}<form method="post" action="./pair" class="stack g8"><input class="ta" name="code" autocomplete="one-time-code" autocapitalize="characters" inputmode="text" required aria-label="Pairing code"><div><button class="b p" type="submit">Pair</button></div></form></section></section></main>
</body>
</html>
`
}

module.exports = { PUSH_JS, withPush, renderRelayPage, pairPage, mergeModels, sentOf, isStale, utcWords, HEARTBEAT_MS, MISSED }
