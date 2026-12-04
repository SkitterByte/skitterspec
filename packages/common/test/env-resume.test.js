'use strict'

const { test } = require('node:test')
const assert = require('node:assert')

const { blockers, blockingNext, parseBlockedOn, findTarget, planResume, planReopen, resumeLines } = require('../src/env/resume.js')

// The engine behind `spec-env resume` (feat-spec-resume), pure half.

// A blocker as the engine returns it: every field present, null when unset.
const W = (o) => ({ kind: null, until: null, afterDays: null, check: null, provenBy: null, ...o })
// A parsed value, which carries no `where` or `provenBy`.
const P = (o) => ({ kind: null, until: null, afterDays: null, check: null, ...o })

const overview = (extra = '', fm = '') => `${fm ? `---\n${fm}\n---\n\n` : ''}# X\n\n> **Type:** Feature\n${extra}`

test('Blocked on: is read from the overview and from each phase file, in phase order', () => {
  const found = blockers({
    overview: overview('> **Blocked on:** waiting on LSC release\n'),
    phases: [
      { n: 4, text: '# Phase 4 ⬜\n\n> **Blocked on:** 7 days in prod (until 2026-12-01)\n' },
      { n: 2, text: '# Phase 2 ✅\n' },
    ],
  })
  assert.deepStrictEqual(found, [
    W({ where: 'spec', text: 'waiting on LSC release' }),
    W({ where: 4, text: '7 days in prod', until: '2026-12-01' }),
  ])
})

// STAYS SILENT: the ordinary spec — nothing recorded is nothing reported.
test('a spec with no Blocked on: line has no blockers, and a placeholder dash is not one', () => {
  assert.deepStrictEqual(blockers({ overview: overview(), phases: [{ n: 1, text: '# Phase 1 ⬜\n' }] }), [])
  assert.deepStrictEqual(blockers({ overview: overview('> **Blocked on:** —\n') }), [])
})

test('an until that is not a real date stays text and is never read as one', () => {
  assert.deepStrictEqual(parseBlockedOn('soak (until 2026-02-31)'), P({ text: 'soak (until 2026-02-31)' }))
  assert.deepStrictEqual(parseBlockedOn('soak (until next week)'), P({ text: 'soak (until next week)' }))
})

const copy = (folder, bucket, origin, extra = {}) => ({
  folder,
  bucket,
  origin,
  overview: overview('', extra.fm || ''),
  phases: [],
  ...extra,
})

test('a name finds its spec, and the spec\'s own worktree copy speaks over base and branch', () => {
  const copies = [
    copy('feat-x', 'backlog', 'here'),
    copy('feat-x', 'in-progress', 'branch', { local: false }),
    copy('feat-x', 'in-progress', 'worktree'),
  ]
  const { target, by } = findTarget('feat-x', copies, 'github_identifier')
  assert.strictEqual(by, 'name')
  assert.strictEqual(target.origin, 'worktree')
})

test('a local branch copy beats the remote-tracking one, and both beat a stale base copy', () => {
  const copies = [
    copy('feat-x', 'backlog', 'here'),
    copy('feat-x', 'in-progress', 'branch', { local: false, ref: 'refs/remotes/origin/feat/x' }),
    copy('feat-x', 'in-progress', 'branch', { local: true, ref: 'refs/heads/feat/x' }),
  ]
  assert.strictEqual(findTarget('feat-x', copies).target.ref, 'refs/heads/feat/x')
})

test('a ticket ref finds the spec linked to it, with or without the #', () => {
  const copies = [copy('feat-a', 'in-progress', 'branch', { fm: 'github_identifier: "#999"', local: true }), copy('feat-b', 'in-progress', 'here')]
  assert.strictEqual(findTarget('#999', copies, 'github_identifier').target.folder, 'feat-a')
  assert.strictEqual(findTarget('999', copies, 'github_identifier').target.folder, 'feat-a')
})

test('an Azure Boards ref (AB#N) is found by #N, by bare N and by AB#N', () => {
  const copies = [copy('chore-a', 'in-progress', 'here', { fm: 'azure_identifier: "AB#1020"' }), copy('feat-b', 'in-progress', 'here')]
  for (const arg of ['#1020', '1020', 'AB#1020', 'ab#1020']) {
    assert.strictEqual(findTarget(arg, copies, 'azure_identifier').target.folder, 'chore-a', arg)
  }
})

