'use strict'

/**
 * A project's or product's three-letter code in session titles
 * (feat-product-colours, phase 1): derived, unique on this machine, pinned on
 * first use, committed where set, and never written over a `local.json` it
 * cannot read.
 */

const { test } = require('node:test')

// The code lookup reads every project Claude Code has run in on this machine.
// Point it at an empty transcripts root so no test reads, or pins against, the
// real machine.
process.env.CLAUDE_CONFIG_DIR = require('node:fs').mkdtempSync(
  require('node:path').join(require('node:os').tmpdir(), 'skitterspec-code-cfg-'),
)
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normaliseCode, sharedPrefix, deriveCandidates, pickCode, codeFor, ensureCode } = require('../src/env/code.js')
const { titleFor } = require('../src/env/title.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { run } = require('../src/cli.js')
const { makeRepo } = require('./helpers/repo.js')

const CONFIG = { registry: '.spec-env/registry.json', session: { title: true, code: null } }

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-code-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}
const local = (dir) => path.join(dir, '.spec-env', 'local.json')

async function title(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(['spec-env', 'title', ...argv, '--json'])
  } finally {
    process.stdout.write = orig
  }
  return JSON.parse(out).title
}

// ── derivation ─────────────────────────────────────────────────────────────

test('a code is derived from the name: initials, then consonants, then letters', () => {
  assert.strictEqual(deriveCandidates('ereqs')[0], 'ERQ')
  assert.strictEqual(deriveCandidates('tendering')[0], 'TND')
  assert.strictEqual(deriveCandidates('acme')[0], 'ACM')
  assert.strictEqual(deriveCandidates('skitterspec')[0], 'SKT')
  assert.strictEqual(deriveCandidates('jira-smoke')[0], 'JSM')
  assert.strictEqual(deriveCandidates('vm_bridge')[0], 'VBR')
  assert.strictEqual(deriveCandidates('one-two-three-four')[0], 'OTT')
  assert.strictEqual(deriveCandidates('  Acme ')[0], 'ACM')
  // Too short for a pair: its letters, padded.
  assert.strictEqual(deriveCandidates('ab')[0], 'ABB')
  assert.strictEqual(deriveCandidates('a')[0], 'AAA')
  const all = deriveCandidates('skitterspec')
  assert.strictEqual(new Set(all).size, all.length, 'no candidate repeats')
  assert.ok(all.every((c) => /^[A-Z]{3}$/.test(c)))
})

test('a family of names leads with the letters after the prefix they share', () => {
  const fam = ['skitterspec', 'skitterload', 'skittership', 'skitternest', 'ereqs']
  assert.strictEqual(deriveCandidates('skitterspec', fam)[0], 'SKS')
  assert.strictEqual(deriveCandidates('skitterload', fam)[0], 'SKL')
  assert.strictEqual(deriveCandidates('skitternest', fam)[0], 'SKN')
  // The family's prefix is the shortest shared one: skitter, not skitters.
  assert.strictEqual(sharedPrefix('skitterspec', fam), 7)
  // SKS taken by skitterspec, so skittership moves to the next letter after it.
  assert.strictEqual(pickCode('skittership', ['SKS', 'SKL'], fam), 'SKH')
  // A name with no family keeps the consonant rule.
  assert.strictEqual(deriveCandidates('ereqs', fam)[0], 'ERQ')
})

test('stays silent: no sibling, itself, or a prefix under three letters changes nothing', () => {
  assert.strictEqual(deriveCandidates('skitterload', [])[0], 'SKT')
  assert.strictEqual(deriveCandidates('skitterload', ['skitterload'])[0], 'SKT')
  assert.strictEqual(deriveCandidates('tendering', ['trendering'])[0], 'TND')
  assert.strictEqual(deriveCandidates('skitter', ['skitterload'])[0], 'SKT', 'nothing left after the prefix')
  assert.strictEqual(sharedPrefix('acme', ['acorn']), 0)
})

test('ensureCode reads siblings from the other projects, products by their project name', () => {
  const s = scratch()
  try {
    const others = [{ name: 'skitterspec', code: 'SKS' }, { name: 'skittership/app', code: 'APP' }]
    assert.strictEqual(ensureCode(s.dir, CONFIG, 'skitterload', () => others), 'SKL')
  } finally {
    s.cleanup()
  }
})

