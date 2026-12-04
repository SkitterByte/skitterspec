'use strict'

/**
 * `/spec-resume` (spec feat-spec-resume, phase 2): it goes back into a spec in
 * flight and starts nothing, and the intake doors offer it for a ticket that
 * already has a spec rather than starting a second one.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const PACKAGES = path.join(__dirname, '..', '..')
const SKILL = fs.readFileSync(path.join(__dirname, '..', 'assets', 'skills', 'spec-resume', 'SKILL.md'), 'utf8')
const BODY = SKILL.replace(/^---[\s\S]*?---/, '')

test('/spec-resume asks the engine, then attaches only what the engine planned', () => {
  assert.match(BODY, /skitterspec spec-env resume <name\|#N> --json/)
  assert.match(BODY, /Never add a `-b` of your own/)
  assert.match(BODY, /`skitterspec spec-env resolve` with no\nargument must name this spec/)
})

test('/spec-resume is model-invocable, so the doors can hand off to it', () => {
  assert.doesNotMatch(SKILL, /^disable-model-invocation:/m)
})

// STAYS SILENT: resuming must not become starting. None of the start's
// side effects may appear as instructions here.
test('stays silent: /spec-resume moves no bucket, assigns nobody and pushes no status', () => {
  assert.doesNotMatch(BODY, /git mv/)
  assert.doesNotMatch(BODY, /spec-sync assign/)
  assert.doesNotMatch(BODY, /\/spec-push/)
})

// Re-open (feat-resume-reopen): the one path that moves a bucket, and it does
// so only through the engine's plan and /spec-start's own tracker seams.
const REOPEN = BODY.slice(BODY.indexOf('## 1b.'), BODY.indexOf('## 2.'))

test('/spec-resume offers a re-open only where the engine declared one', () => {
  assert.match(BODY, /\*\*Never offer a re-open the engine did not declare\*\*/)
  assert.match(BODY, /`\.claude\/rules\/offered-unblocks\.md`/)
  assert.match(REOPEN, /skitterspec spec-env resume <spec> --reopen --json/)
})

test('a re-open moves, records and mirrors through the same seams as /spec-start, then commits', () => {
  const order = ['seam:spec-status-owner', 'seam:spec-tracker-assign', 'seam:spec-tracker-start', 'docs(spec): reopen <spec>']
  const at = order.map((m) => REOPEN.indexOf(m))
  assert.ok(at.every((i) => i > 0), `all present in 1b: ${at}`)
  assert.deepStrictEqual([...at].sort((a, b) => a - b), at, 'in that order')
  assert.match(REOPEN, /\*\*asked once\*\*/)
  assert.doesNotMatch(REOPEN, /git mv/, 'the move is the engine\'s command, not one written here')
})

// STAYS SILENT: the seams appear in 1b and nowhere else, so resuming a spec in
// flight still moves nothing.
test('stays silent: no tracker seam outside the re-open step', () => {
  const rest = BODY.replace(REOPEN, '')
  assert.doesNotMatch(rest, /seam:/)
})

test('a blocker is cleared on the message or one question, never in silence', () => {
  assert.match(BODY, /\*\*ask once\*\*/)
  assert.match(BODY, /Never clear a blocker in silence/)
})

test('code is only ever written through /spec-next, under its gate', () => {
  assert.match(BODY, /Hand off to a bare\n\*\*`\/spec-next`\*\*/)
  assert.match(BODY, /It is\nnever stepped past/)
})

test('every provider\'s intake door offers /spec-resume for an already-adopted ticket', () => {
  for (const provider of ['github', 'linear', 'jira', 'azure-boards']) {
    const seam = fs.readFileSync(path.join(PACKAGES, provider, 'assets', 'seams', 'spec-tracker-intake.md'), 'utf8')
    assert.match(seam, /\*\*Offer `\/spec-resume <ref>`\*\*/, provider)
    assert.doesNotMatch(seam, /\*\*stop\*\* and point them at that spec/, provider)
  }
})

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'assets', 'skills', name, 'SKILL.md'), 'utf8')

test('/spec-park writes Blocked on: with a reason, and keeps the worktree', () => {
  const park = read('spec-park')
  assert.match(park, /\*\*A line is never written without a reason\.\*\*/)
  assert.match(park, /> \*\*Blocked on:\*\* <kind>: <reason> \(until <YYYY-MM-DD>\)/)
  assert.match(park, /\*\*The worktree stays\.\*\*/)
  assert.doesNotMatch(park, /spec-env down/)
})

