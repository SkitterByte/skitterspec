'use strict'

/**
 * The outward-facing surfaces must not contradict the engine.
 *
 * When tasks stopped being individual issues and started being a checklist
 * inside each sub-issue, the claim "tasks are not synced" was corrected in the
 * package assets — and left standing in the npm README and on the GitHub Pages
 * landing page, including a mapping diagram that visually labelled task
 * checkboxes "repo only". Those are the first things a prospective user reads,
 * so a correct engine described by a wrong README is still a wrong product.
 *
 * This guards the specific retired claims by phrase. It is deliberately narrow:
 * saying tasks are not individually *issues* is still true and must stay
 * sayable, so only the "stays in the repo / not synced" framing is forbidden.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')

// Everything a reader meets before they install anything.
const SURFACES = [
  'README.md',
  'docs/index.html',
  'docs/linear.html',
  'docs/jira.html',
  'docs/github.html',
  'packages/skitterspec-linear/README.md',
  'packages/skitterspec-jira/README.md',
  'packages/skitterspec-github/README.md',
  'packages/skitterspec/README.md',
  'packages/common/README.md',
  'packages/linear/assets/core/linear.config.md',
  'packages/linear/assets/core/SETUP.md',
  'packages/jira/assets/core/jira.config.md',
  'packages/jira/assets/core/SETUP.md',
  'packages/github/assets/core/github.config.md',
  'packages/github/assets/core/SETUP.md',
]

// Retired claims, as phrases a human would actually write.
const RETIRED = [
  /tasks?\s+(are|is)\s+\*{0,2}not\*{0,2}\s+synced/i,
  /tasks?\s+stay\s+in\s+the\s+(repo|phase file)/i,
  /tasks?\s+live\s+only\s+in\s+the\s+repo/i,
]

test('no shipped surface still claims tasks are not synced', () => {
  const hits = []
  for (const rel of SURFACES) {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) continue
    const lines = fs.readFileSync(abs, 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const re of RETIRED) {
        if (re.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`)
      }
    })
  }
  assert.deepStrictEqual(hits, [], `retired task-sync claim still shipped:\n${hits.join('\n')}`)
})

// The report block was an aligned key-value list inside a fenced block before it
// was a table, and the reason it changed is not a matter of taste: a fence
// renders as the same grey box as a code sample, and the first person to receive
// one read it as code and missed the row telling them what to do next. A surface
// that still shows the old form would teach that shape to every new reader.
//
// This checks the SURFACES that actually describe the block — a page mentioning
// `spec-reports.md` in passing is not claiming anything about its shape — and it
// asserts a POSITIVE signal beside the retired phrases: a surface that describes
// the block must show a `Follow-ups` row, so the guard fails if the example is
// dropped rather than passing on an absence.
const DESCRIBES_BLOCK = [
  'README.md',
  'packages/skitterspec/README.md',
  'packages/skitterspec-linear/README.md',
  'packages/common/README.md',
  'docs/index.html',
]

const RETIRED_BLOCK_SHAPE = [
  /aligned key-value list/i,
  /values start(ing)? at column/i,
  /a list, never a table/i,
]

test('no surface still describes the report block as a fenced list', () => {
  const hits = []
  let described = 0
  for (const rel of DESCRIBES_BLOCK) {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) continue
    const text = fs.readFileSync(abs, 'utf8')
    if (!/spec-reports\.md|One ending/i.test(text)) continue
    described += 1
    // Positive signal: it shows the table, rather than merely not showing the list.
    assert.match(text, /Follow-ups/, `${rel} describes the block but shows no Follow-ups row`)
    for (const re of RETIRED_BLOCK_SHAPE) {
      if (re.test(text)) hits.push(`${rel}: ${re}`)
    }
  }
  assert.ok(described > 2, `no surface describes the block — guard is vacuous (${described})`)
  assert.deepStrictEqual(hits, [], `retired report-block shape still shipped:\n${hits.join('\n')}`)
})

test('the guard would actually fire on the phrasing it retires', () => {
  // A guard that matches nothing is worse than no guard — it reads as coverage.
  const samples = [
    'Tasks are **not** synced — they stay in the repo phase files.',
    'tasks stay in the repo',
    'Tasks live only in the repo phase files.',
  ]
  for (const s of samples) {
    assert.ok(RETIRED.some((re) => re.test(s)), `should have matched: ${s}`)
  }
})

test('the guard leaves the still-true framing sayable', () => {
  // "not an issue per task" is exactly what we DO want the docs to say.
  const fine = [
    'No issue is created per task and nothing is read back.',
    "A phase's tasks are mirrored into its sub-issue description, never as issues of their own.",
    'Tasks are mirrored, not synced.',
  ]
  for (const s of fine) {
    assert.ok(!RETIRED.some((re) => re.test(s)), `false positive on: ${s}`)
  }
})

// --- the pages must not link into thin air -----------------------------------
//
// Splitting one page into two turns every in-page `#anchor` into a possible
// cross-page link, and a dead one fails silently: the browser just does nothing.
// Nothing else checks the site, so this does.

const PAGES = ['docs/index.html', 'docs/review.html', 'docs/reference.html', 'docs/linear.html', 'docs/jira.html', 'docs/github.html']

const idsOf = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
const readPage = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('every in-page anchor points at an id that exists on that page', () => {
  for (const rel of PAGES) {
    const html = readPage(rel)
    const ids = idsOf(html)
    for (const m of html.matchAll(/href="#([^"]+)"/g)) {
      assert.ok(ids.has(m[1]), `${rel} links to #${m[1]}, which is not an id on that page`)
    }
  }
})

test('every cross-page link resolves to a real file and a real anchor', () => {
  for (const rel of PAGES) {
    const html = readPage(rel)
    for (const m of html.matchAll(/href="([a-z-]+\.html)(?:#([^"]+))?"/g)) {
      const target = path.join(ROOT, 'docs', m[1])
      assert.ok(fs.existsSync(target), `${rel} links to ${m[1]}, which does not exist`)
      if (m[2]) {
        assert.ok(
          idsOf(fs.readFileSync(target, 'utf8')).has(m[2]),
          `${rel} links to ${m[1]}#${m[2]}, which is not an id on that page`,
        )
      }
    }
  }
})

// What the browser FETCHES, not every absolute URL on the page. `src=` on any
// element, and `href=` on a <link>, are requests. An <a href> is not — it is a
// destination the reader may choose, and the page loads the same with or without
// the network. The earlier form matched `href` everywhere and so forbade
// ordinary outbound links too, which is broader than the rule it was written for
// and would have been "fixed" by deleting a useful link rather than by inlining
// anything.
const FETCHES = [
  /\ssrc="(https?:\/\/[^"]+)"/g,
  /<link\b[^>]*\shref="(https?:\/\/[^"]+)"/g,
]

test('each page is self-contained — no off-origin request', () => {
  // og:image is an absolute URL by necessity (scrapers need a real raster), but
  // it is metadata, not something the page fetches. Anything the BROWSER would
  // request must be local or inline: the site has no build step and no CDN.
  for (const rel of PAGES) {
    const html = readPage(rel)
    for (const re of FETCHES) {
      for (const m of html.matchAll(re)) {
        assert.fail(`${rel} would fetch ${m[1]} — inline it or vendor it instead`)
      }
    }
  }
})

test('stays silent: an outbound link is not a fetch, but a remote asset still is', () => {
  const link = '<p>see <a href="https://example.test/x">x</a></p>'
  const asset = '<script src="https://cdn.example.test/x.js"></script>'
  const stylesheet = '<link rel="stylesheet" href="https://cdn.example.test/x.css">'
  const hits = (html) => FETCHES.flatMap((re) => [...html.matchAll(re)].map((m) => m[1]))

  assert.deepStrictEqual(hits(link), [], 'a plain link is allowed')
  assert.deepStrictEqual(hits(asset), ['https://cdn.example.test/x.js'], 'a remote script is not')
  assert.deepStrictEqual(hits(stylesheet), ['https://cdn.example.test/x.css'], 'nor a remote stylesheet')
})

test('each page carries its own canonical og:url', () => {
  const urls = PAGES.map((rel) => /og:url" content="([^"]+)"/.exec(readPage(rel))[1])
  assert.strictEqual(new Set(urls).size, urls.length, `og:url must differ per page, got ${JSON.stringify(urls)}`)
  assert.ok(urls.some((u) => u.endsWith('/linear.html')), 'the Linear page points at itself')
  assert.ok(urls.some((u) => u.endsWith('/jira.html')), 'the Jira page points at itself')
  assert.ok(urls.some((u) => u.endsWith('/github.html')), 'the GitHub page points at itself')
  assert.ok(urls.some((u) => u.endsWith('/reference.html')), 'the reference page points at itself')
  assert.ok(urls.some((u) => u.endsWith('/review.html')), 'the review page points at itself')
})

// --- the pages must not name a command that does not exist -------------------
//
// The site is the first thing anyone reads, and it is verified by nobody: a verb
// renamed in the engine leaves the page confidently instructing people to run
// something that is gone. `spec-sync doctor` was documented for a whole release
// after it had been renamed to `retarget`.

const CLI = () => fs.readFileSync(path.join(ROOT, 'packages/linear/src/cli-sync.js'), 'utf8')

// Commands on the page are syntax-highlighted, so the verb usually sits inside a
// <span>. Matching the raw HTML silently found nothing — a guard that checks
// nothing is worse than no guard, so strip the markup first.
const textOf = (rel) => readPage(rel).replace(/<[^>]+>/g, '')

test('every spec-sync verb shown on the site is a real subcommand', () => {
  const cli = CLI()
  const dispatched = new Set([
    ...[...cli.matchAll(/case '([a-z][a-z-]*)':/g)].map((m) => m[1]),
    ...[...cli.matchAll(/sub === '([a-z][a-z-]*)'/g)].map((m) => m[1]),
  ])
  assert.ok(dispatched.size > 5, `found the dispatch, got ${JSON.stringify([...dispatched])}`)

  for (const rel of PAGES) {
    // Anchored to the real invocation so prose ("the spec-sync operations") is
    // not read as a verb.
    for (const m of textOf(rel).matchAll(/skitterspec(?:-linear)? spec-sync ([a-z][a-z-]+)/g)) {
      assert.ok(dispatched.has(m[1]), `${rel} says to run \`spec-sync ${m[1]}\`, which is not dispatched`)
    }
  }
})

test('every skill named on the site is a skill that ships', () => {
  const shipped = new Set()
  for (const pkg of ['common', 'linear', 'jira', 'github']) {
    const dir = path.join(ROOT, 'packages', pkg, 'assets', 'skills')
    if (!fs.existsSync(dir)) continue
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'SKILL.md'))) shipped.add(e.name)
    }
    // A `/spec-…` in the prose is an instruction to run it, and a slash COMMAND
    // satisfies that as well as a skill does — so both lanes count as shipped.
    const cmds = path.join(ROOT, 'packages', pkg, 'assets', 'commands')
    if (!fs.existsSync(cmds)) continue
    for (const f of fs.readdirSync(cmds)) {
      if (f.endsWith('.md')) shipped.add(f.slice(0, -3))
    }
  }
  assert.ok(shipped.size > 10, `found the skills and commands, got ${shipped.size}`)

  for (const rel of PAGES) {
    // `/spec-…` anywhere in the prose is an instruction to run it — EXCEPT when
    // it is part of a file path. `.claude/rules/spec-reports.md` is a rule the
    // site now points readers at, and reading it as an invocation accused the
    // page of naming a skill that does not ship. `assets-prose.test.js` learned
    // the same lesson first; the `.md` lookahead is the same fix.
    for (const m of textOf(rel).matchAll(/\/(?:spec)(-[a-z-]+)?(?!\.md)(?=[\s.,)<]|$)/gm)) {
      const name = m[0].slice(1)
      assert.ok(shipped.has(name), `${rel} names /${name}, which ships as neither a skill nor a command`)
    }
  }
})

// --- quoted CLI output must match what the CLI would actually print ----------
//
// The guards above check that the site names real commands. They say nothing
// about the VALUES it quotes, and a sample of tool output is read as fact — so a
// stale one is a lie the reader has no way to spot. `16 skills installed` sat on
// the page through the release that moved two skills to `.claude/commands/`,
// with the whole suite green, because nothing compared the number to the tree.
//
// Counted from the ASSETS the distribution ships, not from an install: an
// installed `.claude/skills/` also holds whatever other tools put there, so it
// is not a figure the docs could ever state.

// Per DISTRIBUTION: a superset ships common's skills plus its own provider's —
// never the other provider's — so a page's quoted count is checked against the
// distribution that page documents.
function shippedCounts(provider = 'linear') {
  const kinds = { skills: new Set(), commands: new Set() }
  for (const pkg of ['common', provider]) {
    const skills = path.join(ROOT, 'packages', pkg, 'assets', 'skills')
    if (fs.existsSync(skills)) {
      for (const e of fs.readdirSync(skills, { withFileTypes: true })) {
        if (e.isDirectory() && fs.existsSync(path.join(skills, e.name, 'SKILL.md'))) {
          kinds.skills.add(e.name)
        }
      }
    }
    const cmds = path.join(ROOT, 'packages', pkg, 'assets', 'commands')
    if (fs.existsSync(cmds)) {
      for (const f of fs.readdirSync(cmds)) if (f.endsWith('.md')) kinds.commands.add(f.slice(0, -3))
    }
  }
  return { skills: kinds.skills.size, commands: kinds.commands.size }
}

test('the shipped catalogue is countable at all', () => {
  const { skills, commands } = shippedCounts()
  assert.ok(skills > 5, `found the skills, got ${skills}`)
  assert.ok(commands > 0, `found the commands, got ${commands}`)
})

test('every "N skills installed" the site quotes matches the shipped count', () => {
  let quoted = 0
  for (const rel of PAGES) {
    const provider = rel.includes('jira') ? 'jira' : rel.includes('github') ? 'github' : 'linear'
    const { skills } = shippedCounts(provider)
    for (const m of textOf(rel).matchAll(/(\d+)\s+skills installed/g)) {
      quoted++
      assert.strictEqual(
        Number(m[1]),
        skills,
        `${rel} quotes "${m[1]} skills installed"; that distribution ships ${skills}`,
      )
    }
  }
  assert.ok(quoted > 0, 'the doctor sample is still on the page — if it moved, retarget this test')
})

// --- the engines: both directions --------------------------------------------
//
// The check above catches a page naming a verb that does not exist. It cannot
// catch the reverse — an engine growing a verb nobody documented — which is the
// failure that left `spec-env` entirely absent from the site through several
// releases while every test stayed green.
//
// So each engine is checked both ways. Verbs that are deliberately internal are
// named here WITH A REASON rather than skipped wholesale: a new verb then fails
// the suite until someone decides which side it belongs on. A blanket allowance
// would have hidden exactly what this is for.

const ENGINES = {
  'spec-env': {
    source: 'packages/common/src/cli.js',
    // Anchored to the `switch (sub)` inside specEnv(), not every `case` in the
    // file — cli.js has several unrelated switches, and matching them all would
    // demand docs for verbs this engine does not have.
    verbs: (src) => {
      const start = src.indexOf('async function specEnv(')
      // Bound the slice to that function: cli.js's own top-level switch also has
      // `case 'init':`, and running past the end silently demanded docs for it.
      const open = src.indexOf('switch (sub)', start)
      const end = src.indexOf('\n}', open)
      const block = src.slice(open, end)
      return new Set([...block.matchAll(/^ {4}case '([a-z][a-z-]*)':/gm)].map((m) => m[1]))
    },
    page: 'docs/reference.html',
    undocumented: {},
  },
  'spec-sync': {
    source: 'packages/linear/src/cli-sync.js',
    // Two dispatch forms, same as the name check above uses. Whole-file here
    // rather than function-bounded: this file's only switch IS the dispatch, and
    // the result is asserted against a floor below.
    verbs: (src) =>
      new Set([
        ...[...src.matchAll(/case '([a-z][a-z-]*)':/g)].map((m) => m[1]),
        ...[...src.matchAll(/sub === '([a-z][a-z-]*)'/g)].map((m) => m[1]),
      ]),
    page: 'docs/linear.html',
    undocumented: {
      // RETIRED NAME, dispatched on purpose so `spec-sync push` says it is now
      // `spec-sync plan` instead of falling through to generic usage. It must
      // NOT appear in the command table — documenting a retired name advertises
      // it as available, which is the opposite of retiring it.
      push: 'retired in v13; dispatched only to point at `spec-sync plan`',
      stage: 'retired with the deploy ladder; dispatched only to point at `released --json`',
    },
  },
  'spec-sync (jira)': {
    source: 'packages/jira/src/cli-sync.js',
    // Two dispatch forms, like linear's: the switch, plus the two pre-config
    // subcommands dispatched with `sub ===` (init-config, doctor).
    verbs: (src) =>
      new Set([
        ...[...src.matchAll(/case '([a-z][a-z-]*)':/g)].map((m) => m[1]),
        ...[...src.matchAll(/sub === '([a-z][a-z-]*)'/g)].map((m) => m[1]),
      ]),
    page: 'docs/jira.html',
    undocumented: {
      // Both run before a config exists, so the page documents them in its
      // Set up / Check sections — deliberately outside the push-path table.
      doctor: 'documented in the Check section, not the push-path verb table',
      'init-config': 'documented in the Set up section, not the push-path verb table',
    },
  },
  'spec-sync (github)': {
    source: 'packages/github/src/cli-sync.js',
    // Same two dispatch forms as jira's.
    verbs: (src) =>
      new Set([
        ...[...src.matchAll(/case '([a-z][a-z-]*)':/g)].map((m) => m[1]),
        ...[...src.matchAll(/sub === '([a-z][a-z-]*)'/g)].map((m) => m[1]),
      ]),
    page: 'docs/github.html',
    undocumented: {
      doctor: 'documented in the Check section, not the push-path verb table',
      'init-config': 'documented in the Set up section, not the push-path verb table',
      release: 'retired; dispatched only to point at `released --json`',
    },
  },
}

test('each engine dispatch is readable, or these guards mean nothing', () => {
  for (const [name, e] of Object.entries(ENGINES)) {
    const verbs = e.verbs(fs.readFileSync(path.join(ROOT, e.source), 'utf8'))
    assert.ok(verbs.size > 5, `${name}: found the dispatch, got ${JSON.stringify([...verbs])}`)
  }
})

// Key on engine + verb, never the bare word: both engines have a `status`, and
// they do unrelated things. Matching loosely would let one satisfy the other.
test('every verb an engine dispatches is documented, or allowlisted with a reason', () => {
  for (const [name, e] of Object.entries(ENGINES)) {
    const verbs = e.verbs(fs.readFileSync(path.join(ROOT, e.source), 'utf8'))
    const cells = commandCells(e.page)
    for (const verb of verbs) {
      if (e.undocumented[verb]) {
        assert.ok(e.undocumented[verb].length > 10, `${name} ${verb}: allowlisted without a reason`)
        continue
      }
      assert.ok(
        cells.some((c) => c === `${name} ${verb}` || c.startsWith(`${name} ${verb} `)),
        `${name} dispatches \`${verb}\`, which ${e.page} never mentions — document it, ` +
          'or add it to that engine\'s `undocumented` map with a reason',
      )
    }
  }
})

// Read the table's command cells, not the running prose. Matching prose found
// `spec-env is` in "spec-env is the per-spec isolation engine" and demanded a
// verb called `is` — the same trap the spec-sync check above already documents.
const commandCells = (rel) =>
  [...readPage(rel).matchAll(/<td class="cmd">([^<]+)<\/td>/g)].map((m) =>
    m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim(),
  )

test('every engine verb the page names is one the engine dispatches', () => {
  for (const [name, e] of Object.entries(ENGINES)) {
    const verbs = e.verbs(fs.readFileSync(path.join(ROOT, e.source), 'utf8'))
    const cells = commandCells(e.page).filter((c) => c.startsWith(`${name} `))
    assert.ok(cells.length, `${e.page} has no ${name} rows — did the table move?`)
    for (const cell of cells) {
      const verb = cell.slice(name.length + 1).split(/\s/)[0]
      assert.ok(verbs.has(verb), `${e.page} documents \`${name} ${verb}\`, which is not dispatched`)
    }
  }
})

// stays-silent (.claude/rules/negative-checks.md rule 3): the guard must not fire
// on the healthy shapes — a documented verb, and one allowlisted with a reason.
test('stays silent: a documented verb and a reasoned allowlist entry both pass', () => {
  const fake = {
    demo: {
      source: 'packages/common/src/cli.js',
      verbs: () => new Set(['resolve', 'madeup']),
      page: 'docs/reference.html',
      undocumented: { madeup: 'not a real verb — fixture for this test' },
    },
  }
  for (const [name, e] of Object.entries(fake)) {
    for (const verb of e.verbs()) {
      if (e.undocumented[verb]) {
        assert.ok(e.undocumented[verb].length > 10, 'reason survives')
        continue
      }
      // `resolve` is documented on the page as `spec-env resolve`, so a lookup
      // keyed on the real engine name finds it and says nothing.
      assert.ok(textOf('docs/reference.html').includes(`spec-env ${verb}`), `${name} ${verb}`)
    }
  }
})


// ---------------------------------------------------------------------------
// A verb a HUMAN types must be reachable from the skill that routes them.
//
// The checks above prove every verb is documented on the site. They say nothing
// about whether anyone can GET to it: `spec-sync list` shipped documented,
// tested and completely unrouted, and `credentials`, `whoami`, `users` and
// `stage` had been that way for longer. Each arrived with a feature that
// documented the verb properly and never came back to the skill.
//
// The classification is not restated here. The site's "used by" column already
// says who runs each verb — `you`, a skill name, or `internal` — and the check
// above forces every dispatched verb to have a row, so there is no path to a
// verb with no classification. A verb whose column says `you` must be in the
// routing table; anything else is that skill's business.
//
// THE BLIND SPOT: this is only as good as that column. It is guarded for
// existing, never for being RIGHT — a verb a human types that is mislabelled
// `internal` is invisible here, and nothing else would catch it either.

const ROUTED_BY = {
  'spec-sync': 'packages/linear/assets/skills/spec-sync/SKILL.md',
}

// The routing table only — the `| ask | run |` rows. Deliberately not the whole
// file: `credentials` appeared in a code sample while being routed nowhere, so
// a prose match would report this exact gap as already closed. The same trap
// the `spec-env is` comment above documents.
function routingTable(rel) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8')
  const start = text.indexOf('| The user asks | Run |')
  if (start === -1) return null
  const end = text.indexOf('\n\n', start)
  return text.slice(start, end === -1 ? undefined : end)
}

// Who the site says runs this verb, as tokens: `/spec-list · you` is both.
const usedByOf = (rel, verb) => {
  const row = [...readPage(rel).matchAll(
    /<tr><td class="cmd">([^<]+)<\/td><td>[\s\S]*?<\/td><td class="folder">([^<]*)<\/td><\/tr>/g,
  )].find((m) => m[1].replace(/&lt;/g, '<').trim().split(/\s+/)[1] === verb)
  return row ? row[2].split('·').map((t) => t.trim()) : []
}

test('each routing table is readable, or the check below means nothing', () => {
  for (const [name, rel] of Object.entries(ROUTED_BY)) {
    const table = routingTable(rel)
    assert.ok(table, `${name}: found the routing table in ${rel}`)
    const rows = table.split('\n').filter((l) => l.startsWith('|'))
    assert.ok(rows.length > 8, `${name}: found the routes, got ${rows.length} row(s)`)
  }
})

test('every verb the docs say a user types is routed by its skill', () => {
  for (const [name, rel] of Object.entries(ROUTED_BY)) {
    const e = ENGINES[name]
    const table = routingTable(rel)
    for (const verb of e.verbs(fs.readFileSync(path.join(ROOT, e.source), 'utf8'))) {
      if (!usedByOf(e.page, verb).includes('you')) continue
      assert.match(
        table,
        new RegExp(`\`${verb}[ \`<|]`),
        `${e.page} says a user runs \`${name} ${verb}\`, but ${rel} never routes it — ` +
          'add a row to its routing table, or correct that row\'s "used by" column',
      )
    }
  }
})

// stays-silent (.claude/rules/negative-checks.md rule 3): the healthy shapes.
// Without these the check could pass by demanding everything, or nothing.
test('stays silent: skill-driven and internal verbs are not demanded', () => {
  const page = ENGINES['spec-sync'].page
  // `plan` is /spec-push's, `assign` is /spec-claim's, `normalize` is internal.
  // None appears in the routing table, and none may be accused of it.
  // (`plan` was named `push` before v13 — the verb, not the example, changed.)
  for (const verb of ['plan', 'assign', 'normalize']) {
    const usedBy = usedByOf(page, verb)
    assert.ok(usedBy.length, `${verb} has a used-by cell to read`)
    assert.ok(!usedBy.includes('you'), `${verb} is not user-run, so nothing demands a route`)
  }
})

test('stays silent: a verb shared between a skill and a user counts as user-run', () => {
  // `/spec-list · you` — a front-door skill does not excuse the routing table,
  // because the user can still type the verb. Reading only the first token
  // would have exempted `list`, the verb that started this.
  assert.deepStrictEqual(usedByOf(ENGINES['spec-sync'].page, 'list'), ['/spec-list', 'you'])
})

// ---------------------------------------------------------------------------
// Retired skills must not be shipped as if they were still installable.
//
// `spec-env`, `spec-env-down` and `spec-ready` were folded away in 3.0.0, but
// `spec-init` went on telling operators the system is "eight skills" and listing
// `spec-ready` among them, and the base README kept a `/spec-ready` row in its
// skill table. Both read as instructions, not history: someone following them
// looks for a skill that cannot resolve.
//
// THE BLIND SPOT: a retired name is not itself evidence of a stale claim. The
// migration guides and the READMEs' version-history sections name these skills
// *because* they were removed, which is the whole point of those documents, and
// `init.test.js` asserts the name is absent by using it. So this guards the
// SHAPE of a current-tense listing — a skill-table row whose first cell is the
// skill — never the mere appearance of the string. MIGRATION.md files are
// additionally outside SURFACES, which is why their retired-skill table rows
// (`| /spec-ready | Folded into /spec |`) are never scanned.
const RETIRED_SKILLS = ['spec-ready', 'spec-env', 'spec-env-down', 'spec-go']

// A markdown table row that presents the skill as an available one: it is the
// row's FIRST cell, optionally slash-prefixed and/or code-quoted.
const retiredSkillRow = (name) => new RegExp(`^\\|\\s*\`?/?${name}\`?\\s*\\|`, 'i')

test('no shipped surface lists a retired skill as available', () => {
  const hits = []
  for (const rel of SURFACES) {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) continue
    fs.readFileSync(abs, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const name of RETIRED_SKILLS) {
          if (retiredSkillRow(name).test(line)) {
            hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`)
          }
        }
      })
  }
  assert.deepStrictEqual(hits, [], `retired skill still listed as available:\n${hits.join('\n')}`)
})

test('the retired-skill guard would actually fire on the row it retires', () => {
  // A guard that matches nothing is worse than no guard — it reads as coverage.
  const samples = [
    '| `/spec-ready` | Confirm the spec is groomed | `Ready` | `specs/backlog/` |',
    '| /spec-env | Provision the environment | — | — |',
    '| `spec-env-down` | Tear it down | — | — |',
  ]
  for (const s of samples) {
    assert.ok(
      RETIRED_SKILLS.some((n) => retiredSkillRow(n).test(s)),
      `should have matched: ${s}`,
    )
  }
})

test('the retired-skill guard stays silent on documenting the removal', () => {
  // Healthy-but-unusual input: prose that names the retired skills precisely
  // because they are gone. This must stay sayable, or the migration guides and
  // version histories become unwritable.
  const fine = [
    '`/spec-env`, `/spec-env-down`, and `/spec-ready` skills (the `skitterspec spec-env` CLI engine stays).',
    'Grooming folded into `/spec` — `/spec-ready` is gone; go straight to `/spec-go`.',
    "assert.ok(!SKILLS.includes('spec-ready'), 'spec-ready skill removed')",
  ]
  for (const s of fine) {
    assert.ok(
      !RETIRED_SKILLS.some((n) => retiredSkillRow(n).test(s)),
      `false positive on: ${s}`,
    )
  }

  // And prove that silence is exercised against live content rather than only
  // these samples: a scanned surface really does still name a retired skill.
  const v3 = fs.readFileSync(path.join(ROOT, 'packages/skitterspec/README.md'), 'utf8')
  assert.ok(
    v3.includes('/spec-ready'),
    'expected the version history to still name the retired skill — if this ever ' +
      'stops being true, the stays-silent case above is no longer testing anything',
  )
})

// The negative guard above catches a retired name that lingers; it cannot catch
// a NEW skill the sentence forgets. So assert the positive signal instead: the
// enumeration in `spec-init` must name exactly the lifecycle skills that exist
// on disk, counted correctly. Adding or removing one now fails here with the
// doc to fix, rather than shipping a count nobody reconciles.
//
// Scoped to `packages/common/assets/skills` deliberately: that directory IS the
// lifecycle set. A provider superset composes extra SYNC skills (`spec-push`,
// `spec-status`, …) into its distribution, and this sentence does not count
// those — so counting a built dist's directory instead would make it wrong.
const NUMBER_WORDS = {
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  'twenty-one': 21, 'twenty-two': 22,
}

test('spec-init names exactly the lifecycle skills it ships', () => {
  const skillsDir = path.join(ROOT, 'packages/common/assets/skills')
  const shipped = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(skillsDir, e.name, 'SKILL.md')))
    .map((e) => e.name)
    .sort()

  const text = fs.readFileSync(path.join(skillsDir, 'spec-init/SKILL.md'), 'utf8')
  const m = text.match(/The system is \*\*([\w-]+) skills\*\*:([\s\S]*?)\n\n/)
  assert.ok(m, 'spec-init should carry a "The system is **N skills**:" enumeration')

  const [, countWord, enumeration] = m
  assert.strictEqual(
    NUMBER_WORDS[countWord.toLowerCase()],
    shipped.length,
    `spec-init says "${countWord} skills" but ${shipped.length} ship: ${shipped.join(', ')}`,
  )

  const missing = shipped.filter((name) => !enumeration.includes(`\`${name}\``))
  assert.deepStrictEqual(missing, [], `spec-init's list omits: ${missing.join(', ')}`)
})

// The everyday-loop diagram names skills WITHOUT their `spec-` prefix
// (`spec → start → next → …`), so every guard keyed on the full skill name —
// including the retired-skill one above — reads straight past it. It survived
// the /spec-go retirement sweep for exactly that reason, still telling every
// consumer's CLAUDE.md to run a command that no longer exists.
//
// Checked against the skills on disk rather than a hard-coded list, so the
// diagram cannot drift again the next time the lifecycle changes.
test('the everyday-loop diagram names steps that are real skills', () => {
  const SURFACES_WITH_LOOP = ['CLAUDE.md', 'packages/common/assets/claude-md-section.md']
  const skillsDir = path.join(ROOT, 'packages/common/assets/skills')
  const ships = new Set(fs.readdirSync(skillsDir).map((n) => `spec-${n.replace(/^spec-?/, '')}`))
  ships.add('spec') // the loop's first step is /spec itself

  let checked = 0
  for (const rel of SURFACES_WITH_LOOP) {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) continue
    const m = fs.readFileSync(abs, 'utf8').match(/\*\*`(spec(?: → [a-z-]+)+)`\*\*/)
    if (!m) continue
    checked++
    for (const step of m[1].split(' → ')) {
      // `commit` is skittership's, not ours; every other step must be a skill.
      if (step === 'commit') continue
      const name = step === 'spec' ? 'spec' : `spec-${step}`
      assert.ok(ships.has(name), `${rel} loop names "${step}", but /${name} does not ship`)
    }
  }
  assert.ok(checked > 0, 'found at least one loop diagram — otherwise this guard is vacuous')
})