test('stays silent: a name with no letters has no code', () => {
  assert.deepStrictEqual(deriveCandidates('1234'), [])
  assert.deepStrictEqual(deriveCandidates(null), [])
  assert.strictEqual(pickCode('', []), null)
  assert.strictEqual(normaliseCode('ab'), null)
  assert.strictEqual(normaliseCode('a1c'), null)
  assert.strictEqual(normaliseCode(' sks '), 'SKS')
})

test('a pick skips the codes other projects hold; a full house repeats its first', () => {
  assert.strictEqual(pickCode('skittership', []), 'SKT')
  assert.strictEqual(pickCode('skittership', ['SKT']), 'SKR')
  assert.strictEqual(pickCode('skittership', ['skt', 'SKR']), 'SKS')
  assert.strictEqual(pickCode('ab', ['ABB']), 'ABB')
})

// ── committed, pinned, derived ─────────────────────────────────────────────

test('two projects that derive alike get different codes, each pinned for good', () => {
  const a = scratch()
  const b = scratch()
  try {
    const first = ensureCode(a.dir, CONFIG, 'skitterload', () => [])
    assert.strictEqual(first, 'SKT')
    const second = ensureCode(b.dir, CONFIG, 'skittership', () => [{ name: 'skitterload', code: first }])
    // The first was alone, so it took the consonant rule; the second has a
    // sibling and leads with the letter after their shared prefix.
    assert.strictEqual(second, 'SKS')
    assert.strictEqual(JSON.parse(fs.readFileSync(local(b.dir), 'utf8')).code, 'SKS')
    // Another project appearing later never moves a pinned code.
    assert.strictEqual(ensureCode(b.dir, CONFIG, 'skittership', () => [{ name: 'skitterspec', code: 'SKS' }]), 'SKS')
    assert.strictEqual(ensureCode(a.dir, CONFIG, 'skitterload', () => [{ name: 'skittership', code: 'SKS' }]), 'SKT')
  } finally {
    a.cleanup()
    b.cleanup()
  }
})

test('a committed code wins over a pinned one and pins nothing', () => {
  const s = scratch()
  try {
    fs.mkdirSync(path.dirname(local(s.dir)), { recursive: true })
    fs.writeFileSync(local(s.dir), JSON.stringify({ code: 'ZZZ', ide: 'cursor' }))
    const cfg = { ...CONFIG, session: { title: true, code: 'SKS' } }
    assert.strictEqual(ensureCode(s.dir, cfg, 'skitterspec', () => assert.fail('no lookup')), 'SKS')
    assert.strictEqual(codeFor(s.dir, cfg, 'skitterspec'), 'SKS')
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(local(s.dir), 'utf8')), { code: 'ZZZ', ide: 'cursor' })
  } finally {
    s.cleanup()
  }
})

test('pinning keeps the other keys in local.json, a retired colour included', () => {
  const s = scratch()
  try {
    fs.mkdirSync(path.dirname(local(s.dir)), { recursive: true })
    fs.writeFileSync(local(s.dir), JSON.stringify({ ide: 'cursor', colour: '🟦' }))
    assert.strictEqual(ensureCode(s.dir, CONFIG, 'acme'), 'ACM')
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(local(s.dir), 'utf8')), { ide: 'cursor', colour: '🟦', code: 'ACM' })
  } finally {
    s.cleanup()
  }
})

test('stays silent: a lookup that throws counts as none; a broken local.json is never written', () => {
  const s = scratch()
  try {
    assert.strictEqual(ensureCode(s.dir, CONFIG, 'acme', () => { throw new Error('boom') }), 'ACM')
    fs.writeFileSync(local(s.dir), '{ not json')
    assert.strictEqual(ensureCode(s.dir, CONFIG, 'tendering', () => [{ code: 'TND' }]), 'TND')
    assert.strictEqual(fs.readFileSync(local(s.dir), 'utf8'), '{ not json')
    assert.strictEqual(ensureCode(s.dir, { ...CONFIG, session: { code: false } }, 'acme'), null)
  } finally {
    s.cleanup()
  }
})

// ── config ─────────────────────────────────────────────────────────────────

