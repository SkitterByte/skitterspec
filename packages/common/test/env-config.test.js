'use strict'

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { loadEnvConfig, DEFAULT_CONFIG, CONFIG_FILE } = require('../src/env/config.js')

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-envcfg-'))
}

function writeEnvConfig(dir, obj) {
  const file = path.join(dir, CONFIG_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(obj), 'utf-8')
}

test('absent config → defaults with present:false (opt-out, no throw)', () => {
  const dir = tmpDir()
  const { config, present } = loadEnvConfig(dir)
  assert.strictEqual(present, false)
  assert.deepStrictEqual(config.ports, { base: 3000, perSpec: 10 })
  assert.strictEqual(config.docker, undefined)
  assert.strictEqual(config.worktree.root, '../{repo}-wt')
  assert.strictEqual(config.registry, '.spec-env/registry.json')
  assert.strictEqual(config.branch.pattern, '{type}/{slug}')
  assert.strictEqual(config.branch.identifierField, '')
  assert.strictEqual(config.baseBranch, '')
  assert.strictEqual(config.guards.refuseTeardownIfDirty, true)
})

test('hotfix.releaseBranch and hotfix.tag: defaults keep the tag-based flow', () => {
  const dir = tmpDir()
  const { hotfix } = loadEnvConfig(dir).config
  assert.strictEqual(hotfix.releaseBranch, '')
  assert.strictEqual(hotfix.tag, true)
  writeEnvConfig(dir, { hotfix: { releaseBranch: ' master ', tag: false } })
  const set = loadEnvConfig(dir).config.hotfix
  assert.strictEqual(set.releaseBranch, 'master')
  assert.strictEqual(set.tag, false)
})

test('hotfix.releaseBranch: a value that can never name a branch is dropped', () => {
  for (const bad of ['mas ter', 'a..b', 'main@{1}', 'rel*', 7]) {
    const dir = tmpDir()
    writeEnvConfig(dir, { hotfix: { releaseBranch: bad } })
    assert.strictEqual(loadEnvConfig(dir).config.hotfix.releaseBranch, '')
  }
})

test('baseBranch defaults to empty and accepts an override', () => {
  const dir = tmpDir()
  assert.strictEqual(loadEnvConfig(dir).config.baseBranch, '')
  writeEnvConfig(dir, { baseBranch: 'develop' })
  assert.strictEqual(loadEnvConfig(dir).config.baseBranch, 'develop')
})

test('baseBranchPattern defaults to empty and accepts a glob', () => {
  const dir = tmpDir()
  assert.strictEqual(loadEnvConfig(dir).config.baseBranchPattern, '')
  writeEnvConfig(dir, { baseBranchPattern: ' 20??/Q? ' })
  assert.strictEqual(loadEnvConfig(dir).config.baseBranchPattern, '20??/Q?')
})

test('baseBranchPattern: whitespace or .. inside is dropped, never thrown on', () => {
  for (const bad of ['20?? /Q?', 'rc/..', '../main', 42]) {
    const dir = tmpDir()
    writeEnvConfig(dir, { baseBranchPattern: bad })
    assert.strictEqual(loadEnvConfig(dir).config.baseBranchPattern, '')
  }
})

test('baseBranchFallback defaults to empty, trims, and drops what cannot be a branch', () => {
  const dir = tmpDir()
  assert.strictEqual(loadEnvConfig(dir).config.baseBranchFallback, '')
  writeEnvConfig(dir, { baseBranchFallback: ' test ' })
  assert.strictEqual(loadEnvConfig(dir).config.baseBranchFallback, 'test')
  for (const bad of ['re lease', 'rc/..', 42]) {
    const d = tmpDir()
    writeEnvConfig(d, { baseBranchFallback: bad })
    assert.strictEqual(loadEnvConfig(d).config.baseBranchFallback, '')
  }
})

test('present config → present:true and merged over defaults', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    ports: { base: 4000 },
    branch: { pattern: '{identifier}-{slug}', identifierField: 'tracker_id' },
  })
  const { config, present } = loadEnvConfig(dir)
  assert.strictEqual(present, true)
  // overridden
  assert.strictEqual(config.ports.base, 4000)
  assert.strictEqual(config.branch.pattern, '{identifier}-{slug}')
  assert.strictEqual(config.branch.identifierField, 'tracker_id')
  // untouched defaults
  assert.strictEqual(config.ports.perSpec, 10)
})

