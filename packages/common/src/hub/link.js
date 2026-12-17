'use strict'

/**
 * The hub's address for one spec (feat-hub-is-the-door, decisions 1 to 4).
 *
 * Every page link the workflow hands out opens the hub on the spec it is
 * about: `/<hub token>/?row=<project>/<spec>`. The hub frames that spec's own
 * page and draws its one next action, and a verdict pressed there is forwarded
 * to the project's review server (`hub/forward.js`), so the same pending store
 * and the same `review wait` hear it.
 *
 * The tiers come back shaped as `reviewTierStack` shapes them — `local`,
 * `network`, `remote`, in that order — so every printer and `waitCovers` take
 * them unchanged.
 *
 * NO HUB IS A FALLBACK, NEVER A DEAD END (decision 3). A hub that is down is
 * started; one that cannot be started, or whose answer cannot be read, gives
 * `{ fallback: true, why }`, and the caller prints the review server's stack
 * as before with a `hub:` line. Cannot-tell keeps a working link
 * (`.claude/rules/negative-checks.md` rule 4).
 *
 * WHAT WOULD FOOL THIS: the row key is the project's name as the hub's board
 * names it (`projectName(config)`, else the checkout's folder name). A hub
 * that names the project differently opens on its home rather than the spec:
 * a wrong focus, never a wrong page or a lost verdict.
 */

const { tiersWithCode } = require('../env/grant.js')

/** The hub's project key for a project, as the board names it. Pure. */
function hubProjectKey({ config, dir }) {
  const { projectName } = require('../env/project.js')
  return projectName(config) || require('node:path').basename(dir)
}

/**
 * A hub link for one page. Pure. A spec opens the home on its row; any other
 * page (an epic's, the day's recap) has no row, so it opens through the
 * hub's proxy, `p/<project>/<path>`, which frames nothing but serves the same
 * page at the hub's address.
 */
function withRow(url, project, spec, pagePath = null) {
  if (!url) return url
  if (pagePath) {
    const [p, q] = String(pagePath).split('?')
    return `${url}p/${encodeURIComponent(project)}/${p.split('/').map(encodeURIComponent).join('/')}${q ? `?${q}` : ''}`
  }
  return `${url}${url.includes('?') ? '&' : '?'}row=${encodeURIComponent(`${project}/${spec}`)}`
}

/**
 * The hub's `hub status --json` tiers as a review stack for one spec. Pure.
 *
 * `tailnet-https` is a remote door, so it leads `remote` and the plain
 * tailnet address follows it. A tier with no URL says why, as a review tier
 * that is `unavailable` does.
 */
function hubSpecTiers(hubTiers, { project, spec, code = null, path: pagePath = null }) {
  const by = (name) => (hubTiers || []).find((t) => t && t.tier === name) || null
  const shape = (t, name) => {
    if (!t) return { tier: name, unavailable: true, note: 'the hub did not say' }
    if (!t.url) return { tier: name, unavailable: true, note: t.note || 'not offered' }
    const out = { tier: name, url: withRow(t.url, project, spec, pagePath) }
    if (t.label) out.label = t.label
    if (Array.isArray(t.alternates) && t.alternates.length) out.alternates = t.alternates.map((a) => ({ ...a, url: withRow(a.url, project, spec, pagePath) }))
    return out
  }
  const local = shape(by('local'), 'local')
  const network = shape(by('network'), 'network')
  let remote = shape(by('remote'), 'remote')
  const https = by('tailnet-https')
  if (https && https.url) {
    const lead = { url: withRow(https.url, project, spec, pagePath), label: https.label || 'tailnet HTTPS' }
    const rest = remote.url ? [{ url: remote.url, label: remote.label || 'tailnet' }, ...(remote.alternates || [])] : []
    remote = { tier: 'remote', url: lead.url, label: lead.label, ...(rest.length ? { alternates: rest } : {}) }
  }
  return tiersWithCode([local, network, remote], code)
}

/**
 * The hub stack for a spec, starting the hub when it is down.
 *
 * `hub` is `{ running(), start(), tiers() }` — `upDeps().hub` in the CLI,
 * stubs in tests. `code` is the spec's pairing code, or null. `path` names a
 * page that is not a spec's (see `withRow`); `start: false` never starts one.
 * @returns {Promise<{ tiers, started } | { fallback: true, why }>}
 */
async function hubLinks({ project, spec, code = null, path: pagePath = null, start = true, hub }) {
  let started = false
  try {
    if (!hub.running()) {
      // A re-show starts nothing: it repeats a stack already handed out.
      if (!start) return { fallback: true, why: 'the hub is not running' }
      const r = await hub.start()
      if (!r || !r.ok) return { fallback: true, why: `the hub is not running and did not start (${(r && r.why) || 'no answer'})` }
      started = true
    }
    const tiers = await hub.tiers()
    if (!Array.isArray(tiers) || !tiers.some((t) => t && t.tier === 'local' && t.url)) {
      return { fallback: true, why: 'the hub gave no address for this machine' }
    }
    return { tiers: hubSpecTiers(tiers, { project, spec, code, path: pagePath }), started }
  } catch (e) {
    return { fallback: true, why: `the hub could not be asked (${String((e && e.message) || e).split('\n')[0]})` }
  }
}

/** The pairing code a printed review stack carries, or null. Pure. */
function codeOn(tiers) {
  for (const t of tiers || []) {
    if (!t || !t.url) continue
    try {
      const c = new URL(t.url).searchParams.get(require('../env/grant.js').PARAM)
      if (c) return c
    } catch {}
  }
  return null
}

module.exports = { hubLinks, hubSpecTiers, hubProjectKey, withRow, codeOn }