test('session.code: three letters upper-cased, false off, anything else derived; colour false keeps names', () => {
  const load = (session) => {
    const repo = makeRepo({ name: 'skitterspec-code-cfg-', config: { baseBranch: 'main', session } })
    try {
      const { config, unknown } = loadEnvConfig(repo.dir)
      return { code: config.session.code, unknown }
    } finally {
      repo.cleanup()
    }
  }
  assert.strictEqual(load({ code: 'sks' }).code, 'SKS')
  assert.strictEqual(load({ code: false }).code, false)
  assert.strictEqual(load({ code: 'toolong' }).code, null)
  assert.strictEqual(load({}).code, null)
  // A project that switched squares off read names, and keeps reading them.
  assert.strictEqual(load({ colour: false }).code, false)
  assert.strictEqual(load({ colour: false, code: 'ABC' }).code, 'ABC')
  assert.strictEqual(load({ colour: true }).code, null)
  assert.deepStrictEqual(load({ colour: false }).unknown, [], 'a retired key is not reported as unknown')
  assert.deepStrictEqual(load({ code: 'ABC' }).unknown, [])
})

test('with a code, a title leads with it: spaced before an icon, separated before words', () => {
  const phases = { done: 1, total: 4 }
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, code: 'SKS' }), 'SKS 🔄 1/4 feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'feat-x', phases, code: 'SKS', finished: 'complete' }), 'SKS ✅ feat-x')
  assert.strictEqual(titleFor({ project: 'p', spec: 'bump', phases: null, code: 'SKS' }), 'SKS · bump')
  assert.strictEqual(titleFor({ project: 'p', label: 'look around', code: 'SKS' }), 'SKS · look around')
  assert.strictEqual(titleFor({ project: 'p', label: 'look around' }), 'look around · p')
})

// ── the verb, end to end ───────────────────────────────────────────────────

test('spec-env title: the derived code, a committed one, and code false', async () => {
  const derived = makeRepo({ name: 'skitterspec-code-t-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  const set = makeRepo({ name: 'skitterspec-code-t-', config: { baseBranch: 'main', project: { name: 'acme' }, session: { code: 'xyz' } } })
  const off = makeRepo({ name: 'skitterspec-code-t-', config: { baseBranch: 'main', project: { name: 'acme' }, session: { colour: false } } })
  try {
    assert.strictEqual(await title(['--dir', derived.dir, '--session', 's1', '--prompt', 'hi']), 'ACM · hi')
    assert.strictEqual(await title(['--dir', set.dir, '--session', 's1', '--prompt', 'hi']), 'XYZ · hi')
    assert.strictEqual(await title(['--dir', off.dir, '--session', 's1', '--prompt', 'hi']), 'hi · acme')
  } finally {
    derived.cleanup()
    set.cleanup()
    off.cleanup()
  }
})

function productsRepo(productsJson) {
  return makeRepo({
    name: 'skitterspec-code-prod-',
    config: { baseBranch: 'main', project: { name: 'acme' } },
    files: {
      'specs/.core/products.json': typeof productsJson === 'string' ? productsJson : JSON.stringify(productsJson),
      'specs/in-progress/feat-app/00-overview.md': '# App\n',
      'specs/in-progress/feat-app/01-one.md': '# Phase — one 🔄\n',
      'svc/specs/in-progress/feat-svc/00-overview.md': '# Svc\n',
      'svc/specs/in-progress/feat-svc/01-one.md': '# Phase — one ✅\n',
      'svc/specs/in-progress/feat-svc/02-two.md': '# Phase — two ⬜\n',
    },
  })
}

const PRODUCTS = {
  products: { app: { specsDir: 'specs', code: 'app' }, service: { specsDir: 'svc/specs', code: 'SVC' } },
  defaultProduct: 'app',
}

test('with products, a session shows its spec\'s product code; in no spec, the default\'s', async () => {
  const repo = productsRepo(PRODUCTS)
  try {
    const app = repo.addWorktree('feat-app')
    const svc = repo.addWorktree('feat-svc')
    assert.strictEqual(await title(['--dir', app, '--session', 'a', '--prompt', 'go']), 'APP 🔄 0/1 feat-app')
    assert.strictEqual(await title(['--dir', svc, '--session', 'b', '--prompt', 'go']), 'SVC 🔄 1/2 feat-svc')
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 'c', '--prompt', 'look around']), 'APP · look around')
    // A product's code is committed; nothing is pinned for it.
    assert.ok(!fs.existsSync(local(repo.dir)) || !JSON.parse(fs.readFileSync(local(repo.dir), 'utf8')).code)
  } finally {
    repo.cleanup()
  }
})

