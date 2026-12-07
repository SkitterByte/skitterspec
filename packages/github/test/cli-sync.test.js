'use strict'

// The github spec-sync CLI, end to end and offline: a scaffolded repo, a fake
// adapter, injected streams. Exit-code semantics mirror the other providers'
// table — the assertions here are that contract.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { specSync, PRESERVE_MARKER } = require('../src/cli-sync.js')
const { CONFIG_FILE } = require('../src/config.js')

const GH = { owner: 'SkitterByte', repo: 'demo', project: 7 }

function repoWithSpec({ identifier = null, config = {}, bucket = 'in-progress', phaseEmoji = '⬜' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-cli-'))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify({ github: GH, ...config }))
  const spec = path.join(dir, 'specs', bucket, 'feat-demo')
  fs.mkdirSync(spec, { recursive: true })
  const fm = identifier
    ? `---\ngithub_identifier: "${identifier}"\ngithub_url: "https://github.com/SkitterByte/demo/issues/${identifier.slice(1)}"\n---\n\n`
    : ''
  fs.writeFileSync(path.join(spec, '00-overview.md'), `${fm}# Demo\n\n## Problem\n\nBody prose.\n`)
  fs.writeFileSync(path.join(spec, '01-outbox.md'), `# Phase 1 — Outbox ${phaseEmoji}\n\n**Goal:** a durable place.\n`)
  return dir
}

class Sink {
  constructor(tty = false) {
    this.text = ''
    this.isTTY = tty
  }
  write(s) {
    this.text += s
  }
}

async function run(args, dir, { adapter, env = {}, tty = false, input } = {}) {
  const out = new Sink(tty)
  const err = new Sink()
  const code = await specSync(args, { cwd: dir, out, err, adapter, env, tty, input })
  return { code, out: out.text, err: err.text }
}

const STATUS_OPTIONS = ['Backlog', 'In Progress', 'Done', 'Cancelled']

// A fake adapter that behaves like a healthy repo with a board.
function fakeAdapter() {
  const calls = []
  let n = 100
  const issues = new Map()
  const make = (title, description, labels) => {
    const number = ++n
    const issue = {
      id: String(number),
      number,
      identifier: `#${number}`,
      url: `https://github.com/SkitterByte/demo/issues/${number}`,
      nodeId: `I_${number}`,
      title,
      description: description ?? '',
      state: null,
      open: true,
      labels: labels || [],
      comments: [],
    }
    issues.set(String(number), issue)
    return issue
  }
  const get = (ref) => issues.get(String(ref && ref.id != null ? ref.id : ref).replace(/^#/, ''))
  const adapter = {
    calls,
    issues,
    make,
    async readIssue(ref) {
      calls.push(['readIssue', String(ref)])
      const i = get(ref)
      return i ? { ...i } : null
    },
    async createIssue({ title, description, labels, type }) {
      calls.push(['createIssue', title, labels, type])
      const i = make(title, description, labels)
      return { id: i.id, identifier: i.identifier, url: i.url, nodeId: i.nodeId }
    },
    async createSubIssue(parentId, { title, description, labels }) {
      calls.push(['createSubIssue', String(parentId), title, labels])
      const i = make(title, description, labels)
      i.parent = String(parentId)
      return { id: i.id, identifier: i.identifier, url: i.url, nodeId: i.nodeId }
    },
    async updateIssue(ref, updates) {
      calls.push(['updateIssue', String(ref), updates])
      const i = get(ref)
      if (i && updates.description !== undefined) i.description = updates.description
      return {}
    },
    async setParent(ref, parentRef) {
      calls.push(['setParent', String(ref), String(parentRef)])
      const i = get(ref)
      const want = String(parentRef).replace(/^#/, '')
      if (i.parent === want) return { changed: false }
      i.parent = want
      return { changed: true }
    },
    async setStatus(issueOrRef, name) {
      calls.push(['setStatus', String(issueOrRef.id || issueOrRef), name])
      const i = get(issueOrRef)
      if (i) i.state = { name }
      return { changed: true }
    },
    async setIssueOpen(ref, { open, reason }) {
      calls.push(['setIssueOpen', String(ref), open, reason])
      const i = get(ref)
      if (i) i.open = open
      return {}
    },
    async searchIssues() {
      calls.push(['searchIssues'])
      return []
    },
    async listIssueStates() {
      return STATUS_OPTIONS.map((name, k) => ({ id: `o${k}`, name, category: null }))
    },
    async listBoardItems() {
      return [...issues.values()].map((i) => ({
        id: i.id,
        identifier: i.identifier,
        title: i.title,
        open: i.open,
        state: i.state,
        parent: i.parent ? { id: i.parent } : null,
      }))
    },
    async listIssues({ labels }) {
      return [...issues.values()]
        .filter((i) => i.open && (!labels.length || labels.every((l) => i.labels.includes(l))))
        .map((i) => ({ id: i.id, identifier: i.identifier, title: i.title, labels: i.labels, author: 'reporter' }))
    },
    async listComments(ref) {
      return (get(ref) || { comments: [] }).comments
    },
    async createComment(ref, body) {
      calls.push(['createComment', String(ref)])
      get(ref).comments.push({ id: 'c1', body })
      return { id: 'c1' }
    },
    async readViewer() {
      return { id: 'skitterbyte', login: 'skitterbyte', scopes: ['repo'] }
    },
    async listLabels() {
      return [{ name: 'spec' }]
    },
  }
  return adapter
}

function statesFile(dir, names = STATUS_OPTIONS) {
  const f = path.join(dir, 'states.json')
  fs.writeFileSync(f, JSON.stringify(names))
  return f
}

async function planFile(dir) {
  const r = await run(['plan', 'feat-demo', '--workspace-states', statesFile(dir), '--json'], dir)
  assert.strictEqual(r.code, 0, r.out)
  const f = path.join(dir, 'plan.json')
  fs.writeFileSync(f, r.out)
  return f
}

const frontmatter = (dir, bucket = 'in-progress') =>
  fs.readFileSync(path.join(dir, 'specs', bucket, 'feat-demo', '00-overview.md'), 'utf-8')

// --- opt-out and refusals -------------------------------------------------------

test('no config is an opt-out, exit 0', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-none-'))
  const r = await run(['linked'], dir)
  assert.strictEqual(r.code, 0)
  assert.match(r.out, /GitHub sync is off/)
})

test('an unknown flag refuses before anything runs', async () => {
  const r = await run(['linked', '--frobnicate'], repoWithSpec())
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /--frobnicate/)
})

test('plan refuses without validated states, and on an option the board lacks', async () => {
  const dir = repoWithSpec()
  const bare = await run(['plan', 'feat-demo'], dir)
  assert.strictEqual(bare.code, 1)
  assert.match(bare.out, /have not been validated/)
  const wrong = await run(['plan', 'feat-demo', '--workspace-states', statesFile(dir, ['Todo', 'Doing', 'Done'])], dir)
  assert.strictEqual(wrong.code, 1)
  assert.match(wrong.out, /is not a Status option on the board/)
})

// --- apply ------------------------------------------------------------------------

test('a first apply mints the spec and its phases, labelled, on the board, and stamps them', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.match(r.out, /issue created: #101/)
  assert.match(r.out, /sub-issue created: 01-outbox → #102/)
  const create = adapter.calls.find((c) => c[0] === 'createIssue')
  assert.deepStrictEqual(create.slice(2), [['spec'], null])
  const sub = adapter.calls.find((c) => c[0] === 'createSubIssue')
  assert.deepStrictEqual([sub[1], sub[3]], ['101', ['phase']])
  assert.strictEqual(adapter.issues.get('101').state.name, 'In Progress')
  assert.strictEqual(adapter.issues.get('102').state.name, 'Backlog')
  assert.ok(!adapter.calls.some((c) => c[0] === 'setIssueOpen'), 'open buckets leave an open issue alone')
  assert.match(frontmatter(dir), /github_identifier: "#101"/)
  const phase = fs.readFileSync(path.join(dir, 'specs', 'in-progress', 'feat-demo', '01-outbox.md'), 'utf-8')
  assert.match(phase, /github_issue_id: "#102"/)
})

// github.labelsByKind: a chore spec mints with its kind label beside the spec
// marker, and an unmapped kind's payload is byte-identical to before the key
// existed (spec feat-chore-kind-bug-bodies phase 6).
test('a chore spec mints with labelsByKind, an unmapped kind without', async () => {
  const choreRepo = ({ config = {} } = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-chore-'))
    fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify({ github: { ...GH, ...config } }))
    const spec = path.join(dir, 'specs', 'in-progress', 'chore-demo')
    fs.mkdirSync(spec, { recursive: true })
    fs.writeFileSync(path.join(spec, '00-overview.md'), '# Demo\n\n## Problem\n\nCI is slow.\n')
    fs.writeFileSync(path.join(spec, '01-fix.md'), '# Phase 1 — Fix ⬜\n\n**Goal:** speed it up.\n')
    return dir
  }
  const chorePlan = async (dir) => {
    const r = await run(['plan', 'chore-demo', '--workspace-states', statesFile(dir), '--json'], dir)
    assert.strictEqual(r.code, 0, r.out)
    const f = path.join(dir, 'plan.json')
    fs.writeFileSync(f, r.out)
    return f
  }

  const mapped = choreRepo({ config: { labelsByKind: { chore: 'chore' } } })
  const mappedAdapter = fakeAdapter()
  let r = await run(['apply', 'chore-demo', '--plan', await chorePlan(mapped)], mapped, { adapter: mappedAdapter })
  assert.strictEqual(r.code, 0, r.out)
  const create = mappedAdapter.calls.find((c) => c[0] === 'createIssue')
  assert.deepStrictEqual(create[2], ['spec', 'chore'])

  // STAYS-SILENT: no mapping → the labels GitHub has always been sent.
  const plain = choreRepo()
  const plainAdapter = fakeAdapter()
  r = await run(['apply', 'chore-demo', '--plan', await chorePlan(plain)], plain, { adapter: plainAdapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(plainAdapter.calls.find((c) => c[0] === 'createIssue')[2], ['spec'])
})

test('issue and incident specs mint with their labelsByKind entries', async () => {
  for (const [folder, label] of [['issue-demo', 'ops-issue'], ['incident-demo', 'incident']]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-kind-'))
    fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, CONFIG_FILE),
      JSON.stringify({ github: { ...GH, labelsByKind: { issue: 'ops-issue', incident: 'incident' } } }),
    )
    const spec = path.join(dir, 'specs', 'in-progress', folder)
    fs.mkdirSync(spec, { recursive: true })
    fs.writeFileSync(path.join(spec, '00-overview.md'), `# ${folder}\n\n## Problem\n\nSomething.\n`)
    fs.writeFileSync(path.join(spec, '01-fix.md'), '# Phase 1 — Fix ⬜\n\n**Goal:** do it.\n')
    const r0 = await run(['plan', folder, '--workspace-states', statesFile(dir), '--json'], dir)
    assert.strictEqual(r0.code, 0, r0.out)
    fs.writeFileSync(path.join(dir, 'plan.json'), r0.out)
    const adapter = fakeAdapter()
    const r = await run(['apply', folder, '--plan', path.join(dir, 'plan.json')], dir, { adapter })
    assert.strictEqual(r.code, 0, r.out)
    assert.deepStrictEqual(adapter.calls.find((c) => c[0] === 'createIssue')[2], ['spec', label], folder)
  }
})

// statesByKind: GitHub has no work item types, so the override keys on the
// SPEC's kind — an issue-kind spec completes to a different Status column
// while every other kind keeps the base map, and null sends no Status at all.
// Configs without it are pinned by every test above.
test('statesByKind routes Status per spec kind, and null sends none', async () => {
  const kindRepo = (folder, bucket, statesByKind) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-sbk-'))
    fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify({ github: { ...GH }, statesByKind }))
    const spec = path.join(dir, 'specs', bucket, folder)
    fs.mkdirSync(spec, { recursive: true })
    fs.writeFileSync(path.join(spec, '00-overview.md'), `# ${folder}\n\n## Problem\n\nSomething.\n`)
    fs.writeFileSync(path.join(spec, '01-fix.md'), '# Phase 1 — Fix ⬜\n\n**Goal:** do it.\n')
    return dir
  }
  const OPTIONS = [...STATUS_OPTIONS, 'Shipped']
  const applied = async (folder, bucket, statesByKind) => {
    const dir = kindRepo(folder, bucket, statesByKind)
    const r0 = await run(['plan', folder, '--workspace-states', statesFile(dir, OPTIONS), '--json'], dir)
    assert.strictEqual(r0.code, 0, r0.out)
    fs.writeFileSync(path.join(dir, 'plan.json'), r0.out)
    const adapter = fakeAdapter()
    const r = await run(['apply', folder, '--plan', path.join(dir, 'plan.json')], dir, { adapter })
    assert.strictEqual(r.code, 0, r.out)
    return adapter.calls.filter(([op]) => op === 'setStatus')
  }
  const overrides = { issue: { complete: 'Shipped', backlog: null } }
  // complete routes through the override for an issue-kind spec…
  const issueMoves = await applied('issue-demo', 'complete', overrides)
  assert.ok(issueMoves.some(([, id, name]) => id === '101' && name === 'Shipped'), JSON.stringify(issueMoves))
  // …while a feature spec keeps the base map untouched.
  const featMoves = await applied('feat-demo2', 'complete', overrides)
  assert.ok(featMoves.some(([, id, name]) => id === '101' && name === 'Done'), JSON.stringify(featMoves))
  // null: an issue-kind spec in backlog gets no Status write at all.
  const nullMoves = await applied('issue-demo', 'backlog', overrides)
  assert.ok(!nullMoves.some(([, id]) => id === '101'), JSON.stringify(nullMoves))
})