// STAYS SILENT: the prefix is dropped only when one side has none — two
// different trackers' prefixes on the same number are two tickets.
test('#N matching no AB# spec refuses, and another prefix never matches AB#N', () => {
  const copies = [copy('chore-a', 'in-progress', 'here', { fm: 'azure_identifier: "AB#1020"' })]
  for (const arg of ['#1021', '1021', 'XY#1020', 'AB-1020']) {
    const r = findTarget(arg, copies, 'azure_identifier')
    assert.ok(r.refused && !r.target, arg)
    assert.doesNotMatch(r.refused, /chore-a/)
  }
})

test('a KEY-N ref still matches only itself', () => {
  const copies = [copy('feat-a', 'in-progress', 'here', { fm: 'linear_identifier: "ABC-88"' })]
  assert.strictEqual(findTarget('abc-88', copies, 'linear_identifier').target.folder, 'feat-a')
  assert.ok(findTarget('#88', copies, 'linear_identifier').refused)
  assert.ok(findTarget('88', copies, 'linear_identifier').refused)
})

// STAYS SILENT: an unknown ref must never fall back to "the only spec there is".
test('a ref that matches nothing refuses and names no spec', () => {
  const copies = [copy('feat-only', 'in-progress', 'worktree')]
  const r = findTarget('#12345', copies, 'github_identifier')
  assert.ok(r.refused)
  assert.ok(!r.target)
  assert.doesNotMatch(r.refused, /feat-only/)
})

test('without identifierField a ref cannot be read, and the refusal says why', () => {
  assert.match(findTarget('#999', [], '').refused, /identifierField is not set/)
})

test('one ref linked from two specs refuses rather than picking', () => {
  const fm = 'github_identifier: "#7"'
  const r = findTarget('#7', [copy('feat-a', 'in-progress', 'here', { fm }), copy('feat-b', 'in-progress', 'here', { fm })], 'github_identifier')
  assert.match(r.refused, /feat-a, feat-b/)
})

const ENV = { branch: 'feat/x', worktreePath: '/wt/x', remote: 'origin', identifierField: 'github_identifier' }

test('backlog, complete and cancelled are refused, and backlog names /spec-start', () => {
  for (const bucket of ['backlog', 'complete', 'cancelled']) {
    const r = planResume(copy('feat-x', bucket, 'here'), { ...ENV, worktreeExists: true })
    assert.strictEqual(r.ok, false)
    assert.match(r.refused, new RegExp(`in ${bucket}`))
  }
  assert.match(planResume(copy('feat-x', 'backlog', 'here'), ENV).refused, /\/spec-start/)
})

test('an existing worktree needs nothing provisioned', () => {
  const r = planResume(copy('feat-x', 'in-progress', 'worktree'), { ...ENV, worktreeExists: true })
  assert.strictEqual(r.ok, true)
  assert.deepStrictEqual(r.commands, [])
})

test('a missing worktree attaches the local branch, then bootstraps', () => {
  const r = planResume(copy('feat-x', 'in-progress', 'branch'), { ...ENV, worktreeExists: false, localBranch: true })
  assert.deepStrictEqual(r.commands, ['git worktree add /wt/x feat/x'])
  assert.deepStrictEqual(r.then, ['skitterspec spec-env bootstrap feat-x'])
})

test('with only the remote branch it fetches and tracks — never a fresh fork', () => {
  const r = planResume(copy('feat-x', 'in-progress', 'branch'), { ...ENV, worktreeExists: false, remoteBranch: true })
  assert.deepStrictEqual(r.commands, ['git fetch origin feat/x', 'git worktree add /wt/x -b feat/x --track origin/feat/x'])
  for (const c of r.commands) assert.doesNotMatch(c, /-b feat\/x$/)
})

test('with no branch anywhere it refuses rather than starting one', () => {
  const r = planResume(copy('feat-x', 'in-progress', 'here'), { ...ENV, worktreeExists: false })
  assert.strictEqual(r.ok, false)
  assert.match(r.refused, /nothing to resume from/)
})

