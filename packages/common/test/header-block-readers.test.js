'use strict'

/**
 * bug-header-block-readers: every reader of a spec's `> **Field:**` headers
 * reads the header block only — above the first `## ` heading, outside any
 * fence. A spec whose body quotes the grammar (`> **Run:** auto` in a code
 * example) must not take on the example's value.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { parseRunHeader } = require('../src/env/run.js')
const { readSpecState } = require('../src/env/specstate.js')
const { epicHeaders } = require('../src/env/epic.js')
const { specHeaders } = require('../../sync-core/src/normalize.js')
const { specBlockInner, phaseBlockInner } = require('../../sync-core/src/summary.js')

// An overview whose header block names nothing, and whose body quotes every
// header in a fence, in a tilde fence, and in plain prose below a `## `.
const EXAMPLES = [
  '> **Run:** auto',
  '> **Status:** Complete',
  '> **Developer:** Someone Else',
  '> **Epic:** epic-example',
  '> **Waits on:** feat-other',
  '> **Lanes:** 3',
  '> **Area:** src/example.js',
  '> **Severity:** 1 - Critical',
  '> **Incident:** incident-example',
  '> **Gating:** example-flag',
  '> **Blocked on:** deploy: Prod (after 5d)',
].join('\n')
const QUOTING = `# X\n\n> **Type:** Feature\n\n## Solution\n\n\`\`\`\n${EXAMPLES}\n\`\`\`\n\n~~~\n${EXAMPLES}\n~~~\n\n## Notes\n\n${EXAMPLES}\n`

test('Run: in a fenced example does not make a run autonomous', () => {
  assert.strictEqual(parseRunHeader(QUOTING), null)
})

test('Run: in the header block is still read', () => {
  assert.strictEqual(parseRunHeader('# X\n\n> **Run:** auto\n\n## Solution\n'), 'auto')
})

test('spec state takes no Status, Developer or Epic from the body', () => {
  const io = {
    readdir: (dir) => {
      if (dir.endsWith(path.join('in-progress', 'feat-x'))) return ['00-overview.md']
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    },
    readFile: () => QUOTING,
  }
  const st = readSpecState(fs.realpathSync.native(os.tmpdir()), 'feat-x', io)
  assert.strictEqual(st.found, true)
  assert.strictEqual(st.status, null)
  assert.strictEqual(st.developer, null)
  assert.strictEqual(st.epic, null)
})

test('epic headers take no Epic, Waits on, Lanes or Area from the body', () => {
  assert.deepStrictEqual(epicHeaders(QUOTING), { epic: null, waitsOn: [], lanes: null, area: [] })
})

test('the sync projection takes no push-time header from the body', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hdr-'))
  try {
    fs.writeFileSync(path.join(dir, '00-overview.md'), QUOTING)
    const h = specHeaders(dir, {})
    assert.strictEqual(h.severity, null)
    assert.strictEqual(h.incident, null)
    assert.strictEqual(h.epic, null)
    assert.deepStrictEqual(h.waitsOn, [])
    assert.strictEqual(h.lanes, null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the ticket block carries no Gating or Blocked on quoted in the body', () => {
  const inner = specBlockInner({ snapshotDir: '/tmp/specs/in-progress/feat-x', sections: {}, body: QUOTING, phases: [] })
  assert.doesNotMatch(inner, /\*\*Gating\*\*/)
  assert.doesNotMatch(inner, /\*\*Blocked on\*\*/)
  const phase = phaseBlockInner({ goal: 'g', lines: QUOTING.split('\n') })
  assert.doesNotMatch(phase, /\*\*Blocked on\*\*/)
})

// The healthy case each reader exists for: a header written where it belongs.
test('a header in the header block is still read by every reader', () => {
  const real = '# X\n\n> **Epic:** epic-a\n> **Waits on:** feat-b\n> **Gating:** flag-x\n> **Blocked on:** ops\n\n## Summary\n'
  assert.strictEqual(epicHeaders(real).epic, 'epic-a')
  const inner = specBlockInner({ snapshotDir: '/tmp/specs/in-progress/feat-x', sections: {}, body: real, phases: [] })
  assert.match(inner, /\*\*Gating\*\* flag-x/)
  assert.match(inner, /\*\*Blocked on\*\* ops/)
})

// sync-core keeps its own copy of the reader; the two must give one answer.
test('the common and sync-core readers agree, line for line', () => {
  const common = require('../src/env/resume.js')
  const core = require('../../sync-core/src/header.js')
  for (const text of [QUOTING, '# X\n\n> **Epic:** a\n\n## S\n', '# X\r\n> **Run:** auto\r\n', '', '~~~\n> **Run:** auto\n']) {
    assert.deepStrictEqual(core.headerLines(text), common.headerLines(text))
    for (const f of ['Run', 'Epic', 'Status']) {
      const raw = core.headerRaw(text, f)
      const want = common.headerValue(text, f)
      assert.strictEqual(raw && !['—', '-'].includes(raw) ? raw : null, want, `${f} in ${JSON.stringify(text)}`)
    }
  }
})

// bug-crlf-header-block: a Windows checkout under core.autocrlf=true hands
// every reader CRLF text. The header-block walk split on '\n' alone, so each
// line kept its '\r' and no `(.*)$` match could cross it — every header read
// null. The same real header, CRLF, must read exactly as it does with LF.
test('a CRLF header block is read by every reader', () => {
  const lf = '# X\n\n> **Run:** auto\n> **Epic:** epic-a\n> **Waits on:** feat-b\n> **Gating:** flag-x\n> **Blocked on:** ops\n\n## Summary\n'
  const crlf = lf.replace(/\n/g, '\r\n')
  assert.strictEqual(epicHeaders(crlf).epic, 'epic-a')
  assert.deepStrictEqual(epicHeaders(crlf).waitsOn, epicHeaders(lf).waitsOn)
  assert.deepStrictEqual(parseRunHeader(crlf), parseRunHeader(lf))
  const common = require('../src/env/resume.js')
  const core = require('../../sync-core/src/header.js')
  assert.strictEqual(common.headerValue(crlf, 'Epic'), 'epic-a')
  assert.strictEqual(core.headerRaw(crlf, 'Gating'), 'flag-x')
  const inner = specBlockInner({ snapshotDir: '/tmp/specs/in-progress/feat-x', sections: {}, body: crlf, phases: [] })
  assert.match(inner, /\*\*Gating\*\* flag-x/)
  assert.match(inner, /\*\*Blocked on\*\* ops/)
})