// --- docker: retired with per-spec Docker stacks (feat-drop-docker-stacks) ---

test('a leftover docker block is ignored, with one deprecation notice', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { docker: { enabled: true, composeFile: 'x.yml', backupCommand: 'pg_dump' } })
  const { config, unknown, deprecated } = loadEnvConfig(dir)
  assert.strictEqual(config.docker, undefined)
  assert.deepStrictEqual(unknown, [], 'never reported as an unknown key')
  assert.strictEqual(deprecated.length, 1)
  assert.strictEqual(deprecated[0].key, 'docker')
  assert.match(deprecated[0].note, /Docker stacks were removed/)
})

test('docker.portBase/portsPerSpec still set the port block when ports is unset', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { docker: { portBase: 4100, portsPerSpec: 20 } })
  assert.deepStrictEqual(loadEnvConfig(dir).config.ports, { base: 4100, perSpec: 20 })
})

test('ports wins over the old docker port keys when both are set', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { docker: { portBase: 4100 }, ports: { base: 5000 } })
  assert.strictEqual(loadEnvConfig(dir).config.ports.base, 5000)
})

test('STAYS SILENT: a config with no docker key carries no deprecation', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { ports: { base: 4000 } })
  assert.deepStrictEqual(loadEnvConfig(dir).deprecated, [])
  assert.deepStrictEqual(loadEnvConfig(tmpDir()).deprecated, [], 'nor does an absent config')
})


test('nested guards merge field-by-field', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { guards: { refuseTeardownIfUnpushed: false } })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.guards.refuseTeardownIfUnpushed, false)
  assert.strictEqual(config.guards.refuseTeardownIfDirty, true)
})

// feat-pr-mode-verbs: guards.mainIsLandingZone was renamed with no alias. The
// old key is not read (so the guard stays on), and the report names the new one.
test('guards.mainIsLandingZone is reported unknown and names its rename', () => {
  const { collectUnknownKeys, RENAMED_KEYS } = require('../src/env/config.js')
  assert.deepStrictEqual(collectUnknownKeys({ guards: { mainIsLandingZone: true } }), ['guards.mainIsLandingZone'])
  assert.strictEqual(RENAMED_KEYS['guards.mainIsLandingZone'], 'guards.baseIsLandingZone')
  const dir = tmpDir()
  writeEnvConfig(dir, { guards: { mainIsLandingZone: false } })
  assert.strictEqual(loadEnvConfig(dir).config.guards.baseIsLandingZone, true, 'the old key is not read: the guard stays on')
})

test('STAYS SILENT: guards.baseIsLandingZone is a known key', () => {
  const { collectUnknownKeys } = require('../src/env/config.js')
  assert.deepStrictEqual(collectUnknownKeys({ guards: { baseIsLandingZone: true } }), [])
  const dir = tmpDir()
  writeEnvConfig(dir, { guards: { baseIsLandingZone: false } })
  assert.strictEqual(loadEnvConfig(dir).config.guards.baseIsLandingZone, false)
})

test('ignores unknown keys for forward-compat', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { wibble: true, ports: { unknown: 'x', base: 5000 } })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.ports.base, 5000)
  assert.strictEqual(config.wibble, undefined)
  assert.strictEqual(config.ports.unknown, undefined)
})

test('wrong-typed values are ignored (keep the default)', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { ports: { base: 'nope' }, live: { host: 7 } })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.ports.base, 3000)
  assert.strictEqual(config.live.host, '127.0.0.1')
})

test('throws a clear error on malformed JSON', () => {
  const dir = tmpDir()
  const file = path.join(dir, CONFIG_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{ not valid json', 'utf-8')
  assert.throws(() => loadEnvConfig(dir), /Invalid .*env\.config\.json/)
})

test('dev defaults to an empty array', () => {
  const dir = tmpDir()
  assert.deepStrictEqual(loadEnvConfig(dir).config.dev, [])
})

test('setup defaults to an empty array (absent → opt-out)', () => {
  const dir = tmpDir()
  assert.deepStrictEqual(loadEnvConfig(dir).config.setup, [])
})

test('setup keeps trimmed non-empty strings, dropping blanks/non-strings', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    setup: ['  pnpm install  ', '', '   ', 42, null, { cmd: 'x' }, 'pnpm build'],
  })
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.setup, ['pnpm install', 'pnpm build'])
})

