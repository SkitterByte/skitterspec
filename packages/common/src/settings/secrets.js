'use strict'

/**
 * The two checks that keep a secret out of every settings path
 * (feat-spec-settings decision 7). PURE — no I/O, and nothing here ever
 * returns, formats or logs the value it was handed. A caller reporting a
 * refusal names the KEY; the value is never echoed, because a refusal that
 * quotes a pasted token has just put it on screen and in the transcript.
 *
 * Both checks lean towards refusing. A false refusal costs one hand edit; a
 * false pass costs a credential in a committed file or a chat log.
 */

// Words that mark a key as holding a credential. Matched per WORD of each
// path segment (camelCase, snake_case, kebab-case split), so `monkey` and
// `keyboard` are not keys while `apiKey`, `api_key` and `tokenEnv` are.
const SECRET_WORDS = new Set([
  'token', 'tokens', 'secret', 'secrets', 'password', 'passwords', 'passwd',
  'passphrase', 'credential', 'credentials', 'cred', 'creds', 'key', 'keys',
  'apikey', 'pat', 'pats', 'auth', 'bearer', 'cookie', 'cookies', 'private',
  'privatekey', 'signing', 'oauth', 'jwt', 'sas', 'pwd',
])

function words(segment) {
  return String(segment)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase())
}

/**
 * True when any segment of `keyPath` (dotted string or array) carries a
 * secret word. `allowed` lists exact dotted paths the registry has vetted as
 * holding no credential — `auth.tokenEnv` names an env var, it does not hold
 * one — and only those escape.
 */
function isSecretKey(keyPath, allowed = []) {
  const dotted = Array.isArray(keyPath) ? keyPath.join('.') : String(keyPath)
  if (allowed.includes(dotted)) return false
  return dotted.split('.').some((seg) => words(seg).some((w) => SECRET_WORDS.has(w)))
}

// Prefixes issued by the hosts a skitterspec project talks to, and the
// common ones besides. A value starting with one is a credential whatever
// key it was aimed at.
const PREFIXES = [
  /^gh[pousr]_[A-Za-z0-9]{20,}/, // GitHub classic/OAuth/user/server/refresh
  /^github_pat_[A-Za-z0-9_]{20,}/, // GitHub fine-grained
  /^glpat-[A-Za-z0-9_-]{16,}/, // GitLab
  /^lin_(api|oauth)_[A-Za-z0-9]{16,}/, // Linear
  /^ATATT[A-Za-z0-9_=-]{16,}/, // Atlassian API token
  /^xox[abposr]-[A-Za-z0-9-]{10,}/, // Slack
  /^sk-[A-Za-z0-9_-]{16,}/, // OpenAI/Anthropic-style
  /^sk_(live|test)_[A-Za-z0-9]{16,}/, // Stripe
  /^AKIA[0-9A-Z]{16}$/, // AWS access key id
  /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/, // JWT
  /^[a-z2-7]{52}$/, // Azure DevOps PAT (classic)
  /^[A-Za-z0-9]{84}$/, // Azure DevOps PAT (current)
]

function entropy(s) {
  const counts = {}
  for (const c of s) counts[c] = (counts[c] || 0) + 1
  let h = 0
  for (const n of Object.values(counts)) {
    const p = n / s.length
    h -= p * Math.log2(p)
  }
  return h
}

/**
 * True when `value` looks like a credential: a known prefix anywhere a word
 * starts, or a long run of mixed letters and digits with high entropy.
 * WHAT WOULD FOOL THIS: a short or low-entropy secret (a password like
 * `hunter2`) passes. It is one layer of four, not the guard on its own.
 */
function looksLikeSecret(value) {
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return false
  const s = typeof value === 'string' ? value : JSON.stringify(value)
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s)) return true
  for (const piece of s.split(/[\s"'=:,;]+/)) {
    if (!piece) continue
    if (PREFIXES.some((re) => re.test(piece))) return true
  }
  for (const run of s.match(/[A-Za-z0-9_+\-=]{24,}/g) || []) {
    const letters = /[A-Za-z]/.test(run)
    const digits = /[0-9]/.test(run)
    if (letters && digits && entropy(run) >= 3.5) return true
  }
  return false
}

module.exports = { isSecretKey, looksLikeSecret, SECRET_WORDS }
