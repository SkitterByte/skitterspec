'use strict'

/**
 * `skitterspec eval` (feat-run-evals): how much the workflow still needs a
 * person, scored from this project's own sessions.
 *
 *   eval sessions [--since <when>] [--until <when>] [--json]
 *
 * Read-only and advisory: it exits 0 on any answer, an empty one included.
 * Only a `--since` it cannot read refuses, as `tada` does, because a window
 * guessed from a typo would be scored with total confidence.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { defaultRoot } = require('../tada/transcripts.js')
const { windowFor, parseWhen } = require('../tada/window.js')
const { sessionsFor } = require('./transcript.js')
const { classify } = require('./classify.js')
const { surfaces } = require('./surfaces.js')

const USAGE =
  'Usage: skitterspec eval sessions [--since <when>] [--until <when>] [--json]\n' +
  '       skitterspec eval baseline [--since <when>] [--until <when>]\n' +
  '       skitterspec eval run <scenario> [--claude <path>] [--keep] [--json]\n'

const BASELINE = path.join('specs', '.core', 'eval-baseline.json')

function flag(argv, name) {
  const i = argv.indexOf(name)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null
}

/** The primary checkout this cwd belongs to, through the shared git dir. */
function repoRootOf(cwd) {
  try {
    const common = execFileSync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
    return path.basename(common) === '.git' ? path.dirname(common) : null
  } catch {
    return null
  }
}

/** The checkout this cwd stands in: the baseline is written there. */
function toplevelOf(cwd) {
  try {
    return execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return null
  }
}

/** The project's worktree root, from `worktree.root` (`../{repo}-wt`). */
function worktreeRootOf(repo) {
  let root = null
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(repo, 'specs', '.core', 'env.config.json'), 'utf8'))
    root = cfg && cfg.worktree && typeof cfg.worktree.root === 'string' ? cfg.worktree.root : null
  } catch {
    return null
  }
  return root ? path.resolve(repo, root.replace(/\{repo\}/g, path.basename(repo))) : null
}