// GitHub has no typed related-link API, so the `Incident:` header rides in the
// generated body — `Related incident: #N` backlinks on the incident's own
// timeline — and `Severity:` maps to an opt-in label.
test('a fix spec carries the incident cross-reference and severity label', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-incident-'))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, CONFIG_FILE),
    JSON.stringify({ github: { ...GH, severityLabels: { 2: 'sev-high' } } }),
  )
  const incident = path.join(dir, 'specs', 'in-progress', 'incident-api-outage')
  fs.mkdirSync(incident, { recursive: true })
  fs.writeFileSync(
    path.join(incident, '00-overview.md'),
    '---\ngithub_identifier: "#42"\n---\n\n# Incident\n\n## Impact\n\nDown.\n',
  )
  const fix = path.join(dir, 'specs', 'in-progress', 'bug-fix-outage')
  fs.mkdirSync(fix, { recursive: true })
  fs.writeFileSync(
    path.join(fix, '00-overview.md'),
    '# Fix\n\n> **Severity:** 2 - High\n> **Incident:** incident-api-outage\n\n## Problem\n\nDown.\n',
  )
  fs.writeFileSync(path.join(fix, '01-fix.md'), '# Phase 1 — Fix ⬜\n\n**Goal:** fix it.\n')
  const r0 = await run(['plan', 'bug-fix-outage', '--workspace-states', statesFile(dir), '--json'], dir)
  assert.strictEqual(r0.code, 0, r0.out)
  fs.writeFileSync(path.join(dir, 'plan.json'), r0.out)
  const adapter = fakeAdapter()
  const r = await run(['apply', 'bug-fix-outage', '--plan', path.join(dir, 'plan.json')], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  const create = adapter.calls.find((c) => c[0] === 'createIssue')
  assert.deepStrictEqual(create[2], ['spec', 'sev-high'])
  assert.match(adapter.issues.get('101').description, /Related incident: #42$/)
})