test('setup of the wrong type is ignored (keeps the default [])', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { setup: 'pnpm install' })
  assert.deepStrictEqual(loadEnvConfig(dir).config.setup, [])
})

test('seedFiles defaults to symlink mode with an empty file list', () => {
  const dir = tmpDir()
  assert.deepStrictEqual(loadEnvConfig(dir).config.seedFiles, { mode: 'symlink', files: [] })
})

test('seedFiles object form: mode + trimmed file list', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    seedFiles: { mode: 'copy', files: ['  .env  ', '', 42, '.local-secrets.jsonc'] },
  })
  assert.deepStrictEqual(loadEnvConfig(dir).config.seedFiles, {
    mode: 'copy',
    files: ['.env', '.local-secrets.jsonc'],
  })
})

test('seedFiles array shorthand defaults to symlink mode', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { seedFiles: ['.env', '.env.local'] })
  assert.deepStrictEqual(loadEnvConfig(dir).config.seedFiles, {
    mode: 'symlink',
    files: ['.env', '.env.local'],
  })
})

test('seedFiles: an unknown mode falls back to symlink', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { seedFiles: { mode: 'hardlink', files: ['.env'] } })
  assert.strictEqual(loadEnvConfig(dir).config.seedFiles.mode, 'symlink')
})

test('seedFiles: object with no files → empty list, kept mode', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { seedFiles: { mode: 'copy' } })
  assert.deepStrictEqual(loadEnvConfig(dir).config.seedFiles, { mode: 'copy', files: [] })
})

test('dev entries normalise; required fields kept, optionals passed through', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    dev: [
      {
        name: '  api ',
        command: ' pnpm --filter api dev ',
        portVar: 'API_PORT',
        health: ' http://localhost:{API_PORT}/health ',
        frontPort: 8080,
      },
      { name: 'ui', command: 'pnpm --filter ui dev', portVar: 'PORT' },
    ],
  })
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.dev, [
    {
      name: 'api',
      command: 'pnpm --filter api dev',
      portVar: 'API_PORT',
      health: 'http://localhost:{API_PORT}/health',
      frontPort: 8080,
      reload: 'hot',
    },
    { name: 'ui', command: 'pnpm --filter ui dev', portVar: 'PORT', reload: 'hot' },
  ])
})

test('dev reload accepts "restart" and falls back to "hot" on anything else', () => {
  const dir = tmpDir()
  const entry = (name, reload) => ({ name, command: 'run', portVar: 'PORT', reload })
  writeEnvConfig(dir, {
    dev: [entry('vs', 'restart'), entry('ui', 'hot'), entry('typo', 'Restart'), entry('num', 1)],
  })
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(
    config.dev.map((d) => [d.name, d.reload]),
    [
      ['vs', 'restart'],
      ['ui', 'hot'],
      ['typo', 'hot'],
      ['num', 'hot'],
    ],
  )
})

test('dev drops malformed entries (missing required fields / wrong types)', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    dev: [
      { name: 'ok', command: 'run', portVar: 'PORT' },
      { name: 'no-command', portVar: 'PORT' },
      { command: 'orphan', portVar: 'PORT' },
      { name: 'bad-front', command: 'run', portVar: 'PORT', frontPort: 'nope' },
      'not-an-object',
    ],
  })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.dev.length, 2)
  assert.strictEqual(config.dev[0].name, 'ok')
  // frontPort of wrong type is simply omitted, entry otherwise kept
  assert.strictEqual(config.dev[1].name, 'bad-front')
  assert.ok(!('frontPort' in config.dev[1]))
})

