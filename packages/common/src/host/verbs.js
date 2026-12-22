'use strict'

/**
 * The fixed set of things a hosted session can be asked to do
 * (feat-hub-hosted-agents decision 7). A verb and a target, nothing else: the
 * host builds every prompt, so no free text a person or a page sends ever
 * becomes an instruction to a session.
 */

const SPEC_NAME = /^(feat|chore|issue|bug|hotfix|incident|epic)-[a-z0-9]+(-[a-z0-9]+)*$/
// An idea kept in specs/ideas.md (`idea:<id>`) or in the tracker (`#<n>`).
const IDEA = /^(idea:[A-Za-z0-9][A-Za-z0-9_-]{0,63}|#[0-9]{1,9})$/

// `where` says which tree the session stands in: the spec's own worktree, or
// the primary checkout (a spec not provisioned yet, or a new one from an idea).
const VERBS = Object.freeze({
  start: { target: 'spec', where: 'either', run: true, prompt: (t) => `/spec-start ${t}` },
  next: { target: 'spec', where: 'worktree', run: true, prompt: () => '/spec-next' },
  resume: { target: 'spec', where: 'either', prompt: (t) => `/spec-resume ${t}` },
  spec: { target: 'idea', where: 'primary', prompt: (t) => `/spec ${t}` },
  complete: { target: 'spec', where: 'worktree', prompt: (t) => `/spec-complete ${t}` },
  pr: { target: 'spec', where: 'worktree', prompt: (t) => `/spec-pr ${t}` },
  // NO SESSION (feat-hub-control-surface phase 5, decision 2): `idea` runs
  // `skitterspec idea add <text>` in the project and returns its answer. It
  // is posted to the host's `/idea`, never to `/run`, so it has no prompt
  // and no session can be started with it (`parseRun` refuses it).
  idea: { target: 'text', where: 'primary', session: false, args: (text) => ['idea', 'add', text, '--json'] },
})

// Appended to every hosted session's system prompt. Fixed text.
const HOST_NOTE = [
  'You are running hosted by `skitterspec host`, with no terminal attached.',
  'The person reads and answers on the spec page and the hub, often from a phone.',
  'Ask them only with the AskUserQuestion tool; it reaches the page.',
  'Do not start a review, ask or steps wait yourself: end your turn on the banner, and the host wakes you when the answer lands.',
  'When you find work that belongs in another spec, capture it with /spec-idea and carry on with this one.',
].join(' ')

// The endings a hosted run may be asked for, as `/spec-next --then` takes them.
const THEN = Object.freeze(['pause', 'push', 'pr'])

/**
 * A run flag on the verb (feat-run-canary): `{ auto: true, then }` asks for
 * `--auto --then <ending>`. Only `start` and `next` take one, `then` only
 * beside `auto`, and every value is checked against a fixed set, so it adds
 * a flag to the prompt and never text. `{ ok, run }` (run null when none was
 * asked) or `{ ok: false, why }`. Pure.
 */
function parseRunFlags(verb, flags) {
  if (!flags || (flags.auto === undefined && flags.then === undefined)) return { ok: true, run: null }
  if (!VERBS[verb].run) return { ok: false, why: `${verb} takes no run flags (start and next do)` }
  if (flags.auto !== true) return { ok: false, why: 'auto must be true: a hosted run asks for --auto or for nothing' }
  if (flags.then !== undefined && !THEN.includes(flags.then)) return { ok: false, why: `then must be one of ${THEN.join(', ')}` }
  return { ok: true, run: { auto: true, then: flags.then || null } }
}

/** `{ ok, verb, target }` (plus `run` when flags were asked) or `{ ok: false, why }`. Pure. */
function parseRun(target, verb, flags = null) {
  if (typeof verb !== 'string' || !Object.prototype.hasOwnProperty.call(VERBS, verb)) {
    return { ok: false, why: `unknown verb: ${String(verb)} (${Object.keys(VERBS).join(', ')})` }
  }
  const v = VERBS[verb]
  if (v.session === false) return { ok: false, why: `${verb} starts no session: it is posted to the host's /${verb}` }
  const t = typeof target === 'string' ? target : ''
  if (v.target === 'idea' ? !IDEA.test(t) : !SPEC_NAME.test(t)) {
    return { ok: false, why: v.target === 'idea' ? `${verb} takes an idea: idea:<id> or #<n>` : `not a spec name: ${t}` }
  }
  const f = parseRunFlags(verb, flags)
  if (!f.ok) return f
  return f.run ? { ok: true, verb, target: t, run: f.run } : { ok: true, verb, target: t }
}

/*
 * AN IDEA'S TEXT (phase 5). The one verb whose target is words, and the words
 * go to `skitterspec idea add` as ONE argv element (an execFile, no shell),
 * never into a session's prompt. Folded to one line and trimmed; refused when
 * empty, longer than IDEA_MAX, holding a control character, or starting with
 * `--`, which `ideacmd.js`'s argument parser would read as one of its flags
 * (`--dir` would point the write at another checkout).
 */
const IDEA_MAX = 300

/** `{ ok, text }` or `{ ok: false, why }`. Pure. */
function parseIdea(text) {
  if (typeof text !== 'string') return { ok: false, why: 'an idea is one line of text' }
  const t = text.replace(/\r\n?|\n/g, ' ').replace(/[ \t]+/g, ' ').trim()
  if (!t) return { ok: false, why: 'nothing to capture — give the idea some text' }
  if (t.length > IDEA_MAX) return { ok: false, why: `an idea is one line, at most ${IDEA_MAX} characters` }
  if (/[\u0000-\u001f\u007f]/.test(t)) return { ok: false, why: 'an idea cannot hold control characters' }
  if (t.startsWith('--')) return { ok: false, why: 'an idea cannot start with --' }
  return { ok: true, text: t }
}

/**
 * The handle `spec` takes for an idea `idea add --json` just answered with:
 * a tracker's `#<n>` where it gives one, else `idea:<id>`. Null when the
 * answer names neither in a shape `IDEA` accepts. Pure.
 */
function ideaHandle(answer) {
  if (!answer || typeof answer !== 'object') return null
  const tries = [answer.identifier, answer.id !== undefined && answer.id !== null ? `idea:${answer.id}` : null]
  for (const h of tries) if (typeof h === 'string' && IDEA.test(h)) return h
  return null
}

function promptFor(verb, target, run = null) {
  const base = VERBS[verb].prompt(target)
  if (!run || !run.auto) return base
  return `${base} --auto${run.then ? ` --then ${run.then}` : ''}`
}

/**
 * The spec name an idea is written as (feat-hub-followups phase 5): `feat-`
 * and the first five words of its title, or `feat-idea-<id>` when the title
 * leaves nothing. The grill may decide it is a chore; the name is a handle,
 * and the spec's own Type header records the kind. Pure.
 */
function specNameFor(title, id) {
  const words = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 5)
  let slug = words.join('-').slice(0, 48).replace(/-+$/, '')
  if (!slug) slug = `idea-${String(id || 'x').toLowerCase().replace(/[^a-z0-9]+/g, '')}`
  return `feat-${slug}`
}

/** The fixed prompt for a hosted /spec of an idea, in its own provisioned worktree. Pure. */
function ideaPrompt(idea, spec) {
  return `/spec ${idea} — write it as ${spec}. Its --docs worktree is already provisioned and this session stands in it, so every question you ask reaches ${spec}'s page.`
}

module.exports = { VERBS, THEN, HOST_NOTE, SPEC_NAME, IDEA, IDEA_MAX, parseIdea, ideaHandle, parseRun, parseRunFlags, promptFor, specNameFor, ideaPrompt }