// `comment <spec> --file <f>` posts a file onto the issue — the surface no
// later push can clobber, which is why /spec-complete posts an incident's log
// through it. Misuse exits 1; every cannot-tell exits 0 and says so.
test('comment posts the file onto the linked issue, and degrades politely', async () => {
  const dir = repoWithSpec({ identifier: '#7' })
  const logFile = path.join(dir, 'incident-log.md')
  fs.writeFileSync(logFile, '# Incident log\n\nIt was DNS.\n')
  const adapter = fakeAdapter()
  adapter.issues.set('7', { id: '7', nodeId: 'n7', identifier: '#7', description: 'x', open: true, state: { name: 'Doing' } })
  const comments = []
  adapter.createComment = async (ref, body) => { comments.push([String(ref), body]) }
  const r = await run(['comment', 'feat-demo', '--file', logFile], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.strictEqual(comments.length, 1)
  assert.match(comments[0][1], /It was DNS/)
  // Misuse: no --file is an exit 1.
  const r2 = await run(['comment', 'feat-demo'], dir, { adapter })
  assert.strictEqual(r2.code, 1)
  // Cannot-tell: an unlinked spec posts nothing and exits 0.
  const plain = repoWithSpec()
  fs.writeFileSync(path.join(plain, 'incident-log.md'), 'log\n')
  comments.length = 0
  const r3 = await run(['comment', 'feat-demo', '--file', path.join(plain, 'incident-log.md')], plain, { adapter })
  assert.strictEqual(r3.code, 0)
  assert.strictEqual(comments.length, 0)
  assert.match(r3.out, /not linked — nothing posted/)
})

// A phase's task list renders as clickable boxes on GitHub, so a tick there is
// an edit the next push replaces — reported, never refused.
async function pushedThenPhaseEdited({ tamper }) {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  if (tamper) adapter.issues.get('102').description += '\n\n- [x] ticked on GitHub'
  const phase = path.join(dir, 'specs', 'in-progress', 'feat-demo', '01-outbox.md')
  fs.writeFileSync(phase, fs.readFileSync(phase, 'utf-8').replace('a durable place', 'a durable, ordered place'))
  return run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
}

test('a phase sub-issue edited on GitHub is warned about before it is replaced', async () => {
  const r = await pushedThenPhaseEdited({ tamper: true })
  assert.strictEqual(r.code, 0, r.out)
  assert.match(r.out, /!! #102's body was edited on GitHub since the last push/)
  assert.match(r.out, /sub-issue updated: #102/)
})

test('an untouched phase sub-issue updates in silence', async () => {
  const r = await pushedThenPhaseEdited({ tamper: false })
  assert.strictEqual(r.code, 0, r.out)
  assert.doesNotMatch(r.out, /!!/)
  assert.match(r.out, /sub-issue updated: #102/)
})

// An adopted issue was filed by a person: the linking push adds the spec label
// (which `list` searches by) and keeps the reporter's own labels.
async function adoptWith(labels) {
  const dir = repoWithSpec({ identifier: '#101' })
  const adapter = fakeAdapter()
  const issue = adapter.make('Reported', 'the original report')
  issue.labels = labels
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  return adapter.calls.find((c) => c[0] === 'updateIssue' && c[1] === '101')[2]
}

test('adopting an issue adds the spec label and keeps the reporter\'s labels', async () => {
  assert.deepStrictEqual((await adoptWith(['bug'])).labels, ['bug', 'spec'])
})

test('an issue already labelled spec has its labels left alone', async () => {
  assert.ok(!('labels' in (await adoptWith(['Spec', 'bug']))))
})

test('labels that were never read are never overwritten', async () => {
  assert.ok(!('labels' in (await adoptWith(undefined))))
})

test('a complete spec is set Done on the board AND closed as completed', async () => {
  const dir = repoWithSpec({ bucket: 'complete', phaseEmoji: '✅' })
  const adapter = fakeAdapter()
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  const closes = adapter.calls.filter((c) => c[0] === 'setIssueOpen')
  assert.deepStrictEqual(closes, [
    ['setIssueOpen', '101', false, 'completed'],
    ['setIssueOpen', '102', false, 'completed'],
  ])
  assert.strictEqual(adapter.issues.get('101').state.name, 'Done')
})

test('a cancelled spec closes as not planned', async () => {
  const dir = repoWithSpec({ bucket: 'cancelled' })
  const adapter = fakeAdapter()
  await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.deepStrictEqual(
    adapter.calls.find((c) => c[0] === 'setIssueOpen' && c[1] === '101'),
    ['setIssueOpen', '101', false, 'not_planned'],
  )
})

// Pinned to `push`: this is apply's settle mechanism, and with no snapshot
// a pulled state is cannot-tell and sends nothing (sync-ownership-pull.test.js).
test('a spec moved back out of a terminal bucket reopens its issue', async () => {
  const dir = repoWithSpec({ identifier: '#101', config: { sync: { fieldOwnership: { workflowState: 'push' } } } })
  const adapter = fakeAdapter()
  const issue = adapter.make('Demo', 'old body')
  issue.open = false
  issue.state = { name: 'Done' }
  await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.ok(adapter.calls.some((c) => c[0] === 'setIssueOpen' && c[1] === '101' && c[2] === true))
  assert.strictEqual(adapter.issues.get('101').state.name, 'In Progress')
})

test('an MCP-transport apply writes nothing and names the GitHub tools', async () => {
  const dir = repoWithSpec()
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir), '--via', 'mcp'], dir)
  assert.strictEqual(r.code, 0)
  assert.match(r.out, /issue_write/)
  assert.match(r.out, /projects_write/)
})

test('a sub-issue created but not linked is named as an orphan', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  adapter.createSubIssue = async () => {
    const err = new Error('created #150 but could not link it under #101')
    err.orphan = { identifier: '#150' }
    throw err
  }
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /created but not stamped: .*#150/)
})

test('no token is a refusal naming both env vars', async () => {
  const dir = repoWithSpec()
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir), '--via', 'api'], dir, {
    env: { XDG_CONFIG_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'gh-xdg-')) },
  })
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /GITHUB_TOKEN or GH_TOKEN/)
})

// --- stamp ------------------------------------------------------------------------

