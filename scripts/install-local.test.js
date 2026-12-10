'use strict'

/** scripts/install-local.js, driven with stubbed npm and vm (feat-review-stopgap). */

const { test } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')

const { main, installedDists, vmSharePath, OUT } = require('./install-local.js')

const ls = (...names) => JSON.stringify({ name: 'lib', dependencies: Object.fromEntries(names.map((n) => [`@skitterbyte/${n}`, { version: '1.0.0' }])) })

/**
 * A fake `run` that answers like npm and vm would, and records every call.
 * `vmOn` false makes `command -v vm` fail.
 */
function fakeRun({ mac = ['skitterspec'], inVm = ['skitterspec'], vmOn = true, failInstall = null } = {}) {
  const calls = []
  const run = (cmd, args, opts = {}) => {
    calls.push({ cmd, args, cwd: opts.cwd || null, vmDir: opts.env ? opts.env.VM_DIR : undefined })
    if (cmd === 'sh') return vmOn ? '/usr/local/bin/vm\n' : null
    const inner = cmd === 'vm' ? args : [cmd, ...args]
    const where = cmd === 'vm' ? 'vm' : 'mac'
    if (inner[0] === 'npm' && inner[1] === 'ls') return ls(...(where === 'vm' ? inVm : mac))
    if (cmd === process.execPath) return 'built\n'
    if (inner[0] === 'npm' && inner[1] === 'pack') return JSON.stringify([{ filename: `skitterbyte-${path.basename(opts.cwd)}-1.0.0.tgz` }])
    if (inner[0] === 'npm' && inner[1] === 'i') return failInstall === where ? null : 'added 1 package'
    if (inner[1] === '--version' || inner[0] === '--version' || args[0] === '--version') return '1.0.0 (abc123def456)\n'
    return ''
  }
  return { run, calls }
}

const quiet = () => {
  const lines = []
  return { log: (s) => lines.push(s), lines }
}

test('reads the installed set from npm ls -g, and cannot-tell is null', () => {
  assert.deepStrictEqual(installedDists(ls('skitterspec', 'skitterspec-azure-boards', 'other')), ['skitterspec', 'skitterspec-azure-boards'])
  assert.deepStrictEqual(installedDists(ls()), [])
  assert.strictEqual(installedDists(null), null)
  assert.strictEqual(installedDists('{ not json'), null)
})

test('maps a path under $HOME to the Parallels home share, and refuses one outside', () => {
  assert.strictEqual(vmSharePath('/Users/me/code/x/a.tgz', '/Users/me'), '\\\\Mac\\Home\\code\\x\\a.tgz')
  assert.strictEqual(vmSharePath('/opt/x/a.tgz', '/Users/me'), null)
  assert.strictEqual(vmSharePath('/Users/meow/a.tgz', '/Users/me'), null, 'a prefix is not a parent')
})

test('installs only the distributions already installed on this machine', () => {
  const { run, calls } = fakeRun({ mac: ['skitterspec', 'skitterspec-azure-boards'] })
  const out = quiet()
  assert.strictEqual(main([], { run, log: out.log, home: path.dirname(OUT) }), 0)
  const packed = calls.filter((c) => c.args[0] === 'pack').map((c) => path.basename(c.cwd))
  assert.deepStrictEqual(packed, ['skitterspec', 'skitterspec-azure-boards'])
  assert.ok(calls.filter((c) => c.args[0] === 'pack').every((c) => c.args.includes('--ignore-scripts')), 'prepack would rebuild and pollute --json')
  const buildAt = calls.findIndex((c) => c.cmd === process.execPath)
  assert.ok(buildAt >= 0 && buildAt < calls.findIndex((c) => c.args[0] === 'pack'), 'builds once, before packing')
  const install = calls.find((c) => c.cmd === 'npm' && c.args[0] === 'i')
  assert.deepStrictEqual(install.args.slice(2).map((t) => path.basename(t)), ['skitterbyte-skitterspec-1.0.0.tgz', 'skitterbyte-skitterspec-azure-boards-1.0.0.tgz'])
  assert.ok(!calls.some((c) => c.cmd === 'vm'), 'no VM without --vm')
  assert.ok(out.lines.some((l) => /skitterspec update/.test(l)), 'names the update to run')
})