// Every config key the outward surfaces name must be one the engine actually
// merges. A key copied into the marketing page and then renamed in the engine
// is the same failure as a retired claim: the first thing a reader meets, and
// wrong. This is the POSITIVE form — assert what must be present, rather than
// grepping for phrasings someone might have used.
const { DEFAULT_CONFIG } = require('../packages/common/src/env/config.js')

test('every review.<key> a shipped surface names is a key the engine merges', () => {
  const unknown = []
  for (const rel of [...SURFACES, 'packages/common/assets/core/env.config.md', 'CLAUDE.md']) {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) continue
    const text = fs.readFileSync(abs, 'utf8')
    // WHAT WOULD FOOL THIS: a bare \b lets a FILENAME in — `feat-phase-review.html`
    // ends in "review." too, and read as a config key it accuses a healthy page.
    // The lookbehind requires the word to start fresh, so a path segment or a
    // hyphenated name cannot masquerade as the config block. The lookahead
    // excludes `review.html` — the docs site's own page, a filename that starts
    // fresh in an href and is never a config key.
    for (const m of text.matchAll(/(?<![\w/-])review\.(?!html\b)([a-zA-Z][a-zA-Z0-9]*)\b/g)) {
      if (!(m[1] in DEFAULT_CONFIG.review)) unknown.push(`${rel}: review.${m[1]}`)
    }
  }
  assert.deepStrictEqual(unknown, [], `surface names a review key the engine ignores:\n${unknown.join('\n')}`)
})