test('stamp accepts #N or N, and normalises to #N', async () => {
  const dir = repoWithSpec()
  const r = await run(['stamp', 'feat-demo', '--issue', '42', '--sub', '01-outbox=43'], dir, {
    env: { XDG_CONFIG_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'gh-xdg-')) },
  })
  assert.strictEqual(r.code, 0, r.out)
  assert.match(frontmatter(dir), /github_identifier: "#42"/)
  assert.match(frontmatter(dir), /github_url: "https:\/\/github.com\/SkitterByte\/demo\/issues\/42"/)
})

test('stamp refuses a Linear-shaped key and writes nothing', async () => {
  const dir = repoWithSpec()
  const r = await run(['stamp', 'feat-demo', '--issue', 'SKS-42'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /not an issue number/)
  assert.doesNotMatch(frontmatter(dir), /github_identifier/)
})

test('stamp refuses a number GitHub positively has no issue for', async () => {
  const dir = repoWithSpec()
  const r = await run(['stamp', 'feat-demo', '--issue', '#999'], dir, { adapter: fakeAdapter() })
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /no such issue this token can see — check the number and the repo/)
})

// --- read-only commands ------------------------------------------------------------

test('states prints the bucket map with the issue state beside each row', async () => {
  const r = await run(['states'], repoWithSpec(), { adapter: fakeAdapter() })
  assert.strictEqual(r.code, 0, r.out)
  assert.match(r.out, /complete\s+-> Done\s+ok · closed \(completed\)/)
  assert.match(r.out, /backlog\s+-> Backlog\s+ok · open/)
  const json = await run(['states', '--json'], repoWithSpec(), { adapter: fakeAdapter() })
  assert.deepStrictEqual(JSON.parse(json.out), STATUS_OPTIONS)
})

test('list shows top-level open issues by default, all with --all', async () => {
  const dir = repoWithSpec({ identifier: '#101' })
  const adapter = fakeAdapter()
  adapter.make('Demo').state = { name: 'In Progress' }
  const done = adapter.make('Old')
  done.open = false
  const sub = adapter.make('Phase')
  sub.parent = '101'
  const open = await run(['list', '--json'], dir, { adapter })
  assert.deepStrictEqual(JSON.parse(open.out).map((r) => [r.identifier, r.spec]), [['#101', 'feat-demo']])
  const all = await run(['list', '--all', '--json'], dir, { adapter })
  assert.strictEqual(JSON.parse(all.out).length, 2)
})

test('intake lists unadopted issues, routes on labels, and skips spec/phase issues', async () => {
  const dir = repoWithSpec({ identifier: '#101', config: { intake: { label: '', bugLabels: ['bug'], hotfixLabels: ['prod'] } } })
  const adapter = fakeAdapter()
  adapter.make('Demo', '', ['spec'])
  adapter.make('Login broken', '', ['bug'])
  adapter.make('Prod down', '', ['bug', 'prod'])
  adapter.make('Dark mode please', '', [])
  const r = await run(['intake', '--json'], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(
    JSON.parse(r.out).map((x) => [x.identifier, x.route]),
    [
      ['#102', '/spec-bug'],
      ['#103', '/spec-hotfix'],
      ['#104', '/spec'],
    ],
  )
  const filtered = await run(['intake', 'dark', '--json'], dir, { adapter })
  assert.deepStrictEqual(JSON.parse(filtered.out).map((x) => x.identifier), ['#104'])
})

test('intake without a token degrades to one line and exit 0', async () => {
  const r = await run(['intake'], repoWithSpec(), { env: { XDG_CONFIG_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'gh-xdg-')) } })
  assert.strictEqual(r.code, 0)
  assert.match(r.out, /needs the API transport/)
})

// --- ideas -------------------------------------------------------------------------

test('idea add files a labelled issue and keeps it off the board', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  const r = await run(['idea', 'add', 'Rate-limit the review server\nIt answers the LAN.', '--json'], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  const out = JSON.parse(r.out)
  assert.strictEqual(out.identifier, '#101')
  assert.deepStrictEqual(adapter.calls.find((c) => c[0] === 'createIssue'), ['createIssue', 'Rate-limit the review server', ['idea'], undefined])
  assert.strictEqual(adapter.issues.get('101').description, 'It answers the LAN.')
  for (const forbidden of ['addToBoard', 'setStatus']) {
    assert.ok(!adapter.calls.some((c) => c[0] === forbidden), `${forbidden} was called`)
  }
})

test('idea list shows open ideas no spec has adopted, and counts them', async () => {
  const dir = repoWithSpec({ identifier: '#101' })
  const adapter = fakeAdapter()
  adapter.make('Adopted already', '', ['idea'])
  adapter.make('Dark mode', '', ['idea'])
  adapter.make('Not an idea', '', [])
  const r = await run(['idea', 'list', '--json'], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(JSON.parse(r.out).ideas.map((i) => [i.identifier, i.promote]), [['#102', '/spec #102']])
  assert.strictEqual((await run(['idea', 'list', '--count'], dir, { adapter })).out.trim(), '1')
})

test('idea drop closes the idea as not planned with the reason as a comment', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  adapter.make('Dark mode', '', ['idea'])
  const r = await run(['idea', 'drop', '#101', '--reason', 'done elsewhere'], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.strictEqual(adapter.issues.get('101').open, false)
  assert.deepStrictEqual(adapter.calls.find((c) => c[0] === 'setIssueOpen'), ['setIssueOpen', '#101', false, 'not_planned'])
  assert.match(adapter.issues.get('101').comments[0].body, /done elsewhere/)
})

test('idea drop refuses an issue that is not an idea and leaves it open', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  adapter.make('A real bug', '', ['bug'])
  const r = await run(['idea', 'drop', '#101'], dir, { adapter })
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /not an idea/)
  assert.strictEqual(adapter.issues.get('101').open, true)
})

test('idea without a token: a capture refuses with the text back, a listing exits 0', async () => {
  const env = { XDG_CONFIG_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'gh-xdg-')) }
  const add = await run(['idea', 'add', 'Keep me'], repoWithSpec(), { env })
  assert.strictEqual(add.code, 1)
  assert.match(add.out, /needs the API transport/)
  assert.match(add.out, /create_issue with label "idea"/)
  assert.match(add.out, /Keep me/)
  const count = await run(['idea', 'list', '--count', '--json'], repoWithSpec(), { env })
  assert.strictEqual(count.code, 0)
  assert.strictEqual(JSON.parse(count.out).count, null)
})

test('stays silent: intake does not list ideas', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  adapter.make('Dark mode', '', ['idea'])
  adapter.make('Filed by a user', '', [])
  const r = await run(['intake', '--json'], dir, { adapter })
  assert.deepStrictEqual(JSON.parse(r.out).map((x) => x.identifier), ['#102'])
})

// --- ref and released ---------------------------------------------------------------

function gitRepo(dir) {
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf-8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@t.t')
  git('config', 'user.name', 'T')
  git('config', 'commit.gpgsign', 'false')
  return git
}

test('ref prints the bare #N for the branch spec, and only on success', async () => {
  const dir = repoWithSpec({ identifier: '#101' })
  const git = gitRepo(dir)
  git('add', '-A')
  git('commit', '-qm', 'init')
  git('switch', '-qc', 'feat/demo')
  const r = await run(['ref'], dir)
  assert.deepStrictEqual([r.code, r.out], [0, '#101\n'])
  const unlinked = repoWithSpec()
  const r2 = await run(['ref', 'feat-demo'], unlinked)
  assert.deepStrictEqual([r2.code, r2.out], [1, ''])
  assert.match(r2.err, /omit the trailer/)
})