test('live.host defaults to loopback and is read from live.host', () => {
  const dir = tmpDir()
  assert.strictEqual(loadEnvConfig(dir).config.live.host, '127.0.0.1')
  writeEnvConfig(dir, { live: { host: '0.0.0.0' } })
  assert.strictEqual(loadEnvConfig(dir).config.live.host, '0.0.0.0')
})

test('the retired proxy block is ignored with a notice; proxy.host falls back to live.host', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { proxy: { enabled: false, host: '192.168.1.5' } })
  const loaded = loadEnvConfig(dir)
  assert.strictEqual(loaded.config.proxy, undefined, 'no proxy block on the config')
  assert.strictEqual(loaded.config.live.host, '192.168.1.5')
  assert.deepStrictEqual(loaded.deprecated.map((d) => d.key), ['proxy'])
  assert.match(loaded.deprecated[0].note, /proxy\.host is read as live\.host/)
  assert.deepStrictEqual(loaded.unknown, [], 'never reported as unknown')
  // live.host wins when both are set.
  writeEnvConfig(dir, { proxy: { host: '192.168.1.5' }, live: { host: '10.0.0.2' } })
  assert.strictEqual(loadEnvConfig(dir).config.live.host, '10.0.0.2')
})

// Stays silent: the config every project has — no proxy key — raises nothing.
test('stays silent: a config with no proxy key prints no notice', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { ports: { base: 4000 } })
  const loaded = loadEnvConfig(dir)
  assert.deepStrictEqual(loaded.deprecated, [])
  assert.deepStrictEqual(loaded.unknown, [])
})

test('DEFAULT_CONFIG is exported and frozen', () => {
  assert.ok(Object.isFrozen(DEFAULT_CONFIG))
  assert.ok(Object.isFrozen(DEFAULT_CONFIG.ports))
})

test('merging does not mutate DEFAULT_CONFIG', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { ports: { base: 9000 } })
  loadEnvConfig(dir)
  assert.strictEqual(DEFAULT_CONFIG.ports.base, 3000)
})

test('live.migrations defaults to [] and normalizes a parsed glob list', () => {
  const dir = tmpDir()
  const { config: def } = loadEnvConfig(dir)
  assert.deepStrictEqual(def.live.migrations, [])
  assert.deepStrictEqual(DEFAULT_CONFIG.live.migrations, [])

  writeEnvConfig(dir, { live: { migrations: ['**/migrations/**', '  ', 'prisma/**'] } })
  const { config } = loadEnvConfig(dir)
  // trimmed, non-empty strings only (lenient, like the other list fields)
  assert.deepStrictEqual(config.live.migrations, ['**/migrations/**', 'prisma/**'])
})

test('hotfix block defaults to patch/main/none, built-in release', () => {
  const dir = tmpDir()
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.hotfix, {
    bump: 'patch',
    cherryPickMain: true,
    targets: [],
    releaseWith: '',
    releaseBranch: '',
    tag: true,
  })
  assert.deepStrictEqual(DEFAULT_CONFIG.hotfix.targets, [])
})

test('hotfix block merges bump/cherryPickMain and normalizes targets', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    hotfix: { cherryPickMain: false, targets: ['v30.2.1', '  ', 'v29.0.0'] },
  })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.hotfix.cherryPickMain, false)
  assert.strictEqual(config.hotfix.bump, 'patch') // untouched default
  assert.deepStrictEqual(config.hotfix.targets, ['v30.2.1', 'v29.0.0'])
})

test('hotfix.releaseWith is read as a string, and a non-string is ignored', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { hotfix: { releaseWith: 'node scripts/release-hotfix.cjs --json' } })
  assert.strictEqual(loadEnvConfig(dir).config.hotfix.releaseWith, 'node scripts/release-hotfix.cjs --json')
  writeEnvConfig(dir, { hotfix: { releaseWith: true } })
  assert.strictEqual(loadEnvConfig(dir).config.hotfix.releaseWith, '')
})

test('teardown block defaults to prompt', () => {
  const dir = tmpDir()
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.teardown, { deleteRemoteBranch: 'prompt' })
  assert.strictEqual(DEFAULT_CONFIG.teardown.deleteRemoteBranch, 'prompt')
})

