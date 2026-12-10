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
  start: { target: 'spec', where: 'either', prompt: (t) => `/spec-start ${t}` },
  next: { target: 'spec', where: 'worktree', prompt: () => '/spec-next' },
  resume: { target: 'spec', where: 'either', prompt: (t) => `/spec-resume ${t}` },
  spec: { target: 'idea', where: 'primary', prompt: (t) => `/spec ${t}` },
  complete: { target: 'spec', where: 'worktree', prompt: (t) => `/spec-complete ${t}` },
  pr: { target: 'spec', where: 'worktree', prompt: (t) => `/spec-pr ${t}` },
})

// Appended to every hosted session's system prompt. Fixed text.
const HOST_NOTE = [
  'You are running hosted by `skitterspec host`, with no terminal attached.',
  'The person reads and answers on the spec page and the hub, often from a phone.',
  'Ask them only with the AskUserQuestion tool; it reaches the page.',
  'Do not start a review, ask or steps wait yourself: end your turn on the banner, and the host wakes you when the answer lands.',
  'When you find work that belongs in another spec, capture it with /spec-idea and carry on with this one.',
].join(' ')

/** `{ ok, verb, target }` or `{ ok: false, why }`. Pure. */
function parseRun(target, verb) {
  if (typeof verb !== 'string' || !Object.prototype.hasOwnProperty.call(VERBS, verb)) {
    return { ok: false, why: `unknown verb: ${String(verb)} (${Object.keys(VERBS).join(', ')})` }
  }
  const v = VERBS[verb]
  const t = typeof target === 'string' ? target : ''
  if (v.target === 'idea' ? !IDEA.test(t) : !SPEC_NAME.test(t)) {
    return { ok: false, why: v.target === 'idea' ? `${verb} takes an idea: idea:<id> or #<n>` : `not a spec name: ${t}` }
  }
  return { ok: true, verb, target: t }
}

function promptFor(verb, target) {
  return VERBS[verb].prompt(target)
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

module.exports = { VERBS, HOST_NOTE, SPEC_NAME, IDEA, parseRun, promptFor, specNameFor, ideaPrompt }