test('the key the approve branch hands off with is documented where adopters read', () => {
  // `commitWith` is the one that WRITES TO GIT on someone's behalf, so it is the
  // one an adopter must be able to find and turn off without reading the source.
  assert.ok('commitWith' in DEFAULT_CONFIG.review, 'the engine has the key')
  const md = fs.readFileSync(path.join(ROOT, 'packages/common/assets/core/env.config.md'), 'utf8')
  assert.match(md, /`commitWith` names the skill/, 'the config reference explains it')
  // THERE IS NO OFF SWITCH, and the reference has to say so rather than going
  // quiet: `"none"` shipped, was removed, and a reader who met it once will
  // look for it. The absence is explained where they look.
  assert.match(md, /THERE IS NO OFF SWITCH/, 'and that there is no way to turn it off')
  assert.match(md, /`"none"` existed and was removed/, 'naming what went, so the gap is not a mystery')
  assert.doesNotMatch(md, /"none"\s+— record the verdict and commit nothing/, 'the old value is not still offered')
})

test('the guard would fire on a review key that does not exist', () => {
  // Prove it can accuse: a plausible-looking key the engine never merges.
  assert.ok(!('publish' in DEFAULT_CONFIG.review))
  const found = [...'set review.publish true'.matchAll(/(?<![\w/-])review\.([a-zA-Z][a-zA-Z0-9]*)\b/g)]
    .map((m) => m[1])
    .filter((k) => !(k in DEFAULT_CONFIG.review))
  assert.deepStrictEqual(found, ['publish'])
})