test('teardown accepts the three policies', () => {
  for (const policy of ['prompt', 'never', 'always']) {
    const dir = tmpDir()
    writeEnvConfig(dir, { teardown: { deleteRemoteBranch: policy } })
    assert.strictEqual(loadEnvConfig(dir).config.teardown.deleteRemoteBranch, policy)
  }
})

test('an unrecognised teardown policy falls back to prompt, not to a stronger one', () => {
  // A typo must never resolve to "always" — that is the one value that deletes a
  // remote branch without anyone being asked.
  for (const bogus of ['Always', 'yes', true, '', null, 'ALWAYS']) {
    const dir = tmpDir()
    writeEnvConfig(dir, { teardown: { deleteRemoteBranch: bogus } })
    assert.strictEqual(loadEnvConfig(dir).config.teardown.deleteRemoteBranch, 'prompt')
  }
})

// --- `mode`: where a spec's branch gets built --------------------------------

test('mode defaults to worktree, so an installed repo does not change on upgrade', () => {
  const dir = tmpDir()
  assert.strictEqual(loadEnvConfig(dir).config.mode, 'worktree')
  writeEnvConfig(dir, {})
  assert.strictEqual(loadEnvConfig(dir).config.mode, 'worktree')
  assert.strictEqual(DEFAULT_CONFIG.mode, 'worktree')
})

test('mode accepts the two real values', () => {
  for (const mode of ['worktree', 'checkout']) {
    const dir = tmpDir()
    writeEnvConfig(dir, { mode })
    assert.strictEqual(loadEnvConfig(dir).config.mode, mode)
  }
})

test('an unrecognised mode falls back to worktree, never to checkout', () => {
  // Same policy as `teardown.deleteRemoteBranch` above, and the fallback
  // DIRECTION is the point rather than the fallback itself: "worktree" is the
  // conservative value. A typo costs an extra terminal session; the opposite
  // default would put a spec's commits in the primary checkout without anyone
  // having chosen that.
  for (const bad of ['Checkout', 'CHECKOUT', 'in-place', 'primary', '', 42, null, {}, []]) {
    const dir = tmpDir()
    writeEnvConfig(dir, { mode: bad })
    assert.strictEqual(
      loadEnvConfig(dir).config.mode,
      'worktree',
      `mode ${JSON.stringify(bad)} should fall back to worktree`,
    )
  }
})

test('mode is independent of seedFiles.mode, which shares only the name', () => {
  // The two are unrelated enums at different levels. Setting one must not move
  // the other — a real risk given both are called "mode".
  const dir = tmpDir()
  writeEnvConfig(dir, { mode: 'checkout', seedFiles: { mode: 'copy', files: ['.env'] } })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.mode, 'checkout')
  assert.strictEqual(config.seedFiles.mode, 'copy')

  const other = tmpDir()
  writeEnvConfig(other, { seedFiles: { mode: 'copy', files: ['.env'] } })
  assert.strictEqual(loadEnvConfig(other).config.mode, 'worktree', 'seedFiles.mode did not leak upward')
})

test('the shipped example config carries mode at its default', () => {
  // The template is what an adopting repo actually gets, so the key has to be
  // visible there — a config key nobody can see is a key nobody sets.
  const example = path.join(
    __dirname, '..', 'assets', 'core', 'env.config.json.example',
  )
  const parsed = JSON.parse(fs.readFileSync(example, 'utf-8'))
  assert.strictEqual(parsed.mode, 'worktree')
})

test('spec.companionPaths defaults to none, so a spec owns only its own folder', () => {
  const dir = tmpDir()
  assert.deepStrictEqual(loadEnvConfig(dir).config.spec.companionPaths, [])
  writeEnvConfig(dir, { worktree: { root: '../wt' } })
  assert.deepStrictEqual(loadEnvConfig(dir).config.spec.companionPaths, [])
})

test('spec.companionPaths keeps trimmed strings and drops the rest', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    spec: { companionPaths: ['  specs/.core/x/{identifier}.json  ', '', 7, null, 'a/b'] },
  })
  assert.deepStrictEqual(loadEnvConfig(dir).config.spec.companionPaths, [
    'specs/.core/x/{identifier}.json',
    'a/b',
  ])
})