// The copy on the base branch is the spec's only copy: its branch merged and
// went, and its work is on the base. A branch at the base holds all of it.
test('a base-branch copy with no branch anywhere re-attaches at the base, create-then-up', () => {
  const r = planResume(copy('feat-x', 'in-progress', 'here'), { ...ENV, worktreeExists: false, base: 'main', onBase: true })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.base, 'main')
  assert.deepStrictEqual(r.commands, ['git branch feat/x main', 'skitterspec spec-env up feat-x'])
  // Never -f: a branch that appeared since the plan is not reset.
  for (const c of r.commands) assert.doesNotMatch(c, /-f\b/)
  assert.match(resumeLines(r).join('\n'), /git branch feat\/x main/)
})

// STAYS SILENT: a copy read off another worktree or a branch is not proof the
// base holds the work, so it keeps the old refusal, with nothing offered.
test('a copy from anywhere but the base branch still refuses with no branch', () => {
  const cases = [
    [copy('feat-x', 'in-progress', 'here'), { onBase: false }],
    [copy('feat-x', 'in-progress', 'here'), { onBase: null }],
    [copy('feat-x', 'in-progress', 'worktree'), { onBase: true }],
    [copy('feat-x', 'in-progress', 'branch'), { onBase: true }],
    [copy('feat-x', 'in-progress', 'here'), { onBase: true, base: null }],
  ]
  for (const [c, extra] of cases) {
    const r = planResume(c, { ...ENV, worktreeExists: false, base: 'main', ...extra })
    assert.strictEqual(r.ok, false, JSON.stringify(extra))
    assert.match(r.refused, /nothing to resume from/)
    assert.strictEqual(r.offer, undefined)
  }
})

// UNCHANGED: a leftover branch is attached as before, never re-created at the
// base, even when the copy is on the base — it may hold commits the base lacks.
test('a base-branch copy with its branch still present attaches that branch', () => {
  const local = planResume(copy('feat-x', 'in-progress', 'here'), { ...ENV, worktreeExists: false, base: 'main', onBase: true, localBranch: true })
  assert.deepStrictEqual(local.commands, ['git worktree add /wt/x feat/x'])
  const remote = planResume(copy('feat-x', 'in-progress', 'here'), { ...ENV, worktreeExists: false, base: 'main', onBase: true, remoteBranch: true })
  assert.deepStrictEqual(remote.commands, ['git fetch origin feat/x', 'git worktree add /wt/x -b feat/x --track origin/feat/x'])
})

