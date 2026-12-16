'use strict'

/**
 * Everything skitterspec installs that Claude Code loads into EVERY session
 * stays within 30,000 characters, in every distribution.
 *
 * Claude Code warns once a project's instruction files pass 150k characters in
 * total, and the host project owns most of that: its own CLAUDE.md, its own
 * rules. Before feat-rules-budget the managed rules alone were ~126k, mostly
 * rationale and amendment history, and a host could not trim them without
 * tripping the manifest's hash guard. Growth happened one reasonable paragraph
 * at a time, so this is a budget rather than a review question: new detail
 * goes in a skill's supporting file, a `paths:`-scoped rule, or
 * docs/rationale/, never into an always-loaded rule.
 *
 * Measured on a fresh install from each BUILT distribution (`pnpm build`), so
 * the provider's own commit-trailers.md is counted where it ships.
 *
 * Measured with PATH emptied, so every `{{exec}}` renders its longest form
 * (`npx -p <package> <bin>`). With PATH live, a machine with the CLIs
 * installed globally renders the bare command and measures ~80 chars less:
 * the Mac passed a budget the Linux container, and a host without a global
 * install, were over.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const BUDGET = 30000
const PKGS = path.join(__dirname, '..', '..')
// Parked distributions (scripts/parked.json) are not built, so not measured.
const { active } = require('../../../scripts/parked.js')
const DISTS = active(['skitterspec', 'skitterspec-github', 'skitterspec-linear', 'skitterspec-jira', 'skitterspec-azure-boards'])

for (const dist of DISTS) {
  test(`${dist}: always-loaded instructions stay within ${BUDGET} chars`, async () => {
    const src = path.join(PKGS, dist, 'src', 'init.js')
    assert.ok(fs.existsSync(src), `${dist} is built (pnpm build)`)
    const lib = require(src)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-budget-'))
    const orig = process.stdout.write
    const { PATH, Path } = process.env
    process.stdout.write = () => true
    process.env.PATH = ''
    delete process.env.Path
    try {
      await lib.init({ dir, force: false, claudeMd: true, mode: 'init' })
    } finally {
      process.stdout.write = orig
      if (PATH === undefined) delete process.env.PATH
      else process.env.PATH = PATH
      if (Path !== undefined) process.env.Path = Path
    }
    const { rows, total } = lib.alwaysLoaded(dir)
    // A positive precondition: an empty measure would pass trivially.
    assert.ok(rows.some((r) => r.path.endsWith('spec-planning.md')), 'the core rule was measured')
    // The worst case was measured: a provider's trailer rule names its bin
    // through `npx -p`, not the bare command a global install would give.
    if (dist !== 'skitterspec') {
      const trailers = fs.readFileSync(path.join(dir, '.claude', 'rules', 'commit-trailers.md'), 'utf8')
      assert.match(trailers, /npx -p @skitterbyte\//, 'measured with the npx -p form')
    }
    fs.rmSync(dir, { recursive: true, force: true })
    assert.ok(
      total <= BUDGET,
      `${total} chars always loaded, over the ${BUDGET} budget:\n` +
        rows.map((r) => `  ${String(r.chars).padStart(6)}  ${r.path}`).join('\n') +
        '\nMove detail into a skill supporting file, a paths:-scoped rule, or docs/rationale/.',
    )
  })
}
