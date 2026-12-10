#!/usr/bin/env node
'use strict'

/**
 * Install this checkout's build as the global skitterspec, on the Mac and,
 * with `--vm`, in the Windows VM, without a release.
 *
 *   pnpm install:local          # this machine's global install
 *   pnpm install:local --vm     # and the VM's, from the same tarballs
 *   pnpm install:local --plan   # print what it would run, change nothing
 *
 * WHY TARBALLS, NOT A LINK. `npm link` points the global bin at this working
 * tree, so every edit is live the moment it is saved, half-finished ones
 * included, and the VM cannot follow a link into a Mac folder at all. A tarball
 * is a fixed copy of one build: the Mac and the VM install the same bytes, and
 * `--version` names the commit they came from (scripts/build-dist.js stamps it).
 *
 * WHICH DISTRIBUTIONS. Only those already installed globally on each machine,
 * read from `npm ls -g`, so this never adds a superset nobody asked for. A
 * machine with none installed is refused rather than guessed at: the first
 * install is a choice (base, or which provider), and that is the person's.
 *
 * THE VM reaches the tarballs over the Parallels home share, `\\Mac\Home`, so
 * they must sit under $HOME. `vm` (vm-bridge) runs each command there; without
 * it on PATH, `--vm` refuses before anything is built.
 *
 * Skills reach a project only through `skitterspec update`, so the run ends by
 * naming that, per machine. Zero dependencies, like every script here.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.join(__dirname, '..')
const SCOPE = '@skitterbyte'
const OUT = path.join(ROOT, '.local-install')
const { active } = require('./parked.js')

const DISTS = active(['skitterspec', 'skitterspec-linear', 'skitterspec-jira', 'skitterspec-github', 'skitterspec-azure-boards'])

/** Run a command, returning stdout, or null when it fails or is not there. */
function defaultRun(cmd, args, opts = {}) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  } catch {
    return null
  }
}

/**
 * The skitterspec distributions in an `npm ls -g --depth=0 --json` answer.
 * Pure. Null when the answer cannot be read: cannot-tell, never "none".
 */
function installedDists(lsJson) {
  if (lsJson == null) return null
  let parsed
  try {
    parsed = JSON.parse(lsJson)
  } catch {
    return null
  }
  const deps = (parsed && parsed.dependencies) || {}
  return DISTS.filter((d) => Object.prototype.hasOwnProperty.call(deps, `${SCOPE}/${d}`))
}

/**
 * A Mac path under $HOME as the VM sees it through the Parallels home share.
 * Pure. Null for a path outside $HOME, which the share does not reach.
 */
function vmSharePath(macPath, home) {
  const h = home.replace(/\/+$/, '')
  if (macPath !== h && !macPath.startsWith(`${h}/`)) return null
  const rel = macPath.slice(h.length + 1)
  return `\\\\Mac\\Home\\${rel.split('/').join('\\')}`
}

/**
 * The path of a bin in npm's global install, or null when npm cannot name it.
 * NOT THE BARE NAME, deliberately: under `pnpm install:local` PATH puts the
 * workspace's node_modules/.bin first, and its `skitterspec` is the unbuilt
 * workspace link, which answers 0.0.0. Asking npm where it installed is the
 * only answer that names the copy this run just put there.
 */
function globalBin(run) {
  const prefix = (run('npm', ['prefix', '-g']) || '').trim()
  if (!prefix) return null
  return (d) => (process.platform === 'win32' ? path.join(prefix, `${d}.cmd`) : path.join(prefix, 'bin', d))
}

function onPath(run, cmd) {
  return run('sh', ['-c', `command -v ${cmd}`]) !== null
}

/**
 * The whole run, with every side effect injected so a test can drive it.
 * Returns the exit code; writes progress through `log`.
 */