test('stays silent: a malformed products.json falls back to the project code', async () => {
  const repo = productsRepo('{ not json')
  try {
    assert.strictEqual(await title(['--dir', repo.dir, '--session', 's', '--prompt', 'hi']), 'ACM · hi')
  } finally {
    repo.cleanup()
  }
})

test('the machine-wide lookup lists another repo per product, and a derived code skips theirs', async () => {
  const other = productsRepo({
    products: { app: { specsDir: 'specs', code: 'ACM' }, service: { specsDir: 'svc/specs', code: 'SVC' } },
    defaultProduct: 'app',
  })
  const mine = makeRepo({ name: 'skitterspec-code-mine-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  const saved = process.env.CLAUDE_CONFIG_DIR
  try {
    const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-code-root-'))
    const proj = path.join(cfg, 'projects', 'other')
    fs.mkdirSync(proj, { recursive: true })
    fs.writeFileSync(path.join(proj, 's.jsonl'), JSON.stringify({ cwd: other.dir }) + '\n')
    fs.writeFileSync(path.join(other.dir, 'specs', '.core', '.skitterspec-manifest.json'), '{}')
    process.env.CLAUDE_CONFIG_DIR = cfg
    // The other repo's app product holds ACM, so this acme moves on.
    assert.strictEqual(await title(['--dir', mine.dir, '--session', 's', '--prompt', 'hi']), 'ACE · hi')
    assert.strictEqual(JSON.parse(fs.readFileSync(local(mine.dir), 'utf8')).code, 'ACE')
  } finally {
    process.env.CLAUDE_CONFIG_DIR = saved
    other.cleanup()
    mine.cleanup()
  }
})

// ── spec-env code ──────────────────────────────────────────────────────────

async function code(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(['spec-env', 'code', ...argv])
  } finally {
    process.stdout.write = orig
  }
  return out
}
const cfgText = (dir) => fs.readFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), 'utf8')