test('released names the spec and url behind each ref, from the stamped frontmatter', async () => {
  // In `complete/`: a release is cut after a spec lands, so that is where a
  // shipped spec lives by the time CI asks.
  const dir = repoWithSpec({ identifier: '#5', bucket: 'complete' })
  const git = gitRepo(dir)
  const commit = (file, msg) => {
    fs.writeFileSync(path.join(dir, file), msg)
    git('add', '--', file)
    git('commit', '-qm', msg)
  }
  commit('a.txt', 'feat: a\n\nRefs: #5')
  commit('b.txt', 'feat: b\n\nRefs: #6')
  const json = JSON.parse((await run(['released', 'HEAD', '--json'], dir)).out)
  assert.deepStrictEqual(json.tickets, [
    { ref: '#6', commits: 1, spec: null, url: null },
    { ref: '#5', commits: 1, spec: 'feat-demo', url: 'https://github.com/SkitterByte/demo/issues/5' },
  ])
  const human = await run(['released', 'HEAD'], dir)
  assert.match(human.out, /#5 {2}\(1 commit\(s\)\) {2}feat-demo/)
  assert.doesNotMatch(human.out, /#6 .*feat-demo/, 'an unlinked ref is never matched to a spec')
})

test('released reads #N trailers and counts an older tracker as historical', async () => {
  const dir = repoWithSpec()
  const git = gitRepo(dir)
  const commit = (file, msg) => {
    fs.writeFileSync(path.join(dir, file), msg)
    git('add', '--', file)
    git('commit', '-qm', msg)
  }
  commit('a.txt', 'feat: a\n\nRefs: #5')
  commit('b.txt', 'feat: b\n\nRefs: SKS-29')
  commit('c.txt', 'chore: c')
  commit('d.txt', 'fix: d, see #9\n\nRefs: SkitterByte/other#3')
  const r = await run(['released', 'HEAD', '--json'], dir)
  const report = JSON.parse(r.out)
  assert.deepStrictEqual(report.tickets, [{ ref: '#5', commits: 1, spec: null, url: null }])
  assert.strictEqual(report.historical, 1)
  assert.strictEqual(report.unreferenced, 2, "the cross-repo trailer is not this repo's ref")
})

// --- preserve ------------------------------------------------------------------------

test('preserve posts the original body once, and is idempotent by marker', async () => {
  const dir = repoWithSpec({ identifier: '#101' })
  const adapter = fakeAdapter()
  adapter.make('Reported', 'the reporter wrote this')
  const first = await run(['preserve', 'feat-demo'], dir, { adapter })
  assert.strictEqual(first.code, 0)
  assert.match(first.out, /preserved as a comment/)
  assert.ok(adapter.issues.get('101').comments[0].body.includes(PRESERVE_MARKER))
  const second = await run(['preserve', 'feat-demo'], dir, { adapter })
  assert.match(second.out, /already preserved/)
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'createComment').length, 1)
})

test('preserve on every cannot-tell exits 0', async () => {
  const unlinked = await run(['preserve', 'feat-demo'], repoWithSpec())
  assert.deepStrictEqual([unlinked.code, /not linked/.test(unlinked.out)], [0, true])
  const empty = repoWithSpec({ identifier: '#101' })
  const adapter = fakeAdapter()
  adapter.make('Reported', '')
  const r = await run(['preserve', 'feat-demo'], empty, { adapter })
  assert.deepStrictEqual([r.code, /no body/.test(r.out)], [0, true])
})

// --- credentials, init-config, doctor ------------------------------------------------

test('credentials refuses a token in argv', async () => {
  const r = await run(['credentials', 'set', '--key', 'ghp_x'], repoWithSpec())
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /--key is not supported, on purpose/)
})

test('credentials set --stdin stores under the owner, and status reads it back', async () => {
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-xdg-'))
  const { Readable } = require('node:stream')
  const input = Readable.from(['ghp_' + 'z'.repeat(36)])
  input.isTTY = false
  const dir = repoWithSpec()
  const set = await run(['credentials', 'set', '--stdin'], dir, { env: { XDG_CONFIG_HOME: xdg }, input })
  assert.strictEqual(set.code, 0, set.out)
  assert.match(set.out, /stored for github\.com\/skitterbyte/)
  const status = await run(['credentials', 'status'], dir, { env: { XDG_CONFIG_HOME: xdg } })
  assert.strictEqual(status.code, 0)
  assert.match(status.out, /token:\s+set/)
  assert.doesNotMatch(status.out, /ghp_/, 'the token itself is never printed, only its fingerprint')
})

test('init-config needs owner, repo and board, and writes only what was given', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-init-'))
  const missing = await run(['init-config', '--owner', 'SkitterByte'], dir)
  assert.strictEqual(missing.code, 1)
  const r = await run(['init-config', '--owner', 'SkitterByte', '--repo', 'demo', '--project', '7'], dir, { adapter: fakeAdapter() })
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, CONFIG_FILE), 'utf-8')), {
    github: { owner: 'SkitterByte', repo: 'demo', project: '7' },
    // A new config says what the ticket carries, and the default is a summary.
    mapping: { description: 'summary' },
  })
})

test('init-config --description spec writes the full-spec mode, and a bad mode refuses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-init-'))
  const base = ['init-config', '--owner', 'SkitterByte', '--repo', 'demo', '--project', '7']
  const bad = await run([...base, '--description', 'sumary'], dir, { adapter: fakeAdapter() })
  assert.strictEqual(bad.code, 1)
  assert.match(bad.out, /mapping\.description/)
  assert.ok(!fs.existsSync(path.join(dir, CONFIG_FILE)))
  const r = await run([...base, '--description', 'spec'], dir, { adapter: fakeAdapter() })
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, CONFIG_FILE), 'utf-8')).mapping, { description: 'spec' })
})

test('init-config refuses a states map the board cannot express, writing nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-init-'))
  const r = await run(['init-config', '--owner', 'o', '--repo', 'r', '--project', '7', '--state', 'complete=Shipped'], dir, {
    adapter: fakeAdapter(),
  })
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /"Shipped" is not a "Status" option on board 7/)
  assert.ok(!fs.existsSync(path.join(dir, CONFIG_FILE)))
})

test('doctor names a missing classic scope and a missing label, and stays silent on a fine-grained token', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  const env = { GITHUB_TOKEN: 'tok' }
  const r = await run(['doctor', '--check-remote', '--json'], dir, { adapter, env })
  const rows = Object.fromEntries(JSON.parse(r.out).checks.map((c) => [c.label, c]))
  assert.strictEqual(rows['Token scopes'].state, 'broken')
  assert.match(rows['Token scopes'].detail, /missing: project/)
  assert.strictEqual(rows.Labels.state, 'warn')
  adapter.readViewer = async () => ({ id: 'x', login: 'x', scopes: null })
  const fine = await run(['doctor', '--check-remote', '--json'], dir, { adapter, env })
  assert.ok(!JSON.parse(fine.out).checks.some((c) => c.label === 'Token scopes'), 'scopes unreadable is a cannot-tell')
})

test('doctor on a repo with no config reports sync off, not broken', async () => {
  const r = await run(['doctor', '--json'], fs.mkdtempSync(path.join(os.tmpdir(), 'gh-doc-')))
  const row = JSON.parse(r.out).checks[0]
  assert.strictEqual(row.state, 'missing')
})

