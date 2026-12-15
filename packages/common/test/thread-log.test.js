'use strict'

// The thread log (feat-hub-thread decision 2): append, read, fold. The weight
// is on what must not happen: a line that will not parse dropped in silence, a
// reply's note kept unbounded, or a finished turn left unfolded.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const thread = require('../src/env/thread.js')
const turn = require('../src/env/turn.js')

function tmpOut() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-thread-'))
  return { dir, out: path.join(dir, 'reviews', 'feat-x.html') }
}

const at = (n) => new Date(Date.parse('2026-12-11T10:00:00Z') + n * 60000).toISOString()

test('append then read: oldest first, beside the other sidecars, each line shaped', () => {
  const { dir, out } = tmpOut()
  try {
    assert.strictEqual(thread.threadPath(out), path.join(dir, 'reviews', 'feat-x.thread.jsonl'))
    assert.deepStrictEqual(thread.readThread(out), { entries: [], unreadable: 0, skipped: 0, present: false }, 'no file is an empty thread')
    assert.ok(thread.appendThread(out, { kind: 'turn', at: at(0), turn: 1, by: 'SKS 1', message: 'Phase 1 is built.', next: 'Review phase 1', items: [{ id: 'q1', type: 'question', title: 'Which?' }] }))
    assert.ok(thread.appendThread(out, { kind: 'reply', at: at(1), item: { id: 'q1', type: 'question', title: 'Which?' }, chip: 'rg-a', note: 'because', code: 123456 }))
    const r = thread.readThread(out)
    assert.strictEqual(r.present, true)
    assert.strictEqual(r.unreadable, 0)
    assert.deepStrictEqual(r.entries.map((e) => e.kind), ['turn', 'reply'])
    assert.strictEqual(r.entries[0].next, 'Review phase 1')
    assert.strictEqual(r.entries[1].code, '123456')
    assert.strictEqual(r.entries[1].via, 'page')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('stays silent on bad input: an unknown kind is not written, and nothing throws', () => {
  const { dir, out } = tmpOut()
  try {
    assert.strictEqual(thread.appendThread(out, { kind: 'shout', at: at(0) }), false)
    assert.strictEqual(thread.appendThread(out, null), false)
    assert.strictEqual(thread.readThread(out).present, false)
    const failing = { mkdirSync() {}, appendFileSync() { throw new Error('disk full') } }
    assert.strictEqual(thread.appendThread(out, { kind: 'reply', at: at(0), note: 'x' }, { fsImpl: failing }), false, 'a failed write is false, never a throw')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a line that will not parse is counted, never dropped in silence', () => {
  const { dir, out } = tmpOut()
  try {
    thread.appendThread(out, { kind: 'turn', at: at(0), message: 'one' })
    fs.appendFileSync(thread.threadPath(out), '{torn\n')
    fs.appendFileSync(thread.threadPath(out), JSON.stringify({ kind: 'mystery' }) + '\n')
    thread.appendThread(out, { kind: 'reply', at: at(1), note: 'two' })
    const r = thread.readThread(out)
    assert.strictEqual(r.entries.length, 2)
    assert.strictEqual(r.unreadable, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('every text is bounded: a note past its limit is cut, never kept whole', () => {
  const e = thread.shapeEntry({ kind: 'reply', at: at(0), note: 'x'.repeat(thread.MAX_NOTE + 50), chip: 'y'.repeat(500) })
  assert.strictEqual(e.note.length, thread.MAX_NOTE)
  assert.strictEqual(e.chip.length, 200)
  assert.strictEqual(thread.shapeEntry({ kind: 'reply', at: at(0), note: '   ' }).note, null, 'blank is no note')
})

test('a long log reads its newest lines and says how many it left out', () => {
  const { dir, out } = tmpOut()
  try {
    const lines = []
    for (let k = 0; k < thread.MAX_LINES + 3; k++) lines.push(JSON.stringify({ kind: 'reply', at: at(k), note: `n${k}` }))
    fs.mkdirSync(path.dirname(thread.threadPath(out)), { recursive: true })
    fs.writeFileSync(thread.threadPath(out), lines.join('\n') + '\n')
    const r = thread.readThread(out)
    assert.strictEqual(r.skipped, 3)
    assert.strictEqual(r.entries.length, thread.MAX_LINES)
    assert.strictEqual(r.entries[0].note, 'n3')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('fold: only what a verdict closed folds; every turn since stays open', () => {
  const T = (n) => ({ kind: 'turn', at: at(n), turn: n })
  const R = (n) => ({ kind: 'reply', at: at(n), note: `r${n}` })
  const V = (n) => ({ kind: 'reply', at: at(n), chip: 'Commit', item: { id: 'review-1', type: 'review', title: 'Phase 1' } })
  const f = thread.foldThread([T(1), R(2), V(3), T(4), R(5), T(6)])
  assert.strictEqual(f.earlierTurns, 1)
  assert.deepStrictEqual(f.earlier.map((e) => e.at), [at(1), at(2), at(3)])
  assert.deepStrictEqual(f.recent.map((e) => e.at), [at(4), at(5), at(6)], 'the turns since the verdict all stay open')
  const fresh = thread.foldThread([T(1), V(2)])
  assert.deepStrictEqual(fresh.recent.map((e) => e.at), [at(1), at(2)], 'a verdict not yet answered keeps its turn open')
  assert.deepStrictEqual(thread.foldThread(null), { earlier: [], recent: [], earlierTurns: 0 })
})

test('stays silent: a thread with no verdict folds nothing, until it is longer than it keeps', () => {
  const T = (n) => ({ kind: 'turn', at: at(n), turn: n })
  const R = (n) => ({ kind: 'reply', at: at(n), note: `r${n}` })
  const f = thread.foldThread([T(1), R(2), T(3), R(4), T(5), R(6)])
  assert.strictEqual(f.earlier.length, 0, 'turns and replies alone never fold')
  assert.strictEqual(f.recent.length, 6)
  const long = []
  for (let k = 0; k < 10; k++) long.push(k % 2 ? R(k) : T(k))
  const cut = thread.foldThread(long, { keep: 4 })
  assert.deepStrictEqual(cut.recent.map((e) => e.at), [at(6), at(7), at(8), at(9)])
  assert.strictEqual(cut.earlierTurns, 3)
})

test('a turn post carries one Next line, bounded, and none when it gives none', () => {
  const ok = turn.validateTurn({ message: 'm', next: '  Point the hub   at the relay ', items: [] })
  assert.ok(ok.ok)
  assert.strictEqual(ok.turn.next, 'Point the hub at the relay')
  assert.strictEqual(turn.validateTurn({ message: 'm', items: [] }).turn.next, null)
  assert.match(turn.validateTurn({ message: 'm', next: 'x'.repeat(201), items: [] }).reason, /next is one line/)
  assert.match(turn.validateTurn({ message: 'm', next: 3, items: [] }).reason, /next is one line/)
  const derived = turn.deriveTurn(ok.turn, null, { questions: [], entries: [], decisions: [], passes: [], phases: null }, { at: at(0), spec: 'feat-x' })
  assert.strictEqual(derived.next, 'Point the hub at the relay')
})