test('a non-array spec.companionPaths is ignored, not fatal', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { spec: { companionPaths: 'specs/.core/x.json' } })
  assert.deepStrictEqual(loadEnvConfig(dir).config.spec.companionPaths, [])
})

test('afterLand defaults to an empty array (absent → opt-out)', () => {
  const dir = tmpDir()
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [])
})

test('afterLand keeps trimmed non-empty strings as always-run entries, dropping blanks/junk', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    afterLand: ['  pnpm db:data-migration  ', '', 7, null, { cmd: 'x' }, 'pnpm build'],
  })
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.afterLand, [
    { run: 'pnpm db:data-migration', when: null },
    { run: 'pnpm build', when: null },
  ])
})

test('afterLand keeps { run, when } entries, coercing a string when to a list', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    afterLand: [
      { run: ' pnpm run db:generate ', when: 'prisma/schema.prisma' },
      { run: 'pnpm install --frozen-lockfile', when: ['pnpm-lock.yaml', ' **/package.json ', ''] },
      { run: 'pnpm build' },
    ],
  })
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [
    { run: 'pnpm run db:generate', when: ['prisma/schema.prisma'] },
    { run: 'pnpm install --frozen-lockfile', when: ['pnpm-lock.yaml', '**/package.json'] },
    { run: 'pnpm build', when: null },
  ])
})

test('afterLand drops an entry whose when is unusable, never widening it to always-run', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    afterLand: [
      { run: 'a', when: [] },
      { run: 'b', when: [7, ''] },
      { run: 'c', when: 7 },
      { run: '  ', when: ['x'] },
      'kept',
    ],
  })
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [{ run: 'kept', when: null }])
})

test('setup accepts { run, when }: setup stays strings, triggered entries become setupTriggers', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    setup: [
      { run: 'pnpm install --frozen-lockfile', when: ['pnpm-lock.yaml'] },
      'pnpm build',
      { run: 'pnpm run db:generate', when: 'prisma/schema.prisma' },
      { run: 'skip me', when: [] },
    ],
  })
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.setup, ['pnpm install --frozen-lockfile', 'pnpm build', 'pnpm run db:generate'])
  assert.deepStrictEqual(config.setupTriggers, [
    { run: 'pnpm install --frozen-lockfile', when: ['pnpm-lock.yaml'] },
    { run: 'pnpm run db:generate', when: ['prisma/schema.prisma'] },
  ])
})

test('afterLand { setup: true } expands in place to the triggered setup entries', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    setup: [
      { run: 'pnpm install --frozen-lockfile', when: ['pnpm-lock.yaml'] },
      'pnpm build',
      { run: 'pnpm run db:generate', when: ['prisma/schema.prisma'] },
    ],
    afterLand: ['first', { setup: true }, 'pnpm db:data-migration'],
  })
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [
    { run: 'first', when: null },
    { run: 'pnpm install --frozen-lockfile', when: ['pnpm-lock.yaml'] },
    { run: 'pnpm run db:generate', when: ['prisma/schema.prisma'] },
    { run: 'pnpm db:data-migration', when: null },
  ])
})

test('afterLand { setup: true } with no triggered setup entries expands to nothing', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { setup: ['pnpm install'], afterLand: [{ setup: true }, 'x'] })
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [{ run: 'x', when: null }])
  writeEnvConfig(dir, { afterLand: [{ setup: true }] })
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [])
})

test('live.afterSwitch defaults to an empty array (absent → opt-out)', () => {
  const dir = tmpDir()
  assert.deepStrictEqual(loadEnvConfig(dir).config.live.afterSwitch, [])
  writeEnvConfig(dir, { live: { migrations: ['db/**'] } })
  assert.deepStrictEqual(loadEnvConfig(dir).config.live.afterSwitch, [])
})

test('live.afterSwitch takes afterLand\'s grammar, { setup: true } included', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    setup: [{ run: 'pnpm install --frozen-lockfile', when: 'pnpm-lock.yaml' }, 'pnpm build'],
    live: {
      afterSwitch: [{ setup: true }, { run: 'pnpm gen', when: 'schema.graphql' }, ' echo hi ', { run: 'x', when: [] }],
    },
  })
  assert.deepStrictEqual(loadEnvConfig(dir).config.live.afterSwitch, [
    { run: 'pnpm install --frozen-lockfile', when: ['pnpm-lock.yaml'] },
    { run: 'pnpm gen', when: ['schema.graphql'] },
    { run: 'echo hi', when: null },
  ])
})