test('release is removed: it refuses and names released --json, writing nothing', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  const r = await run(['release', 'create', 'pkg@1.0.0', '--apply'], dir, { adapter })
  assert.strictEqual(r.code, 1, 'a pipeline still calling it must not read success')
  assert.match(r.out, /release: removed/)
  assert.match(r.out, /released <range> --json/)
})

test('doctor names a leftover releases block as retired, without failing', async () => {
  const dir = repoWithSpec({ config: { releases: { deployedField: 'Deployed', series: [] } } })
  const r = await run(['doctor', '--json'], dir)
  const json = JSON.parse(r.out)
  const row = json.checks.find((c) => c.id === 'retired')
  assert.strictEqual(row.state, 'warn')
  assert.match(row.detail, /releases in .* is no longer read/)
  assert.strictEqual(json.ok, true)
})

test('STAYS SILENT: doctor on a config with no retired keys has no retired row', async () => {
  const r = await run(['doctor', '--json'], repoWithSpec())
  assert.ok(!JSON.parse(r.out).checks.some((c) => c.id === 'retired'))
})

// --- found live, on the first real board ------------------------------------------

test('a board that auto-closes on Done is not fought: no second close, no failure', async () => {
  const dir = repoWithSpec({ bucket: 'complete', phaseEmoji: '✅' })
  const adapter = fakeAdapter()
  const setStatus = adapter.setStatus
  adapter.setStatus = async (issueOrRef, name) => {
    const r = await setStatus(issueOrRef, name)
    const i = adapter.issues.get(String(issueOrRef.id || issueOrRef).replace(/^#/, ''))
    if (name === 'Done') i.open = false // the board's own workflow
    return r
  }
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.ok(!adapter.calls.some((c) => c[0] === 'setIssueOpen'), 'already closed by the board')
})

test('losing that race late is accepted once a re-read shows the issue closed', async () => {
  const dir = repoWithSpec({ bucket: 'complete', phaseEmoji: '✅' })
  const adapter = fakeAdapter()
  adapter.setIssueOpen = async (ref) => {
    adapter.issues.get(String(ref)).open = false
    throw new Error('GitHub refused the request: This issue was closed by another request.')
  }
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
})

test('a settle that fails after a create names the created issue', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  adapter.setStatus = async (issueOrRef) => {
    if (String(issueOrRef.id || issueOrRef) === '102') throw new Error('Status write refused')
    return { changed: true }
  }
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /created but not stamped: #102/)
})

// --- status: state drift ----------------------------------------------------

test('STAYS SILENT: an issue moved on the board says nothing about its state', async () => {
  // skitterspec tells the tracker about its own transitions and never reads a
  // status back, so neither a mapped nor an unmapped Status is a finding.
  const dir = repoWithSpec({ identifier: '#7' })
  await run(['record', 'feat-demo'], dir)
  const remote = path.join(dir, 'remote.json')
  for (const name of ['Done', 'Blocked']) {
    fs.writeFileSync(remote, JSON.stringify({ state: { name } }))
    const r = await run(['status', 'feat-demo', '--remote', remote], dir)
    assert.strictEqual(r.code, 0)
    assert.doesNotMatch(r.out, /the board says|the board has it in|agrees with the repo/, name)
  }
})

test('the live list hides an open item whose Status is a complete alias', async () => {
  const dir = repoWithSpec({ identifier: '#7', config: { states: { complete: ['Done', 'Released'] } } })
  const adapter = fakeAdapter()
  adapter.listBoardItems = async () => [
    { identifier: '#7', title: 'Live', open: true, state: { name: 'In Progress' } },
    { identifier: '#8', title: 'Shipped', open: true, state: { name: 'Released' } },
  ]
  const r = await run(['list'], dir, { adapter })
  assert.strictEqual(r.code, 0)
  assert.match(r.out, /#7/)
  assert.doesNotMatch(r.out, /#8/)
})

// --- list: assignee, --mine, --by ---------------------------------------------

test('list shows assignees and marks an issue with no spec', async () => {
  const dir = repoWithSpec({ identifier: '#7' })
  const adapter = fakeAdapter()
  adapter.listBoardItems = async () => [
    { identifier: '#7', title: 'Specced', open: true, state: { name: 'In Progress' }, assignees: [{ id: 'skitterbyte', name: 'Reuben Greaves' }] },
    { identifier: '#9', title: 'Raw', open: true, state: { name: 'Backlog' }, assignees: [] },
  ]
  const r = await run(['list'], dir, { adapter })
  assert.match(r.out, /#7\tIn Progress\tin-progress\tReuben Greaves\tSpecced  -> feat-demo/)
  assert.match(r.out, /#9\tBacklog\t—\tunassigned\tRaw  \(no spec\)/)
})

test('list --by searches by login and drops the spec label', async () => {
  const dir = repoWithSpec({ identifier: '#7' })
  const adapter = fakeAdapter()
  const calls = []
  adapter.listBoardItems = async (q) => {
    calls.push(q)
    return []
  }
  adapter.searchUsers = async () => ({ users: [{ id: 'priya', name: 'Priya' }] })
  const r = await run(['list', '--by', 'priya'], dir, { adapter })
  assert.strictEqual(r.code, 0)
  assert.deepStrictEqual(calls[0], { assignee: 'priya' })
  assert.match(r.out, /nothing matched for Priya/)
})

test('list --next orders the backlog by board position and caps it', async () => {
  const dir = repoWithSpec({ identifier: '#7' })
  const adapter = fakeAdapter()
  adapter.listBoardItems = async () => [
    { id: '7', identifier: '#7', title: 'Second', open: true, state: { name: 'Backlog' }, assignees: [] },
    { id: '8', identifier: '#8', title: 'First', open: true, state: { name: 'Backlog' }, assignees: [] },
    { id: '9', identifier: '#9', title: 'Busy', open: true, state: { name: 'In Progress' }, assignees: [] },
    { id: '10', identifier: '#10', title: 'Third', open: true, state: { name: 'Backlog' }, assignees: [] },
  ]
  adapter.listBoardOrder = async () => ['8', '9', '7', '10']
  const r = await run(['list', '--next', '2'], dir, { adapter })
  assert.strictEqual(r.code, 0)
  const ids = r.out.split('\n').filter((l) => /^ {2}#/.test(l)).map((l) => l.trim().split('\t')[0])
  assert.deepStrictEqual(ids, ['#8', '#7'])
  assert.match(r.out, /next 2 in board order/)
})

test('released reads merge commits but counts a trailer-less one as transport', async () => {
  const dir = repoWithSpec()
  const git = gitRepo(dir)
  const commit = (file, msg) => {
    fs.writeFileSync(path.join(dir, file), msg)
    git('add', '--', file)
    git('commit', '-qm', msg)
  }
  commit('base.txt', 'chore: init\n\nRefs: #1')
  git('switch', '-qc', 'feat/x')
  commit('x.txt', 'feat: x\n\nRefs: #2')
  git('switch', '-q', 'main')
  // The host's merge-commit style, locally: --no-ff forces the merge commit.
  git('merge', '-q', '--no-ff', '-m', 'Merged PR 7: feat x', 'feat/x')
  const report = JSON.parse((await run(['released', 'HEAD', '--json'], dir)).out)
  assert.deepStrictEqual(report.tickets.map((t) => t.ref).sort(), ['#1', '#2'],
    'the branch commits still count')
  assert.strictEqual(report.unreferenced, 0,
    'the merge commit is neither a ticket nor an unreferenced gap')
  assert.strictEqual(report.merges, 1, 'named as transport instead')
})

test('a merge commit carrying the only trailer still counts its ticket', async () => {
  // A hand merge is where a ticket's only trailer sometimes lives — the reason
  // merge commits are read rather than skipped with --no-merges.
  const dir = repoWithSpec()
  const git = gitRepo(dir)
  const commit = (file, msg) => {
    fs.writeFileSync(path.join(dir, file), msg)
    git('add', '--', file)
    git('commit', '-qm', msg)
  }
  commit('base.txt', 'chore: init\n\nRefs: #1')
  git('switch', '-qc', 'feat/x')
  commit('x.txt', 'feat: x — no trailer here')
  git('switch', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge feat x\n\nRefs: #2', 'feat/x')
  const report = JSON.parse((await run(['released', 'HEAD', '--json'], dir)).out)
  assert.deepStrictEqual(report.tickets.map((t) => t.ref).sort(), ['#1', '#2'])
  assert.strictEqual(report.merges, 0, 'a trailer-carrying merge is a ticket, not transport')
  assert.strictEqual(report.unreferenced, 1, 'the trailer-less branch commit is still the gap')
})

test('released counts every Refs: line in one squashed body', async () => {
  const dir = repoWithSpec()
  const git = gitRepo(dir)
  // The shape a squash merge leaves when the host keeps commit bodies: one
  // commit, several trailers.
  fs.writeFileSync(path.join(dir, 's.txt'), 'squash')
  git('add', '--', 's.txt')
  git('commit', '-qm', 'feat: squashed PR (#7)\n\n* feat: a\n\nRefs: #5\n\n* fix: b\n\nRefs: #6')
  const report = JSON.parse((await run(['released', 'HEAD', '--json'], dir)).out)
  assert.deepStrictEqual(report.tickets.map((t) => t.ref).sort(), ['#5', '#6'])
  assert.strictEqual(report.unreferenced, 0)
})

// --- epics (spec feat-epics, phase 5) ------------------------------------------

function epicRepo({ epicIdentifier = '#40', memberEpic = 'epic-library' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-epic-'))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify({ github: GH }))
  const epic = path.join(dir, 'specs', 'backlog', 'epic-library')
  fs.mkdirSync(epic, { recursive: true })
  const fm = epicIdentifier ? `---\ngithub_identifier: "${epicIdentifier}"\n---\n\n` : ''
  fs.writeFileSync(path.join(epic, '00-overview.md'), `${fm}# Library\n\n> **Type:** Epic\n> **Lanes:** 2\n\n## Problem\n\nWhy.\n`)
  const member = path.join(dir, 'specs', 'backlog', 'feat-gen')
  fs.mkdirSync(member, { recursive: true })
  fs.writeFileSync(
    path.join(member, '00-overview.md'),
    `# Gen\n\n> **Epic:** ${memberEpic}\n> **Waits on:** none\n\n## Problem\n\nP.\n`,
  )
  fs.writeFileSync(path.join(member, '01-x.md'), '# Phase 1 — X ⬜\n\n**Goal:** x.\n')
  return dir
}

async function applySpec(dir, spec, adapter) {
  const r0 = await run(['plan', spec, '--workspace-states', statesFile(dir), '--json'], dir)
  assert.strictEqual(r0.code, 0, r0.out)
  fs.writeFileSync(path.join(dir, 'plan.json'), r0.out)
  return run(['apply', spec, '--plan', path.join(dir, 'plan.json')], dir, { adapter })
}

test('a member is minted, then put under its epic as a sub-issue', async () => {
  const dir = epicRepo()
  const adapter = fakeAdapter()
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  const member = adapter.calls.find((c) => c[0] === 'createIssue' && c[1] === 'Gen')
  assert.ok(member)
  assert.deepStrictEqual(adapter.calls.filter((c) => c[0] === 'setParent').map((c) => c[2]), ['#40'])
  assert.match(r.out, /parent set: #\d+ under epic #40/)
  assert.match([...adapter.issues.values()].find((i) => i.title === 'Gen').description, /Epic: #40$/)
})

test('a re-push under the same epic sets nothing and says nothing about it', async () => {
  const dir = epicRepo()
  const adapter = fakeAdapter()
  await applySpec(dir, 'feat-gen', adapter)
  fs.appendFileSync(path.join(dir, 'specs', 'backlog', 'feat-gen', '00-overview.md'), '\nMore.\n')
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'setParent').length, 2, 'asked, and idempotent')
  assert.doesNotMatch(r.out, /parent set/)
})

test('an unlinked epic is named and skipped, never minted', async () => {
  const dir = epicRepo({ epicIdentifier: null })
  const adapter = fakeAdapter()
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.match(r.out, /epic epic-library is not linked yet — parent skipped/)
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'createIssue').length, 1, 'only the member was minted')
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'setParent').length, 0)
})

test('the epic pushes as an issue with no phase sub-issues', async () => {
  const dir = epicRepo({ epicIdentifier: null })
  const adapter = fakeAdapter()
  const r = await applySpec(dir, 'epic-library', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'createSubIssue').length, 0)
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'setParent').length, 0)
})

// STAYS-SILENT: a spec in no epic pushes exactly as before.
test('a spec in no epic asks for no parent', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  const r = await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'setParent').length, 0)
  assert.doesNotMatch(r.out, /epic/)
})