// A bare `/spec-park` typed straight after the session was told what the spec
// waits on used to ask for the reason it had just been given
// (bug-park-infers-reason).
test('/spec-park infers the reason from the session or the spec before it asks', () => {
  const park = read('spec-park')
  assert.match(park, /\*\*Bare, infer the reason before asking for it\.\*\*/)
  assert.match(park, /\*\*Ask only when neither names one\.\*\*/)
  assert.match(park, /^The argument is `\["<reason>"\] /m)
  assert.doesNotMatch(park, /A bare `\/spec-park` asks for one/)
})

// STAYS SILENT: inferring must not become inventing. A wait nothing named is
// still asked about, and a date is still only ever one the reader gave.
test('stays silent: /spec-park invents no reason and infers no date', () => {
  const park = read('spec-park')
  assert.match(park, /\*\*Never invent one\.\*\*/)
  assert.match(park, /says in `Notes` that the reason was\s+inferred and from where/)
  assert.match(park, /Never infer one from "a week"/)
})

test('/spec-next stops before a blocked phase and names /spec-resume as the exit', () => {
  const next = read('spec-next')
  assert.match(next, /skitterspec spec-env resume <spec> --json` and read `blocking`/)
  assert.match(next, /`\/spec-resume <spec> <what happened>`/)
})

// STAYS SILENT: a wait still written down when the work is done is reported,
// never a reason to refuse completion.
test('/spec-complete reports a standing blocker and never refuses over one', () => {
  assert.match(read('spec-complete'), /\*\*Report any blocker still standing; never refuse over one\.\*\*/)
})

test('/spec grills for waits outside the repo and has a phase-file line for them', () => {
  const spec = read('spec')
  assert.match(spec, /\*\*Waits outside the repo\*\*/)
  assert.match(spec, /> \*\*Blocked on:\*\* <only when this phase waits/)
})

// ── feat-wait-reminders phase 2: kinds, dates and proof in the skills ───────

test('/spec-park takes the kind, offset, check-in and proof flags', () => {
  const park = read('spec-park')
  for (const flag of ['--kind release|deploy|manual', '--after Nd', '--check Nd|YYYY-MM-DD', '--proof "<text>"']) {
    assert.ok(park.includes(flag), flag)
  }
  assert.match(park, /> \*\*Proven by:\*\* <what shows the wait is over>/)
})

test('/spec-park writes a check date only through the engine', () => {
  const park = read('spec-park')
  assert.match(park, /\*\*The engine writes the date, never you\*\*/)
  assert.match(park, /skitterspec spec-env wait check <spec> \[--phase N\] --in <N>d/)
})

// STAYS SILENT: a bare park guesses a kind only when the reason says it.
test('stays silent: /spec-park infers a kind only from a named release or deploy', () => {
  const park = read('spec-park')
  assert.match(park, /\*\*Bare, infer the kind only when the reason names a release or a deploy in so many words\*\*/)
  assert.match(park, /`manual:` is never guessed/)
})

test('/spec-resume shows the proof before clearing and records what was seen', () => {
  assert.match(BODY, /\*\*show it before clearing\*\*/)
  assert.match(BODY, /Unblocked: <text>\. Seen: <answer>/)
})

test('/spec-resume starts an (after Nd) clock through the engine and stays parked', () => {
  assert.match(BODY, /skitterspec spec-env wait happened <spec> \[--phase N\] \[--on <YYYY-MM-DD>\]/)
  assert.match(BODY, /\*\*The spec stays parked\*\*/)
  assert.match(BODY, /Never do the date arithmetic yourself/)
  assert.match(BODY, /`skitterspec spec-env wait check <spec> \[--phase N\] --in <N>d`/)
})

test('/spec grills each wait for its kind, its proof and its dates', () => {
  const spec = read('spec')
  assert.match(spec, /\*\*its kind\*\*/)
  assert.match(spec, /\*\*what proves it passed\*\*/)
  assert.match(spec, /\*\*whether it needs an offset or a check-in date\*\*/)
  assert.match(spec, /> \*\*Proven by:\*\* <only under a Blocked on: line/)
})

test('/spec-next quotes the kind and the proof when a blocker stops it, and so does the notification', () => {
  assert.match(read('spec-next'), /`Why` quotes the blocker: its `kind`/)
  assert.match(read('spec-next'), /Where it has a `provenBy`, quote that too/)
  const auto = fs.readFileSync(path.join(__dirname, '..', 'assets', 'skills', 'spec-next', 'autonomous.md'), 'utf8')
  assert.match(auto, /A stop on a blocker names its\s+kind and its `Proven by:`/)
})

test('spec-format documents the kinds, the three bracket forms and Proven by:', () => {
  const fmt = fs.readFileSync(path.join(__dirname, '..', 'assets', 'rules', 'spec-format.md'), 'utf8')
  assert.match(fmt, /`release:`, `deploy:` or\s+`manual:`/)
  for (const form of ['`(until YYYY-MM-DD)`', '`(after Nd)`', '`(check YYYY-MM-DD)`']) assert.ok(fmt.includes(form), form)
  assert.match(fmt, /`> \*\*Proven by:\*\*`: directly under a `Blocked on:` line/)
  assert.match(fmt, /read from the header block only/)
})