test('live.afterSwitch of the wrong type is ignored (keeps the default [])', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { live: { afterSwitch: 'pnpm install' } })
  assert.deepStrictEqual(loadEnvConfig(dir).config.live.afterSwitch, [])
})

test('afterLand of the wrong type is ignored (keeps the default [])', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { afterLand: 'pnpm db:data-migration' })
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [])
})

test('afterLand is literal — tokens are not expanded', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { afterLand: ['echo {slug}'] })
  assert.deepStrictEqual(loadEnvConfig(dir).config.afterLand, [{ run: 'echo {slug}', when: null }])
})

// --- provider env defaults (bug-azure-boards-adoption-fixes) ------------------

test('provider env defaults fill unset isolation keys, and the project file wins', (t) => {
  const { setProviderEnvDefaults } = require('../src/env/config.js')
  t.after(() => setProviderEnvDefaults(null))

  setProviderEnvDefaults({
    branch: { identifierField: 'azure_identifier' },
    spec: { companionPaths: ['specs/.core/azure-base/{identifier}.base.json'] },
  })

  // No env.config.json: the provider defaults apply, so the superset's stage
  // claims the provider's snapshot sidecar out of the box.
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'env-defaults-'))
  const filled = loadEnvConfig(bare).config
  assert.strictEqual(filled.branch.identifierField, 'azure_identifier')
  assert.deepStrictEqual(filled.spec.companionPaths, ['specs/.core/azure-base/{identifier}.base.json'])

  // The project's own values stay authoritative — defaults sit BENEATH them.
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'env-defaults-'))
  fs.mkdirSync(path.join(own, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(own, 'specs', '.core', 'env.config.json'),
    JSON.stringify({
      branch: { identifierField: 'linear_identifier' },
      spec: { companionPaths: ['specs/.core/linear-base/{identifier}.base.json'] },
    }),
  )
  const kept = loadEnvConfig(own).config
  assert.strictEqual(kept.branch.identifierField, 'linear_identifier')
  assert.deepStrictEqual(kept.spec.companionPaths, ['specs/.core/linear-base/{identifier}.base.json'])

  // An EXPLICIT empty value is the project's decision, not a gap to fill:
  // blanking identifierField disables companion expansion and must stay
  // disabled (the "two keys are one fix" contract in build-dist.test.js).
  const blanked = fs.mkdtempSync(path.join(os.tmpdir(), 'env-defaults-'))
  fs.mkdirSync(path.join(blanked, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(blanked, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ branch: { identifierField: '' }, spec: { companionPaths: [] } }),
  )
  const optedOut = loadEnvConfig(blanked).config
  assert.strictEqual(optedOut.branch.identifierField, '')
  assert.deepStrictEqual(optedOut.spec.companionPaths, [])

  // Unregistered (the base distribution): the defaults are the base's empties.
  setProviderEnvDefaults(null)
  const base = loadEnvConfig(bare).config
  assert.strictEqual(base.branch.identifierField, '')
  assert.deepStrictEqual(base.spec.companionPaths, [])
})

// --- provider specDocs default (feat-tracker-spec-branches) -------------------

function writeProviderConfig(dir) {
  const file = path.join(dir, 'specs', '.core', 'github.config.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{}', 'utf-8')
}

test('land.specDocs defaults to branch when a provider is configured and the key is unset', (t) => {
  const { setProviderConfigFile } = require('../src/env/config.js')
  t.after(() => setProviderConfigFile(null))
  setProviderConfigFile('specs/.core/github.config.json')

  const withFile = tmpDir()
  writeProviderConfig(withFile)
  writeEnvConfig(withFile, { land: { strategy: 'ff' } })
  assert.strictEqual(loadEnvConfig(withFile).config.land.specDocs, 'branch')

  // No env.config.json at all: the provider config alone still decides.
  const bare = tmpDir()
  writeProviderConfig(bare)
  assert.strictEqual(loadEnvConfig(bare).config.land.specDocs, 'branch')
})