test('spec-env code sets session.code in the tree you stand in, and --unset removes it', async () => {
  const repo = makeRepo({ name: 'skitterspec-code-cmd-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  try {
    const wt = repo.addWorktree('feat-x')
    const set = JSON.parse(await code(['xyz', '--dir', wt, '--json']))
    assert.strictEqual(set.code, 'XYZ')
    assert.strictEqual(set.source, 'session.code')
    assert.strictEqual(JSON.parse(cfgText(wt)).session.code, 'XYZ')
    assert.strictEqual(JSON.parse(cfgText(repo.dir)).session, undefined, 'the primary checkout is not written')
    const text = await code(['--unset', '--dir', wt])
    assert.match(text, /removed session\.code/)
    assert.deepStrictEqual(JSON.parse(cfgText(wt)).session, {})
  } finally {
    repo.cleanup()
  }
})

test('stays silent: anything but three letters is refused and writes nothing', async () => {
  const repo = makeRepo({ name: 'skitterspec-code-cmd-', config: { baseBranch: 'main', project: { name: 'acme' } } })
  try {
    const before = cfgText(repo.dir)
    for (const bad of ['ab', 'abcd', 'a1c']) {
      process.exitCode = 0
      const out = JSON.parse(await code([bad, '--dir', repo.dir, '--json']))
      assert.strictEqual(out.ok, false, bad)
      assert.strictEqual(process.exitCode, 1)
    }
    process.exitCode = 0
    assert.strictEqual(cfgText(repo.dir), before)
  } finally {
    repo.cleanup()
  }
})

test('bare spec-env code shows the derived code, each product, and flags a shared code', async () => {
  const other = makeRepo({ name: 'skitterspec-code-oth-', config: { baseBranch: 'main', project: { name: 'beta' }, session: { code: 'SVC' } } })
  const repo = productsRepo(PRODUCTS)
  const saved = process.env.CLAUDE_CONFIG_DIR
  try {
    const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-code-root-'))
    const proj = path.join(cfg, 'projects', 'other')
    fs.mkdirSync(proj, { recursive: true })
    fs.writeFileSync(path.join(proj, 's.jsonl'), JSON.stringify({ cwd: other.dir }) + '\n')
    fs.writeFileSync(path.join(other.dir, 'specs', '.core', '.skitterspec-manifest.json'), '{}')
    process.env.CLAUDE_CONFIG_DIR = cfg
    const out = JSON.parse(await code(['--dir', repo.dir, '--json']))
    assert.strictEqual(out.code, 'ACM')
    assert.strictEqual(out.source, 'derived')
    assert.deepStrictEqual(out.products, [
      { key: 'app', code: 'APP', default: true },
      { key: 'service', code: 'SVC', default: false },
    ])
    assert.deepStrictEqual(out.others.map((o) => [o.name, o.code, o.pinned]), [['beta', 'SVC', true]])
    assert.deepStrictEqual(out.shared, ['beta'])
    const text = await code(['--dir', repo.dir])
    assert.match(text, /APP app {2}\(default\)/)
    assert.match(text, /SVC beta {3}same as this one/)
  } finally {
    process.env.CLAUDE_CONFIG_DIR = saved
    other.cleanup()
    repo.cleanup()
  }
})

test('spec-env code says when codes are off', async () => {
  const repo = makeRepo({ name: 'skitterspec-code-cmd-', config: { baseBranch: 'main', project: { name: 'acme' }, session: { code: false } } })
  try {
    const out = JSON.parse(await code(['--dir', repo.dir, '--json']))
    assert.strictEqual(out.off, true)
    assert.strictEqual(out.code, null)
    assert.match(await code(['--dir', repo.dir]), /codes are off/)
  } finally {
    repo.cleanup()
  }
})

test('setSessionCode edits the text in place and round-trips', () => {
  const { setSessionCode } = require('../src/env/projectedit.js')
  const a = '{\n  "mode": "worktree",\n  "session": {\n    "title": true\n  }\n}\n'
  const b = setSessionCode(a, 'ABC')
  assert.strictEqual(b, '{\n  "mode": "worktree",\n  "session": {\n    "title": true,\n    "code": "ABC"\n  }\n}\n')
  assert.strictEqual(setSessionCode(b, null), a)
  assert.strictEqual(setSessionCode(b, 'XYZ'), b.replace('ABC', 'XYZ'))
  assert.strictEqual(
    setSessionCode('{\n  "mode": "worktree"\n}\n', 'QRS'),
    '{\n  "mode": "worktree",\n  "session": {\n    "code": "QRS"\n  }\n}\n',
  )
  assert.strictEqual(setSessionCode('{\n  "session": {\n    "code": "AAA",\n    "title": true\n  }\n}\n', null), '{\n  "session": {\n    "title": true\n  }\n}\n')
  assert.throws(() => setSessionCode('{ "session": true }', 'ABC'), /not an object/)
  assert.throws(() => setSessionCode('[]', 'ABC'), /not a JSON object/)
})

// bug-subfolder-project-codes: a project in a SUBFOLDER of its repo keeps its
// manifest and env.config.json there, not at the git root. The lookup has to
// find it there, or its code is handed out again.
test('the machine-wide lookup finds a project that sits in a subfolder of its repo', async () => {
  const other = makeRepo({ name: 'skitterspec-code-sub-', prefix: 'Web', config: { baseBranch: 'main', project: { name: 'acme' }, session: { code: 'ACM' } } })
  const mine = makeRepo({ name: 'skitterspec-code-mine-', prefix: '', config: { baseBranch: 'main', project: { name: 'acme' } } })
  const saved = process.env.CLAUDE_CONFIG_DIR
  try {
    const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-code-root-'))
    const proj = path.join(cfg, 'projects', 'other')
    fs.mkdirSync(proj, { recursive: true })
    fs.writeFileSync(path.join(proj, 's.jsonl'), JSON.stringify({ cwd: other.dir }) + '\n')
    fs.writeFileSync(path.join(other.dir, 'specs', '.core', '.skitterspec-manifest.json'), '{}')
    process.env.CLAUDE_CONFIG_DIR = cfg
    const out = JSON.parse(await code(['--dir', mine.dir, '--json']))
    assert.deepStrictEqual(out.others.map((o) => [o.name, o.code, o.pinned]), [['acme', 'ACM', true]])
    assert.strictEqual(out.code, 'ACE', 'the subfolder project holds ACM, so this one moves on')
  } finally {
    process.env.CLAUDE_CONFIG_DIR = saved
    other.cleanup()
    mine.cleanup()
  }
})