// STAYS SILENT: the healthy-but-unusual input for the check above. A page that
// quotes the engine's own output names a file ending in "-review.html", and
// that is not a config key anybody has to defend.
test('stays silent: a filename ending in review is not a config key', () => {
  const line = 'page: /repo/.spec-env/reviews/feat-phase-review.html'
  const re = /(?<![\w/-])review\.(?!html\b)([a-zA-Z][a-zA-Z0-9]*)\b/g
  assert.deepStrictEqual([...line.matchAll(re)], [], 'a path segment is not a key')
  // The site's own page is a filename too — an href starts the word fresh, so
  // only the extension lookahead keeps it out.
  assert.deepStrictEqual([...'<a href="review.html">'.matchAll(re)], [], 'the review page is not a key')
  // And the guard still reads real keys: the lookahead must not eat them.
  assert.strictEqual([...'review.required'.matchAll(re)][0][1], 'required')
})

test('no shipped surface still offers commitWith "none"', () => {
  // It shipped, and it produced a verdict that records itself and does nothing —
  // the one thing a review page must not offer. A surface still listing it as a
  // value is a reader configuring something that no longer exists.
  const hits = []
  for (const rel of [...SURFACES, 'packages/common/assets/core/env.config.md', 'CLAUDE.md']) {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) continue
    const text = fs.readFileSync(abs, 'utf8')
    if (/commitWith[\s\S]{0,400}?"none"\s*—\s*record/.test(text)) hits.push(rel)
  }
  assert.deepStrictEqual(hits, [], `still offers "none" as a commitWith value:\n${hits.join('\n')}`)
})