/** Every checkout of the repo: the primary and each worktree. */
function treesOf(repo) {
  try {
    const out = execFileSync('git', ['-C', repo, 'worktree', 'list', '--porcelain'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()
    return out
      .split('\n')
      .filter((l) => l.startsWith('worktree '))
      .map((l) => l.slice('worktree '.length))
  } catch {
    return [repo]
  }
}

/**
 * A spec's open manual steps, read from whichever checkout holds its folder:
 * its own worktree first, since that is where the build edits them.
 */
function stepsLookup(repo) {
  const { openSteps } = require('../env/manual.js')
  const { specRoots, IMPLICIT_ROOT } = require('../products.js')
  let roots
  try {
    roots = specRoots(repo)
  } catch {
    roots = [IMPLICIT_ROOT]
  }
  const trees = treesOf(repo).reverse()
  const seen = new Map()
  return (spec) => {
    if (seen.has(spec)) return seen.get(spec)
    let found = null
    for (const tree of trees) {
      for (const root of roots) {
        for (const bucket of ['in-progress', 'backlog', 'complete', 'cancelled']) {
          const dir = path.join(tree, ...root.dir.split('/'), bucket, spec)
          if (!found && fs.existsSync(dir)) found = openSteps(dir)
        }
      }
    }
    seen.set(spec, found)
    return found
  }
}

/** Score the stops: each classed, then counted per spec and phase. Pure. */
function scoreStops(stops, { stepsFor = () => null } = {}) {
  const scored = stops.map((s) => {
    const c = classify(s, { stepsFor })
    return { session: s.session, at: s.at, kind: s.kind, spec: s.signals.spec, phase: s.signals.phase, cls: c.cls, rule: c.rule, links: s.links }
  })
  const totals = { stops: scored.length, needed: 0, avoidable: 0, unclassed: 0 }
  const byRule = {}
  for (const s of scored) {
    totals[s.cls]++
    byRule[s.rule] = (byRule[s.rule] || 0) + 1
  }
  const phases = new Set(scored.filter((s) => s.spec && s.phase).map((s) => `${s.spec}#${s.phase}`)).size
  return { totals, byRule, phases, stops: scored }
}

/**
 * What a baseline keeps: counts, rule names and spec names, never message
 * text or links, so it is safe to commit (decision 5). Pure.
 */
function baselineOf(r, recordedAt = new Date().toISOString()) {
  return {
    version: 1,
    recordedAt,
    window: { since: r.window.since, until: r.window.until },
    sessions: r.sessions,
    phases: r.phases,
    totals: r.totals,
    avoidablePerPhase: r.phases ? Number((r.totals.avoidable / r.phases).toFixed(2)) : null,
    byRule: r.byRule,
    surfaces: r.surfaces,
  }
}

/** This run minus the baseline, for every count both carry. Pure. */
function deltaOf(r, base) {
  if (!base || typeof base !== 'object') return null
  const now = baselineOf(r, null)
  const pick = (o) => ({
    stops: o.totals && o.totals.stops,
    avoidable: o.totals && o.totals.avoidable,
    needed: o.totals && o.totals.needed,
    unclassed: o.totals && o.totals.unclassed,
    avoidablePerPhase: o.avoidablePerPhase,
    offHub: o.surfaces && o.surfaces.offHub,
    doubleVerdict: o.surfaces && o.surfaces.doubleVerdict,
    staleWaiting: o.surfaces && o.surfaces.staleWaiting,
  })
  const a = pick(now)
  const b = pick(base)
  const out = {}
  for (const k of Object.keys(a)) {
    if (typeof a[k] === 'number' && typeof b[k] === 'number') out[k] = Number((a[k] - b[k]).toFixed(2))
  }
  return { since: base.recordedAt || null, ...out }
}

function signed(n) {
  return n > 0 ? `+${n}` : String(n)
}

function formatScore(r) {
  const t = r.totals
  const lines = [`eval sessions: ${r.window.label} · ${r.sessions} session(s)`]
  if (r.unreadable.length) lines.push(`  cannot tell: ${r.unreadable.length} transcript(s) had no readable entry`)
  lines.push(`  stops:     ${t.stops} — ${t.avoidable} avoidable · ${t.needed} needed · ${t.unclassed} unclassed`)
  if (r.phases) lines.push(`  phases:    ${r.phases} seen · ${(t.avoidable / r.phases).toFixed(2)} avoidable stops per phase`)
  if (r.surfaces) {
    const f = r.surfaces
    lines.push(`  surfaces:  ${f.offHub} off-hub link(s) · ${f.hubLinks} hub link(s) · ${f.doubleVerdict} double-verdict · ${f.staleWaiting} stale-waiting`)
  }
  if (r.delta) {
    const d = r.delta
    const parts = ['avoidable', 'avoidablePerPhase', 'needed', 'unclassed', 'offHub', 'doubleVerdict', 'staleWaiting'].filter((k) => k in d).map((k) => `${k} ${signed(d[k])}`)
    lines.push(`  vs baseline (${(d.since || '?').slice(0, 10)}): ${parts.join(' · ')}`)
  }
  const rules = Object.entries(r.byRule).sort((a, b) => b[1] - a[1])
  if (rules.length) lines.push(`  by rule:   ${rules.map(([k, v]) => `${k} ${v}`).join(' · ')}`)
  for (const s of r.stops) {
    lines.push(`  ${s.at.slice(0, 16).replace('T', ' ')}  ${s.kind.padEnd(10)} ${s.cls.padEnd(9)} ${s.rule.padEnd(17)} ${s.spec || '—'}${s.phase ? ` #${s.phase}` : ''}`)
  }
  return lines.join('\n') + '\n'
}

async function evalCommand(argv, { cwd = process.cwd(), root = defaultRoot(), out = process.stdout, err = process.stderr } = {}) {
  const [sub, ...rest] = argv
  if (sub === 'run') {
    const { runScenario, formatRun } = require('./run.js')
    const name = rest.find((a) => !a.startsWith('--') && a !== flag(rest, '--claude'))
    const r = await runScenario(name, { claude: flag(rest, '--claude'), keep: rest.includes('--keep') })
    out.write(rest.includes('--json') ? JSON.stringify(r, null, 2) + '\n' : formatRun(r))
    return r.ok ? 0 : 1
  }
  if (sub !== 'sessions' && sub !== 'baseline') {
    out.write(USAGE)
    return sub ? 1 : 0
  }
  let window
  try {
    window = windowFor({ since: flag(rest, '--since') })
    const until = flag(rest, '--until')
    if (until) window = { ...window, until: new Date(parseWhen(until).getTime() + 864e5 - 1) }
  } catch (e) {
    err.write(`skitterspec eval: ${e.message}\n`)
    return 1
  }
  const repo = repoRootOf(cwd)
  if (!repo) {
    err.write('skitterspec eval: not inside a git repository\n')
    return 1
  }
  const dirs = [repo, worktreeRootOf(repo)].filter(Boolean)
  const read = await sessionsFor({ root, dirs, since: window.since, until: window.until })
  const score = scoreStops(read.stops, { stepsFor: stepsLookup(repo) })
  const report = {
    window: { since: window.since.toISOString(), until: window.until.toISOString(), label: `${window.since.toISOString().slice(0, 10)} → ${window.until.toISOString().slice(0, 10)}` },
    sessions: read.sessions,
    unreadable: read.unreadable,
    ...score,
    surfaces: surfaces(read.stops, { reviewsDir: path.join(repo, '.spec-env', 'reviews') }),
  }
  const here = toplevelOf(cwd) || repo
  const file = path.join(here, BASELINE)
  if (sub === 'baseline') {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(baselineOf(report), null, 2) + '\n')
    out.write(`eval baseline: wrote ${path.relative(here, file)} — ${report.totals.stops} stops, ${report.totals.avoidable} avoidable, ${report.surfaces.offHub} off-hub\n`)
    return 0
  }
  let base = null
  try {
    base = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    base = null // no baseline yet, or one that cannot be read: no delta, no error
  }
  report.delta = deltaOf(report, base)
  out.write(rest.includes('--json') ? JSON.stringify(report, null, 2) + '\n' : formatScore(report))
  return 0
}

module.exports = { evalCommand, scoreStops, formatScore, baselineOf, deltaOf, worktreeRootOf, USAGE, BASELINE }
