'use strict'

/**
 * The hub's side of a review link's grant (feat-hub-link-pairs).
 *
 * `env/grant.js` lets the browser that opens a spec's link answer that spec's
 * review on the project's own server. A spec opened THROUGH the hub never
 * meets that check: the hub asks the project's server over loopback, which
 * trusts it, so the hub is the gate. This is the hub's hook onto the same
 * store, the same code and the same cookie, so there is one grant per spec
 * and one thing to revoke.
 *
 * ONE COOKIE, BOTH DOORS, BY DESIGN. A cookie is scoped to a host and not a
 * port, so the one the review server set is sent to the hub at that host, and
 * the reverse. A browser paired by either link is let through on both.
 *
 * WHAT WOULD FOOL THIS: a project the board does not name, a spec name that
 * is not a folder name, a config that cannot be read and a store that will
 * not parse all grant nothing (the harmless branch: the write is refused and
 * the device can still be paired at the machine). `review.pairByLink: false`
 * in the project turns it off there, as it does on the project's own server.
 */

const { redeemGrant, grantAllows, ensureGrant } = require('../env/grant.js')

// A spec's folder name, and nothing that could leave the reviews folder.
const SPEC_NAME = /^[a-z0-9][a-z0-9._-]*$/i

function defaultConfigOf(repo) {
  return require('../env/config.js').loadEnvConfig(repo).config
}

function defaultOutPath(repo, spec) {
  return require('../env/review.js').reviewOutPath(repo, spec, null)
}

/**
 * `{ redeem, allows, codeFor }`, each async and each answering null or false
 * for anything it cannot establish. `repoOf(project)` resolves a project's
 * primary checkout from the board.
 */
function createHubGrant({ repoOf, configOf = defaultConfigOf, outPath = defaultOutPath, now = () => Date.now() }) {
  // The spec's store, or null when this project grants nothing.
  const storeOf = async (project, spec) => {
    if (typeof spec !== 'string' || !SPEC_NAME.test(spec) || spec.includes('..')) return null
    const repo = await repoOf(project)
    if (!repo) return null
    const config = configOf(repo)
    if (config && config.review && config.review.pairByLink === false) return null
    return outPath(repo, spec)
  }
  const safely = async (fn, fallback) => {
    try {
      return await fn()
    } catch {
      return fallback
    }
  }
  return {
    /** The device token a code buys, or null. Says nothing about why. */
    redeem: (project, spec, code) =>
      safely(async () => {
        const out = await storeOf(project, spec)
        if (!out) return null
        const r = redeemGrant(out, spec, code, now())
        return r.ok ? r.token : null
      }, null),
    /** Whether this cookie header carries a live grant for the spec. */
    allows: (project, spec, cookie) =>
      safely(async () => {
        const out = await storeOf(project, spec)
        return out ? grantAllows(out, spec, cookie, now()) === true : false
      }, false),
    /** The spec's live code, minted when there is none; null when the project grants nothing or its store cannot be written. */
    codeFor: (project, spec) =>
      safely(async () => {
        const out = await storeOf(project, spec)
        return out ? ensureGrant(out, spec, now()).code : null
      }, null),
  }
}

module.exports = { createHubGrant, SPEC_NAME }