// --- the top-level commands --------------------------------------------------
//
// `skitterspec status` is the first top-level command added since the site was
// written, and a top-level command is exactly what nobody looks for in a verb
// table. So the two places a reader meets them are checked against the one
// dispatch: `--help` must list every command `run()` handles, and the site must
// name it, or carry a reason here for not doing so.

const TOP_LEVEL_UNDOCUMENTED = {
  update: 'documented in the package READMEs and --help; the site has no install-maintenance page',
  gating: 'opt-in; documented in spec-planning.md and --help, not yet on the site',
  host: 'feat-hub-hosted-agents is mid-build; its phase 5 documents it on hub.html and reference.html',
}

function topLevelCommands() {
  const src = fs.readFileSync(path.join(ROOT, 'packages/common/src/cli.js'), 'utf8')
  const start = src.indexOf('async function run(')
  const body = src.slice(start, src.indexOf('\n}\n', start))
  return new Set([
    ...[...body.matchAll(/cmd === '([a-z][a-z-]*)'/g)].map((m) => m[1]),
    ...[...body.matchAll(/^ {4}case '([a-z][a-z-]*)':/gm)].map((m) => m[1]),
  ])
}

test('the top-level dispatch is readable, or the checks below mean nothing', () => {
  const cmds = topLevelCommands()
  for (const c of ['init', 'spec-env', 'status']) assert.ok(cmds.has(c), `found ${JSON.stringify([...cmds])}`)
})

test('every top-level command is in --help', () => {
  const { HELP } = require(path.join(ROOT, 'packages/common/src/cli.js'))
  for (const c of topLevelCommands()) {
    assert.match(HELP, new RegExp(`^ {2}skitterspec ${c}\\b`, 'm'), `--help does not list \`skitterspec ${c}\``)
  }
})

test('every top-level command is named on the site, or allowlisted with a reason', () => {
  const pages = fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.html'))
  const site = pages.map((f) => readPage(`docs/${f}`)).join('\n')
  for (const c of topLevelCommands()) {
    if (TOP_LEVEL_UNDOCUMENTED[c]) {
      assert.ok(TOP_LEVEL_UNDOCUMENTED[c].length > 10, `${c}: allowlisted without a reason`)
      continue
    }
    assert.match(site, new RegExp(`skitterspec ${c}\\b`), `no docs page names \`skitterspec ${c}\``)
  }
})
