'use strict'

/**
 * THE PROJECT REGISTRY (feat-hub-followups phase 4). Every project the
 * skitterspec CLI has been run in (`init`, `update`, `spec-env`, `host`),
 * kept in `~/.skitterspec/projects.json`, so the hub and `--all-projects`
 * find a project Claude Code has never run in. Claude's own transcripts
 * (`knownDirs`) stay the other half of the list.
 *
 * Best-effort throughout: recording never fails a command, and a registry
 * that cannot be read lists nothing rather than throwing.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const MANIFEST = path.join('specs', '.core', '.skitterspec-manifest.json')

// UNDER THE TEST RUNNER THE REGISTRY IS OFF unless a test names a file.
// `node --test` sets NODE_TEST_CONTEXT, and every CLI a test spawns inherits
// it, so the suite neither writes its temp projects into the real registry
// nor reads the machine's projects onto a board it asserts on.
function registryFile({ env = process.env, home = os.homedir() } = {}) {
  if (env.SKITTERSPEC_PROJECTS_FILE) return path.resolve(env.SKITTERSPEC_PROJECTS_FILE)
  if (env.NODE_TEST_CONTEXT) return null
  return path.join(home, '.skitterspec', 'projects.json')
}

function real(p) {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}

function readAll(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(data.projects) ? data.projects.filter((p) => p && typeof p.dir === 'string') : []
  } catch {
    return []
  }
}

/** Record `dir` (a project folder). Deduped by real path; never throws. */
function record(dir, { file = registryFile(), now = new Date() } = {}) {
  if (!file) return false
  try {
    const at = real(dir)
    const all = readAll(file)
    const seen = all.find((p) => real(p.dir) === at)
    if (seen) {
      // Touch at most once a day: a write per command is churn for nothing.
      if (String(seen.seenAt || '').slice(0, 10) === now.toISOString().slice(0, 10)) return false
      seen.seenAt = now.toISOString()
    } else {
      all.push({ dir: at, seenAt: now.toISOString() })
    }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, projects: all }, null, 2) + '\n')
    fs.renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}

/**
 * The recorded projects that are skitterspec projects today: their folder
 * exists and holds a manifest. AN ABSENCE HERE DELETES NOTHING: a folder on
 * an unmounted disk, or a checkout moved for a moment, is skipped and kept,
 * since a missing path cannot tell gone from away.
 */
function list({ file = registryFile(), exists = fs.existsSync } = {}) {
  if (!file) return []
  return readAll(file)
    .map((p) => p.dir)
    .filter((d) => exists(d) && exists(path.join(d, MANIFEST)))
}

module.exports = { record, list, registryFile }