test('land.specDocs: an explicit value beats the provider default, typos included', (t) => {
  const { setProviderConfigFile } = require('../src/env/config.js')
  t.after(() => setProviderConfigFile(null))
  setProviderConfigFile('specs/.core/github.config.json')

  const trunk = tmpDir()
  writeProviderConfig(trunk)
  writeEnvConfig(trunk, { land: { specDocs: 'trunk' } })
  assert.strictEqual(loadEnvConfig(trunk).config.land.specDocs, 'trunk')

  // A rejected value is still the project speaking: it falls to the
  // conservative "trunk", never up to the provider default.
  const typo = tmpDir()
  writeProviderConfig(typo)
  writeEnvConfig(typo, { land: { specDocs: 'Branch' } })
  assert.strictEqual(loadEnvConfig(typo).config.land.specDocs, 'trunk')
})

test('land.specDocs stays trunk with no provider configured (stays-silent)', (t) => {
  const { setProviderConfigFile } = require('../src/env/config.js')
  t.after(() => setProviderConfigFile(null))

  // Registered, but this project never set the provider up: no file, no flip.
  setProviderConfigFile('specs/.core/github.config.json')
  const unset = tmpDir()
  writeEnvConfig(unset, {})
  assert.strictEqual(loadEnvConfig(unset).config.land.specDocs, 'trunk')

  // The base distribution registers nothing, so a provider file it cannot
  // know about changes nothing either.
  setProviderConfigFile(null)
  const base = tmpDir()
  writeProviderConfig(base)
  assert.strictEqual(loadEnvConfig(base).config.land.specDocs, 'trunk')
})

// --- land (PR landing mode) --------------------------------------------------

test('land: defaults to trunk-based ff with nothing configured (stays-silent)', () => {
  const dir = tmpDir()
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.land, {
    strategy: 'ff',
    remote: 'origin',
    draft: true,
    specDocs: 'trunk',
  })
})

test('land: accepts the pr strategy and its fields', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, {
    land: { strategy: 'pr', remote: 'upstream', draft: false, specDocs: 'branch' },
  })
  const { config } = loadEnvConfig(dir)
  assert.deepStrictEqual(config.land, {
    strategy: 'pr',
    remote: 'upstream',
    draft: false,
    specDocs: 'branch',
  })
})

test('land: an unrecognised enum falls through to the default, never literal', () => {
  const dir = tmpDir()
  // "PR" / "pull-request" / "Branch" are typos — the conservative value stands:
  // a typo costs a local land that was meant to push, never an unmeant push.
  writeEnvConfig(dir, { land: { strategy: 'PR', specDocs: 'Branch', remote: '', draft: 'yes' } })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.land.strategy, 'ff')
  assert.strictEqual(config.land.specDocs, 'trunk')
  assert.strictEqual(config.land.remote, 'origin')
  assert.strictEqual(config.land.draft, true)
})

test('land: its keys are known to the unknown-key report', () => {
  const { collectUnknownKeys } = require('../src/env/config.js')
  const unknown = collectUnknownKeys(
    { land: { strategy: 'pr', remote: 'origin', draft: true, specDocs: 'trunk', prr: 1 } },
    DEFAULT_CONFIG,
  )
  assert.deepStrictEqual(unknown, ['land.prr'])
})

test('host: claude, maxSessions and permissions are read; a wrong shape keeps its default (feat-run-canary)', () => {
  const dir = tmpDir()
  writeEnvConfig(dir, { host: { claude: ' /opt/claude ', maxSessions: 1, permissions: { allow: ['^npm test$', 7], deny: 'nope' } } })
  const { config } = loadEnvConfig(dir)
  assert.strictEqual(config.host.claude, '/opt/claude')
  assert.strictEqual(config.host.maxSessions, 1)
  assert.deepStrictEqual(config.host.permissions, { allow: ['^npm test$'], deny: [] })
  writeEnvConfig(dir, { host: { claude: '', maxSessions: 0 } })
  const again = loadEnvConfig(dir).config
  assert.strictEqual(again.host.claude, null)
  assert.strictEqual(again.host.maxSessions, 3)
})