test('the text report carries ticket, progress, each blocker and the plan', () => {
  const target = copy('feat-x', 'in-progress', 'branch', {
    fm: 'github_identifier: "#9"',
    phases: [{ n: 1, text: '# P1 ✅\n' }, { n: 2, text: '# P2 ⬜\n\n> **Blocked on:** deploy\n' }],
  })
  const text = resumeLines(planResume(target, { ...ENV, worktreeExists: false, localBranch: true })).join('\n')
  assert.match(text, /ticket: {4}#9/)
  assert.match(text, /1 of 2 done/)
  assert.match(text, /blocked: {3}phase 2 — deploy/)
  assert.match(text, /git worktree add \/wt\/x feat\/x/)
})

const ph = (n, mark, blocked) => ({ n, text: `# Phase ${n} ${mark}\n${blocked ? `\n> **Blocked on:** ${blocked}\n` : ''}` })

test('the next unfinished phase\'s own blocker holds the next build', () => {
  const b = blockingNext({ overview: overview(), phases: [ph(1, '✅'), ph(2, '⬜', 'prod deploy of phase 1')] })
  assert.deepStrictEqual(b, W({ where: 2, text: 'prod deploy of phase 1' }))
})

test('a spec-level blocker holds whichever phase is next', () => {
  const b = blockingNext({ overview: overview('> **Blocked on:** LSC release\n'), phases: [ph(1, '🔄')] })
  assert.strictEqual(b.where, 'spec')
})

// STAYS SILENT: a wait planned for phase 4 must not stop phases 1–3.
test('a blocker on a LATER phase does not hold the next build', () => {
  assert.strictEqual(blockingNext({ overview: overview(), phases: [ph(1, '✅'), ph(2, '⬜'), ph(3, '⬜', '7 days in prod')] }), null)
})

test('with every phase done there is nothing left to block', () => {
  assert.strictEqual(blockingNext({ overview: overview('> **Blocked on:** x\n'), phases: [ph(1, '✅')] }), null)
})

test('the resume answer carries the blocker that holds the next build, and the text marks it', () => {
  const target = copy('feat-x', 'in-progress', 'worktree', { phases: [ph(1, '✅'), ph(2, '⬜', 'deploy')] })
  const r = planResume(target, { ...ENV, worktreeExists: true })
  assert.deepStrictEqual(r.blocking, W({ where: 2, text: 'deploy', state: 'waiting' }))
  assert.match(resumeLines(r).join('\n'), /phase 2 — deploy {2}← holds the next build/)
})

// A Windows worktree path is printed the way provision.js prints it — forward
// slashes, quoted only where the shell needs it — never with its backslashes
// escaped, which Windows read as a different path.
test('a Windows worktree path is written with the engine\'s shellPath', () => {
  const r = planResume(copy('feat-x', 'in-progress', 'branch'), {
    ...ENV,
    worktreePath: 'C:\\Users\\me\\repo-wt\\x',
    worktreeExists: false,
    localBranch: true,
  })
  assert.deepStrictEqual(r.commands, ['git worktree add C:/Users/me/repo-wt/x feat/x'])
})

// Re-opening a completed spec (feat-resume-reopen).

const typed = (folder, bucket, type) => ({ ...copy(folder, bucket, 'here'), overview: `# X\n\n> **Type:** ${type}\n` })

test('a completed spec\'s refusal declares a satisfy offer of --reopen', () => {
  const r = planResume(copy('feat-x', 'complete', 'here'), { ...ENV, worktreeExists: false })
  assert.strictEqual(r.ok, false)
  assert.deepStrictEqual(r.offer, {
    kind: 'satisfy',
    label: 'Re-open feat-x',
    command: 'skitterspec spec-env resume feat-x --reopen',
  })
  assert.match(resumeLines(r).join('\n'), /offer: {5}Re-open feat-x — skitterspec spec-env resume feat-x --reopen/)
})

// STAYS SILENT: every other refusal carries no offer — a cancelled spec's code
// never landed, a hotfix lands by tag, an epic holds no phases.
test('backlog, cancelled, a completed hotfix and a completed epic declare no offer', () => {
  const cases = [
    copy('feat-x', 'backlog', 'here'),
    copy('feat-x', 'cancelled', 'here'),
    typed('hotfix-x', 'complete', 'Hotfix'),
    typed('epic-x', 'complete', 'Epic'),
    // A header-less legacy spec is judged by its prefix.
    { ...copy('hotfix-y', 'complete', 'here'), overview: '# Y\n' },
  ]
  for (const c of cases) {
    const r = planResume(c, { ...ENV, worktreeExists: false })
    assert.strictEqual(r.ok, false, c.folder)
    assert.strictEqual(r.offer, undefined, `${c.folder} in ${c.bucket}`)
    assert.strictEqual(planReopen(c, { ...ENV, base: 'main' }).ok, false, c.folder)
  }
})

const REOPEN = { ...ENV, base: 'main', worktreeExists: false, localBranch: false, remoteBranch: false }

test('--reopen plans a branch at the base, then up, then the move back to in-progress', () => {
  const r = planReopen(copy('feat-x', 'complete', 'here'), REOPEN)
  assert.strictEqual(r.ok, true)
  assert.deepStrictEqual(r.commands, ['git branch -f feat/x main', 'skitterspec spec-env up feat-x'])
  assert.deepStrictEqual(r.move, ['git -C /wt/x mv specs/complete/feat-x specs/in-progress/feat-x'])
})

test('a leftover branch already merged into the base is reset to it', () => {
  const r = planReopen(copy('feat-x', 'complete', 'here'), {
    ...REOPEN,
    localBranch: true,
    localMerged: true,
    remoteBranch: true,
    remoteMerged: true,
  })
  assert.strictEqual(r.ok, true)
})

test('a leftover branch with unmerged commits, local or remote, refuses and names it', () => {
  const c = copy('feat-x', 'complete', 'here')
  const local = planReopen(c, { ...REOPEN, localBranch: true, localMerged: false })
  assert.strictEqual(local.ok, false)
  assert.match(local.refused, /feat\/x still exists with commits not on main/)
  const remote = planReopen(c, { ...REOPEN, remoteBranch: true, remoteMerged: false })
  assert.match(remote.refused, /origin\/feat\/x .*git push origin --delete feat\/x/)
  // Cannot tell is not merged: nothing is reset on an unanswered question.
  assert.strictEqual(planReopen(c, { ...REOPEN, localBranch: true, localMerged: null }).ok, false)
})

test('a standing worktree or an unresolvable base refuses', () => {
  const c = copy('feat-x', 'complete', 'here')
  assert.match(planReopen(c, { ...REOPEN, worktreeExists: true }).refused, /still exists at \/wt\/x/)
  assert.match(planReopen(c, { ...REOPEN, base: null }).refused, /base branch cannot be resolved/)
})

// ── feat-wait-reminders: kinds, brackets, Proven by, state ──────────────────

const { waitState, formatBlockedOn, setBlockedOn, addDays } = require('../src/env/resume.js')
const { localDay } = require('../src/tada/window.js')

const TODAY = localDay(new Date())
const later = (n) => addDays(TODAY, n)

test('a kind prefix and a combined bracket are read as data', () => {
  const check = later(6)
  assert.deepStrictEqual(
    parseBlockedOn(`deploy: Prod release carrying phase 2 (after 5d, check ${check})`),
    P({ text: 'Prod release carrying phase 2', kind: 'deploy', afterDays: 5, check }),
  )
  assert.deepStrictEqual(parseBlockedOn('release: LSC 4.2 (until 2026-12-01)'), P({ text: 'LSC 4.2', kind: 'release', until: '2026-12-01' }))
  assert.deepStrictEqual(parseBlockedOn('manual: sign-off from ops'), P({ text: 'sign-off from ops', kind: 'manual' }))
})

// STAYS SILENT: every line written before kinds existed parses as it did.
test('no kind, a colon in the text, or an unknown kind word leaves the text whole', () => {
  assert.deepStrictEqual(parseBlockedOn('waiting on LSC release'), P({ text: 'waiting on LSC release' }))
  assert.deepStrictEqual(
    parseBlockedOn('LSC release N on Test: the embedding slot'),
    P({ text: 'LSC release N on Test: the embedding slot' }),
  )
  assert.deepStrictEqual(parseBlockedOn('soak: a week in prod'), P({ text: 'soak: a week in prod' }))
  assert.deepStrictEqual(parseBlockedOn('Deploy: capitalised is not a kind'), P({ text: 'Deploy: capitalised is not a kind' }))
})

// STAYS SILENT: a bracket is read whole or not at all.
test('a bracket with a bad part, a repeated part, or until beside after stays text', () => {
  for (const v of [
    'x (after 5d, check 2026-02-31)',
    'x (after five days)',
    'x (check 2026-12-01, check 2026-12-02)',
    'x (until 2026-12-01, after 5d)',
    'LSC release (v2)',
  ]) {
    const b = parseBlockedOn(v)
    assert.deepStrictEqual(b, P({ text: v }), v)
    assert.strictEqual(waitState(b, TODAY), 'waiting', v)
  }
})

test('formatBlockedOn writes back what parseBlockedOn read', () => {
  for (const v of ['deploy: Prod (after 5d, check 2026-12-10)', 'release: LSC (until 2026-12-01)', 'plain text', 'x (check 2026-12-01)']) {
    assert.strictEqual(formatBlockedOn(parseBlockedOn(v)), v)
  }
})

test('waitState: until arrived is due, check arrived is ask, otherwise waiting', () => {
  assert.strictEqual(waitState(parseBlockedOn(`x (until ${TODAY})`), TODAY), 'due')
  assert.strictEqual(waitState(parseBlockedOn(`x (until ${later(-3)})`), TODAY), 'due')
  assert.strictEqual(waitState(parseBlockedOn(`x (until ${later(1)})`), TODAY), 'waiting')
  assert.strictEqual(waitState(parseBlockedOn(`x (check ${TODAY})`), TODAY), 'ask')
  assert.strictEqual(waitState(parseBlockedOn(`x (check ${later(2)})`), TODAY), 'waiting')
})

test('waitState: an unrecorded event is ask unless a check date is still ahead', () => {
  assert.strictEqual(waitState(parseBlockedOn('x (after 5d)'), TODAY), 'ask')
  assert.strictEqual(waitState(parseBlockedOn(`x (after 5d, check ${later(-1)})`), TODAY), 'ask')
  assert.strictEqual(waitState(parseBlockedOn(`x (after 5d, check ${later(4)})`), TODAY), 'waiting')
})

test('waitState: a recorded until makes a check date moot', () => {
  assert.strictEqual(waitState({ text: 'x', until: later(3), afterDays: null, check: later(-1) }, TODAY), 'waiting')
})

// STAYS SILENT: what cannot be read is never due.
test('waitState is waiting for no blocker, no today, or a today that is not a date', () => {
  const due = parseBlockedOn(`x (until ${later(-1)})`)
  assert.strictEqual(waitState(null, TODAY), 'waiting')
  assert.strictEqual(waitState(due, undefined), 'waiting')
  assert.strictEqual(waitState(due, '2026-02-31'), 'waiting')
})

test('addDays crosses month and year ends', () => {
  assert.strictEqual(addDays('2026-12-29', 5), '2027-01-03')
  assert.strictEqual(addDays('2028-02-27', 2), '2028-02-29')
})

test('Proven by: rides with the Blocked on: line of the same file', () => {
  const found = blockers({
    overview: overview('> **Blocked on:** deploy: Prod (after 5d)\n> **Proven by:** five days of traces\n'),
    phases: [{ n: 2, text: '# Phase 2 ⬜\n\n> **Blocked on:** manual: ops sign-off\n' }],
  })
  assert.strictEqual(found[0].provenBy, 'five days of traces')
  assert.strictEqual(found[1].provenBy, null)
})

// STAYS SILENT: a spec that documents the grammar is not parked by its own
// example. This is the case that held feat-wait-reminders' first build.
test('a fenced example below the header block is not a wait', () => {
  const text = overview(
    '\n## Solution overview\n\n```\n> **Blocked on:** deploy: Prod (after 5d, check 2026-12-10)\n> **Proven by:** traces\n```\n',
  )
  assert.deepStrictEqual(blockers({ overview: text, phases: [ph(1, '⬜')] }), [])
  assert.strictEqual(blockingNext({ overview: text, phases: [ph(1, '⬜')] }), null)
})

test('a fence inside the header block is skipped too, and a header below ## is not read', () => {
  assert.deepStrictEqual(blockers({ overview: overview('~~~\n> **Blocked on:** example\n~~~\n') }), [])
  assert.deepStrictEqual(blockers({ overview: overview('\n## Notes\n\n> **Blocked on:** quoted later\n') }), [])
})

test('setBlockedOn replaces only the header line, keeping the rest and CRLF', () => {
  const text = '# X\r\n\r\n> **Type:** Feature\r\n> **Blocked on:** deploy: Prod (after 5d)\r\n\r\n## Body\r\n\r\n> **Blocked on:** example\r\n'
  const out = setBlockedOn(text, 'deploy: Prod (until 2026-12-06)')
  assert.strictEqual(out, text.replace('deploy: Prod (after 5d)', 'deploy: Prod (until 2026-12-06)'))
  assert.strictEqual(setBlockedOn('# X\n\n## Body\n\n> **Blocked on:** example\n', 'y'), null)
  assert.strictEqual(setBlockedOn('# X\n\n> **Blocked on:** —\n', 'y'), null)
})

test('resume text shows the kind, a non-waiting state, and the proof', () => {
  const target = copy('feat-x', 'in-progress', 'worktree', {
    overview: overview('> **Blocked on:** deploy: Prod (after 5d)\n> **Proven by:** traces\n'),
    phases: [ph(1, '⬜')],
  })
  const r = planResume(target, { ...ENV, worktreeExists: true, today: TODAY })
  assert.strictEqual(r.blocking.state, 'ask')
  const text = resumeLines(r).join('\n')
  assert.match(text, /spec — deploy: Prod \(after 5d\) {2}\[ask\]/)
  assert.match(text, /proven by: traces/)
})