test('a parent link GitHub refuses is reported, and the push still succeeds', async () => {
  const dir = epicRepo()
  const adapter = fakeAdapter()
  adapter.setParent = async () => {
    throw new Error('Validation Failed: parent issue is locked')
  }
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.match(r.out, /\?\? parent #40: Validation Failed: parent issue is locked/)
  assert.match(frontmatterOf(dir, 'feat-gen'), /github_identifier: "#\d+"/, 'the member is still stamped')
})

const frontmatterOf = (dir, spec) => fs.readFileSync(path.join(dir, 'specs', 'backlog', spec, '00-overview.md'), 'utf-8')

test('list keeps an epic member under its epic row; a phase stays out', async () => {
  const dir = epicRepo()
  fs.writeFileSync(
    path.join(dir, 'specs', 'backlog', 'feat-gen', '00-overview.md'),
    '---\ngithub_identifier: "#102"\n---\n\n# Gen\n\n> **Epic:** epic-library\n',
  )
  fs.writeFileSync(
    path.join(dir, 'specs', 'backlog', 'epic-library', '00-overview.md'),
    '---\ngithub_identifier: "#101"\n---\n\n# Library\n\n> **Type:** Epic\n',
  )
  const adapter = fakeAdapter()
  adapter.make('Library').state = { name: 'Backlog' } // #101, the epic
  const member = adapter.make('Gen') // #102
  member.parent = '101'
  member.state = { name: 'Backlog' }
  const loner = adapter.make('Loner') // #103
  loner.state = { name: 'Backlog' }
  const phase = adapter.make('Phase 1') // #104, a phase of the member
  phase.parent = '102'
  const r = await run(['list'], dir, { adapter })
  assert.strictEqual(r.code, 0, r.out)
  const lines = r.out.split('\n')
  const at = (id) => lines.findIndex((l) => l.includes(`${id}\t`))
  assert.ok(at('#101') !== -1 && at('#102') === at('#101') + 1, r.out)
  assert.match(lines[at('#102')], /^ {4}#102/)
  assert.match(lines[at('#103')], /^ {2}#103/)
  assert.strictEqual(at('#104'), -1, 'a phase is not listed')
  const json = JSON.parse((await run(['list', '--json'], dir, { adapter })).out)
  assert.strictEqual(json.find((row) => row.identifier === '#102').epic, '#101')
})

// STAYS-SILENT: with no epic linked here, every sub-issue stays out, as before.
test('list with no linked epic hides sub-issues exactly as before', async () => {
  const dir = repoWithSpec({ identifier: '#101' })
  const adapter = fakeAdapter()
  adapter.make('Demo').state = { name: 'In Progress' }
  const sub = adapter.make('Child')
  sub.parent = '101'
  const r = await run(['list', '--json'], dir, { adapter })
  assert.deepStrictEqual(JSON.parse(r.out).map((row) => row.identifier), ['#101'])
})

// --- record --keep-sub-issue (spec feat-epic-migration, phase 2) -------------

test('record --keep-sub-issue holds an unfinished retire for the next push', async () => {
  const { readBase, writeBase } = require('@skitterbyte/skitterspec-sync-core')
  const { loadGithubConfig } = require('../src/config.js')
  const dir = repoWithSpec({ identifier: '#7' })
  const { config } = loadGithubConfig(dir)
  writeBase(dir, '#7', config, { subIssues: { '#40': 'h40', '#41': 'h41' } })
  const r = await run(['record', 'feat-demo', '--keep-sub-issue', '#41'], dir)
  assert.strictEqual(r.code, 0, r.out)
  const kept = Object.keys(readBase(dir, '#7', config).subIssues)
  assert.ok(kept.includes('#41'), 'the unfinished retire is remembered')
  assert.ok(!kept.includes('#40'), 'and nothing else unclaimed is')
})

// --- PR-mode completion: --hold-state / --send-held -------------------------------
// spec bug-pr-complete-snapshot-on-base. Run 1 commits the snapshot to ride the
// PR without moving the issue; run 2 moves it and must leave that file alone.

test('--hold-state leaves the issue open, --send-held closes it and rewrites nothing', async () => {
  const dir = repoWithSpec()
  const adapter = fakeAdapter()
  assert.strictEqual((await run(['apply', 'feat-demo', '--plan', await planFile(dir)], dir, { adapter })).code, 0)
  fs.mkdirSync(path.join(dir, 'specs', 'complete'), { recursive: true })
  fs.renameSync(path.join(dir, 'specs', 'in-progress', 'feat-demo'), path.join(dir, 'specs', 'complete', 'feat-demo'))
  const snapshot = path.join(dir, 'specs', '.core', 'github-base', '#101.base.json')

  const one = await run(['apply', 'feat-demo', '--plan', await planFile(dir), '--hold-state'], dir, { adapter })
  assert.strictEqual(one.code, 0, one.out)
  assert.match(one.out, /state held: #101 → complete waits for the merge/)
  assert.strictEqual(adapter.issues.get('101').state.name, 'In Progress')
  assert.strictEqual(adapter.issues.get('101').open, true)
  const committed = fs.readFileSync(snapshot, 'utf-8')

  const two = await run(['apply', 'feat-demo', '--send-held'], dir, { adapter })
  assert.strictEqual(two.code, 0, two.out)
  assert.strictEqual(adapter.issues.get('101').state.name, 'Done')
  assert.strictEqual(fs.readFileSync(snapshot, 'utf-8'), committed)
})

test('--hold-state with --send-held is refused before any write', async () => {
  const dir = repoWithSpec({ identifier: '#5' })
  const adapter = fakeAdapter()
  const r = await run(['apply', 'feat-demo', '--send-held', '--hold-state'], dir, { adapter })
  assert.strictEqual(r.code, 1)
  assert.match(r.out, /two runs, not one/)
  assert.deepStrictEqual(adapter.calls, [])
})

// --- bug-epic-parent-unseen ------------------------------------------------------
// Under `land.specDocs: "branch"` an epic's stamp lives on ITS branch, or only
// in its worktree, until that branch lands. A member pushed from its own tree
// must still find it there. Fixtures are real git repos in a temp folder.

function epicGitRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-epic-git-'))
  const dir = path.join(root, 'repo')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf-8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@t.t')
  git('config', 'user.name', 'T')
  git('config', 'maintenance.auto', 'false')
  git('config', 'gc.auto', '0')
  fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify({ github: GH }))
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
  const member = path.join(dir, 'specs', 'backlog', 'feat-gen')
  fs.mkdirSync(member, { recursive: true })
  fs.writeFileSync(path.join(member, '00-overview.md'), '# Gen\n\n> **Epic:** epic-library\n\n## Problem\n\nP.\n')
  fs.writeFileSync(path.join(member, '01-x.md'), '# Phase 1 — X ⬜\n\n**Goal:** x.\n')
  return { root, dir, git }
}

function writeEpic(tree, identifier) {
  const epic = path.join(tree, 'specs', 'backlog', 'epic-library')
  fs.mkdirSync(epic, { recursive: true })
  const fm = identifier ? `---\ngithub_identifier: "${identifier}"\n---\n\n` : ''
  fs.writeFileSync(path.join(epic, '00-overview.md'), `${fm}# Library\n\n> **Type:** Epic\n\n## Problem\n\nWhy.\n`)
}

test('a member finds its epic stamped only, uncommitted, in the epic worktree', async () => {
  const { root, dir, git } = epicGitRepo()
  const wt = path.join(root, 'epic-wt')
  git('worktree', 'add', '-q', wt, '-b', 'epic/library', 'main')
  writeEpic(wt, '#40')
  const adapter = fakeAdapter()
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(adapter.calls.filter((c) => c[0] === 'setParent').map((c) => c[2]), ['#40'])
  assert.doesNotMatch(r.out, /not linked yet/)
})

test('a member finds its epic stamped only on the epic branch, no worktree', async () => {
  const { dir, git } = epicGitRepo()
  git('switch', '-q', '-c', 'epic/library')
  writeEpic(dir, '#40')
  git('add', '--', 'specs/backlog/epic-library')
  git('commit', '-q', '-m', 'epic')
  git('switch', '-q', 'main')
  const adapter = fakeAdapter()
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(adapter.calls.filter((c) => c[0] === 'setParent').map((c) => c[2]), ['#40'])
})

test('a member linked before its epic was visible gains the parent on a later push', async () => {
  const { dir, git } = epicGitRepo()
  const adapter = fakeAdapter()
  const first = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(first.code, 0, first.out)
  assert.strictEqual(adapter.calls.filter((c) => c[0] === 'setParent').length, 0)
  // The epic is linked and committed on its own branch afterwards.
  git('switch', '-q', '-c', 'epic/library')
  writeEpic(dir, '#40')
  git('add', '--', 'specs/backlog/epic-library')
  git('commit', '-q', '-m', 'epic')
  git('switch', '-q', 'main')
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.deepStrictEqual(adapter.calls.filter((c) => c[0] === 'setParent').map((c) => c[2]), ['#40'])
  assert.match(r.out, /parent set: #\d+ under epic #40/)
})

test('an epic found nowhere says so, rather than "push the epic first"', async () => {
  const { dir } = epicGitRepo()
  const adapter = fakeAdapter()
  const r = await applySpec(dir, 'feat-gen', adapter)
  assert.strictEqual(r.code, 0, r.out)
  assert.doesNotMatch(r.out, /not linked yet/)
  assert.match(r.out, /epic epic-library not found on this branch, in a worktree or on any branch/)
})