function main(argv, deps = {}) {
  const run = deps.run || defaultRun
  const log = deps.log || ((s) => process.stdout.write(`${s}\n`))
  const home = deps.home || process.env.HOME || ''
  const vm = argv.includes('--vm')
  const plan = argv.includes('--plan')
  const unknown = argv.filter((a) => !['--vm', '--plan'].includes(a))
  if (unknown.length) {
    log(`install-local: unknown argument ${unknown.join(' ')} (want --vm, --plan)`)
    return 2
  }

  // Everything that can refuse is asked before anything is built.
  const mac = installedDists(run('npm', ['ls', '-g', '--depth=0', '--json']))
  if (mac === null) {
    log('install-local: could not read `npm ls -g` on this machine — nothing installed')
    return 1
  }
  if (!mac.length) {
    log(`install-local: no ${SCOPE} distribution is installed globally here. Install the one you want once (npm i -g ${SCOPE}/<dist>), then re-run.`)
    return 1
  }
  let inVm = []
  const vmEnv = { ...process.env, VM_DIR: 'C:\\' }
  if (vm) {
    if (!onPath(run, 'vm')) {
      log('install-local: --vm needs `vm` (vm-bridge) on PATH — nothing installed')
      return 1
    }
    if (vmSharePath(OUT, home) === null) {
      log(`install-local: ${OUT} is not under $HOME, so the VM cannot reach it over \\\\Mac\\Home — nothing installed`)
      return 1
    }
    inVm = installedDists(run('vm', ['npm', 'ls', '-g', '--depth=0', '--json'], { env: vmEnv }))
    if (inVm === null) {
      log('install-local: could not read `npm ls -g` in the VM — nothing installed')
      return 1
    }
    if (!inVm.length) {
      log(`install-local: no ${SCOPE} distribution is installed globally in the VM. Install one there once, then re-run.`)
      return 1
    }
  }
  const wanted = DISTS.filter((d) => mac.includes(d) || inVm.includes(d))

  if (plan) {
    log(`install-local (plan): pack ${wanted.join(', ')} into ${OUT}`)
    log(`  mac: npm i -g ${mac.join(', ')}`)
    if (vm) log(`  vm:  npm i -g ${inVm.join(', ')} (from \\\\Mac\\Home)`)
    return 0
  }

  // Build once, here, and pack with --ignore-scripts. Each distribution's
  // `prepack` would build it again and print to stdout, which corrupts the
  // `--json` answer npm pack gives. The build is what stamps the commit
  // `--version` reports.
  if (run(process.execPath, [path.join(ROOT, 'scripts', 'build-dist.js'), 'all'], { cwd: ROOT }) === null) {
    log('install-local: the build failed — nothing installed')
    return 1
  }
  fs.rmSync(OUT, { recursive: true, force: true })
  fs.mkdirSync(OUT, { recursive: true })
  const tarballs = {}
  for (const d of wanted) {
    const packed = run('npm', ['pack', '--ignore-scripts', '--pack-destination', OUT, '--json'], { cwd: path.join(ROOT, 'packages', d) })
    let file = null
    try {
      file = JSON.parse(packed)[0].filename
    } catch {
      /* reported below */
    }
    if (!file) {
      log(`install-local: npm pack failed for ${d} — nothing installed`)
      return 1
    }
    tarballs[d] = path.join(OUT, path.basename(file))
  }

  if (run('npm', ['i', '-g', ...mac.map((d) => tarballs[d])]) === null) {
    log(`install-local: npm i -g failed on this machine for ${mac.join(', ')}`)
    return 1
  }
  log(`installed here: ${mac.join(', ')}`)
  const bin = globalBin(run)
  for (const d of mac) log(`  ${d}: ${((bin && run(bin(d), ['--version'])) || 'cannot tell').trim()}`)

  if (vm) {
    const shared = inVm.map((d) => vmSharePath(tarballs[d], home))
    if (run('vm', ['npm', 'i', '-g', ...shared], { env: vmEnv }) === null) {
      log(`install-local: npm i -g failed in the VM for ${inVm.join(', ')} — this machine is already updated`)
      return 1
    }
    log(`installed in the VM: ${inVm.join(', ')}`)
    for (const d of inVm) log(`  ${d}: ${(run('vm', [d, '--version'], { env: vmEnv }) || 'cannot tell').trim()}`)
  }

  log('')
  log('skills reach a project only through update — in each project:')
  log('  skitterspec update        (or the provider bin, e.g. skitterspec-azure-boards update)')
  if (vm) log('  vm skitterspec update     (from the project folder on the VM drive)')
  return 0
}

if (require.main === module) process.exit(main(process.argv.slice(2)))

module.exports = { main, installedDists, vmSharePath, DISTS, OUT }