// --vm is driven from the Mac: vmSharePath maps a POSIX path under $HOME onto
// the Parallels share. On a Windows runner OUT is backslashed, so the mapping
// refuses (by design) and the run exits 1 before installing anything.
test('--vm installs the VM\'s own set from the same tarballs over \\\\Mac\\Home', { skip: process.platform === 'win32' && '--vm runs from the Mac host; Windows paths never map onto \\\\Mac\\Home' }, () => {
  const home = path.dirname(path.dirname(OUT))
  const { run, calls } = fakeRun({ mac: ['skitterspec'], inVm: ['skitterspec-azure-boards'] })
  assert.strictEqual(main(['--vm'], { run, log: quiet().log, home }), 0)
  const vmInstall = calls.find((c) => c.cmd === 'vm' && c.args[1] === 'i')
  assert.strictEqual(vmInstall.args.length, 4)
  assert.match(vmInstall.args[3], /^\\\\Mac\\Home\\.*\\\.local-install\\skitterbyte-skitterspec-azure-boards-1\.0\.0\.tgz$/)
  assert.strictEqual(vmInstall.vmDir, 'C:\\')
  const packed = calls.filter((c) => c.args[0] === 'pack').map((c) => path.basename(c.cwd))
  assert.deepStrictEqual(packed, ['skitterspec', 'skitterspec-azure-boards'], 'packs the union once')
})

test('--vm without vm on PATH refuses before building anything', () => {
  const { run, calls } = fakeRun({ vmOn: false })
  const out = quiet()
  assert.strictEqual(main(['--vm'], { run, log: out.log, home: path.dirname(OUT) }), 1)
  assert.ok(!calls.some((c) => c.args[0] === 'pack'))
  assert.match(out.lines.join('\n'), /needs `vm`/)
})

test('nothing installed globally refuses rather than guessing a distribution', () => {
  const { run, calls } = fakeRun({ mac: [] })
  const out = quiet()
  assert.strictEqual(main([], { run, log: out.log, home: path.dirname(OUT) }), 1)
  assert.ok(!calls.some((c) => c.args[0] === 'pack'))
  assert.match(out.lines.join('\n'), /no @skitterbyte distribution is installed globally here/)
})

test('a tarball path outside $HOME refuses --vm before building', () => {
  const { run, calls } = fakeRun()
  const out = quiet()
  assert.strictEqual(main(['--vm'], { run, log: out.log, home: '/nowhere-near' }), 1)
  assert.ok(!calls.some((c) => c.args[0] === 'pack'))
})

test('--plan prints and installs nothing', () => {
  const { run, calls } = fakeRun()
  assert.strictEqual(main(['--plan'], { run, log: quiet().log, home: path.dirname(OUT) }), 0)
  assert.ok(!calls.some((c) => c.args[0] === 'pack' || c.args[0] === 'i'))
})

test('an unknown argument is refused', () => {
  const { run } = fakeRun()
  assert.strictEqual(main(['--yes'], { run, log: quiet().log, home: path.dirname(OUT) }), 2)
})

test('a failed build installs nothing', () => {
  const { run: base, calls } = fakeRun()
  const run = (cmd, args, opts) => (cmd === process.execPath ? (calls.push({ cmd, args }), null) : base(cmd, args, opts))
  const out = quiet()
  assert.strictEqual(main([], { run, log: out.log, home: path.dirname(OUT) }), 1)
  assert.ok(!calls.some((c) => c.args && c.args[0] === 'pack'))
  assert.match(out.lines.join('\n'), /build failed/)
})

// bug-install-local-version: under `pnpm install:local`, PATH puts the
// workspace's node_modules/.bin first, and its `skitterspec` is the unbuilt
// workspace link that answers 0.0.0. The report must ask the global bin npm
// just installed into, never whatever the bare name resolves to.
test('reports the version of the global bin it installed, not a PATH-shadowing one', () => {
  const prefix = '/opt/global'
  const { run: base, calls } = fakeRun({ mac: ['skitterspec'] })
  const run = (cmd, args, opts) => {
    if (cmd === 'npm' && args[0] === 'prefix' && args[1] === '-g') return (calls.push({ cmd, args }), `${prefix}\n`)
    if (args[0] === '--version') {
      calls.push({ cmd, args })
      return cmd !== 'skitterspec' && cmd.startsWith(path.join(prefix)) ? '25.6.0 (a6b316b034ca)\n' : '0.0.0\n'
    }
    return base(cmd, args, opts)
  }
  const out = quiet()
  assert.strictEqual(main([], { run, log: out.log, home: path.dirname(OUT) }), 0)
  assert.ok(out.lines.includes('  skitterspec: 25.6.0 (a6b316b034ca)'), out.lines.join('\n'))
  assert.ok(!out.lines.some((l) => /0\.0\.0/.test(l)))
})

test('a global prefix npm cannot name reports cannot tell, not a guess', () => {
  const { run: base } = fakeRun({ mac: ['skitterspec'] })
  const run = (cmd, args, opts) => {
    if (cmd === 'npm' && args[0] === 'prefix') return null
    if (args[0] === '--version') return '0.0.0\n'
    return base(cmd, args, opts)
  }
  const out = quiet()
  assert.strictEqual(main([], { run, log: out.log, home: path.dirname(OUT) }), 0)
  assert.ok(out.lines.includes('  skitterspec: cannot tell'), out.lines.join('\n'))
})
