'use strict'

/**
 * The apply ORCHESTRATION — the ordering, stamping and accounting shared by
 * every provider's `spec-sync apply`, with the tracker calls themselves left
 * to provider `ops` (deferred to this shape until two providers existed to
 * validate it: one folds workflow state into its create/update payloads, the
 * other must move status by a separate transition call — so state application
 * lives inside the ops, and the skeleton owns only what is identical).
 *
 * What the skeleton owns, in order:
 *
 *   1. resolve every workflow state BEFORE the first write, so a bad
 *      `config.states` value cannot strand the spec mid-apply;
 *   2. the twin-mint guard: an EXACT-title issue held by no spec is a positive
 *      signal the issue already exists — refuse to mint a second (a fuzzy
 *      match must never count: being wrong here blocks a legitimate push);
 *   3. mint-or-update the spec issue, stamping the identifier the moment the
 *      create lands — an interrupt after that point must not mint a twin;
 *   4. sub-issue creates, each STAMPED AS IT LANDS, then updates (keyed by
 *      ref, never by id — the read-back matches by ref);
 *   5. read back what the tracker stored and run the same check `verify` runs;
 *   6. record the snapshot from the now-stamped files, so the next push is
 *      empty.
 *
 * Orphan accounting rides the whole way: `created` is what the tracker holds,
 * `stamped` what the repo recorded, and the one case a re-run makes WORSE is a
 * create whose stamp could not be written — the identifiers travel out on the
 * error so the caller can name them.
 *
 * @param {object} ops the provider's tracker calls:
 *   - `prevalidateStates(buckets)`          throw early on a bad state name
 *   - `mintIssue({ title, issue })`         → `{ id, identifier, url }`
 *   - `updateIssue(existing, issue)`        apply `plan.issue` to a live issue
 *   - `mintSubIssue(parentId, sub)`         → `{ id, identifier }`
 *   - `updateSubIssue(sub)`                 apply a sub-issue update
 *   - `remoteEditedLine(identifier)`        the someone-else-edited warning
 *   - `twinAdvice(twin, title, specName)`   the refusal message for a twin
 *   - `afterIssue(issue)`                    optional; → a report line or null
 *   - `retireSubIssue(id)`                  optional; close a leftover phase
 *                                           sub-issue as not planned and
 *                                           unlink it. Absent means this tracker
 *                                           cannot, and the push names the ids.
 *   - `setParent(issue, parentIdentifier)`   optional; make the spec issue a
 *                                           child of its epic's → `{ changed }`.
 *                                           Absent means this tracker cannot
 *                                           express it, and the push says so.
 */

const path = require('node:path')

const {
  readSnapshot,
  readBase,
  isEmptyPlan,
  projectionOf,
  recordPush,
  writeFrontmatter,
  stampSubIssueId,
  fieldsOf,
  remoteDescriptionEdited,
  remoteSubIssueEdited,
  remoteHoldsBody,
  listPhaseFiles,
  descriptionMode,
  spliceBlock,
  linkedEpic,
} = require('@skitterbyte/skitterspec-sync-core')
const { makeSpecHelpers } = require('./specs.js')

/**
 * The outer accounting wrapper: run the inner apply, and on ANY throw attach
 * what had been stamped versus created by the time it happened.
 */
async function applySpecPlan(args) {
  const progress = {}
  try {
    return await applyInner({ ...args, progress })
  } catch (error) {
    const r = progress.result
    if (error && typeof error === 'object' && error.stamped === undefined) {
      error.stamped = r ? (r.issue ? 1 : 0) + Object.keys(r.subIssues || {}).length : 0
      error.created = progress.created || []
      error.orphans = error.created.slice(error.stamped)
    }
    throw error
  }
}

async function applyInner({
  dir,
  config,
  snapshotDir,
  plan,
  adapter,
  ops,
  progress,
  forceNew = false,
  holdState = false,
  sendHeld = false,
  program = 'spec-sync',
}) {
  const fields = fieldsOf(config)
  const helpers = makeSpecHelpers({ program })
  const overviewFile = (config.snapshot && config.snapshot.overviewFile) || '00-overview.md'
  const identifier = helpers.linkedIdentifier(path.join(snapshotDir, overviewFile), config)
  const lines = []
  const result = { issue: null, subIssues: {} }

  // PR-MODE COMPLETION, `branch` lane (spec bug-pr-complete-snapshot-on-base).
  // Run 1 commits the move to ride the PR, but the Done waits for the merge —
  // and run 2 sends it from the base branch, where no spec branch is left to
  // commit a snapshot to. So run 1 HOLDS the state yet records it as sent, and
  // run 2 SENDS only that state: the snapshot it records is byte-identical to
  // the one the merge brought, and the base branch stays clean.
  if (holdState && sendHeld) throw new Error(`${program} apply: --hold-state and --send-held are two runs, not one`)
  if ((holdState || sendHeld) && !identifier) {
    throw new Error(`${program} apply: an unlinked spec has no transition to hold — push it plainly`)
  }
  let heldState = false
  let fellBack = false
  if (holdState && plan.issue && plan.issue.state != null) {
    const { state, stateResend, ...rest } = plan.issue
    plan = { ...plan, issue: Object.keys(rest).length ? rest : undefined }
    heldState = state
  } else if (sendHeld) {
    // A NON-EMPTY PLAN MEANS RUN 1 HELD NOTHING — it predates the hold, so the
    // whole completion is still unsent. Sending the state alone would strand
    // the rest; apply it all, as before, and say which file that leaves dirty.
    if (isEmptyPlan(plan)) {
      const status = projectionOf(snapshotDir, config).status
      if (status != null) plan = { ...plan, issue: { state: status } }
    } else {
      fellBack = true
    }
  }

  // Which items this apply carried a state for — the snapshot records today's
  // state name for these and only these (`recordPush`). A held state counts:
  // run 2 sends it, and what run 2 records has to match what run 1 committed.
  const sent = { issue: !!heldState || !!(plan.issue && plan.issue.state != null), subIssues: new Set() }
  // A place rides the plan's issue: on a create it is always written, on an
  // update only when the plan carries it. Recorded only once written.
  sent.placement = !!(plan.issue && plan.issue.placement !== undefined)
  // Handed out immediately, so a throw from anywhere below still reports what
  // had been stamped by the time it happened.
  if (progress) progress.result = result

  // 1. Every state resolved BEFORE the first write.
  const wanted = new Set()
  if (plan.issue && plan.issue.state) wanted.add(plan.issue.state)
  for (const s of (plan.subIssues && plan.subIssues.create) || []) if (s.state) wanted.add(s.state)
  for (const s of (plan.subIssues && plan.subIssues.update) || []) if (s.state) wanted.add(s.state)
  ops.prevalidateStates([...wanted])

  let parentId = null
  if (!identifier) {
    // 2. REFUSE TO MINT A TWIN. An EXACT match held by no spec is a positive
    // signal that the issue already exists; a near-match must never count —
    // being wrong here blocks a legitimate push, and a renamed spec is
    // answered by adopting the issue, not by fuzz.
    if (!forceNew && adapter.searchIssues) {
      const title = String(plan.title || readSnapshot(snapshotDir, config).title || '').trim()
      if (title) {
        let found = []
        try {
          found = (await ops.searchTwin(title)) || []
        } catch {
          // A search we could not run is not evidence of an orphan. Carry on
          // and mint — the cannot-tell case goes to the harmless branch, which
          // here is the one that does the work the caller asked for.
          found = []
        }
        const claimed = new Set(helpers.listSpecs(dir, config).map((sp) => sp.identifier).filter(Boolean))
        const twin = found.find(
          (i) => i && i.identifier && !claimed.has(i.identifier) && String(i.title || '').trim() === title,
        )
        if (twin) throw new Error(ops.twinAdvice(twin, title, path.basename(snapshotDir)))
      }
    }
    // 3. Mint, then stamp IMMEDIATELY: noted before it is stamped, so a stamp
    // that cannot be written can still name the identifier it strands.
    const created = await ops.mintIssue({ title: readSnapshot(snapshotDir, config).title, issue: plan.issue })
    parentId = created.id
    if (progress) (progress.created = progress.created || []).push(created.identifier)
    writeFrontmatter(snapshotDir, config, {
      [fields.identifier]: created.identifier,
      [fields.url]: created.url,
    })
    result.issue = { id: created.id, identifier: created.identifier, url: created.url }
    lines.push(`  issue created: ${created.identifier}`)
  } else {
    const existing = await adapter.readIssue(identifier)
    if (!existing || !existing.id) throw new Error(ops.missingIssueMessage(identifier))
    parentId = existing.id
    result.issue = { id: existing.id, identifier: existing.identifier, url: existing.url }

    // SOMEONE ELSE EDITED THE DESCRIPTION SINCE THE LAST PUSH, and this write
    // replaces it. A WARNING AND NEVER A REFUSAL: one-way sync means the repo
    // wins; what was wrong was winning silently.
    //
    // A body that already IS what this push writes is not someone else's: it
    // is this push's own write from an attempt that failed before recording
    // its snapshot (bug-partial-apply-phantom-edit).
    const issue = plan.issue ? spliced(plan.issue, 'description', existing, config, identifier, lines) : null
    if (
      remoteDescriptionEdited(readBase(dir, identifier, config), existing, config) === true &&
      !(issue && remoteHoldsBody(existing, issue.description, config) === true)
    ) {
      lines.push(ops.remoteEditedLine(identifier))
    }
    if (issue) {
      await ops.updateIssue(existing, issue)
      lines.push(`  issue updated: ${identifier}`)
    }
  }

  // A provider's per-push extra on the spec issue (e.g. progress mirrored into
  // a native field). Never fatal: the repo and the block already carry it.
  if (ops.afterIssue && result.issue) {
    try {
      const line = await ops.afterIssue(result.issue)
      if (line) lines.push(line)
    } catch (error) {
      lines.push(`  ?? ${result.issue.identifier}: ${String((error && error.message) || error).split('\n')[0]}`)
    }
  }

  // An epic member's issue is a child of its epic's (spec feat-epics,
  // Decision 6). Never fatal and never a mint: an epic not linked yet is named
  // and skipped, and a tracker with no way to say "parent" says so.
  const epic = result.issue ? linkedEpic(snapshotDir, config) : null
  if (epic) {
    if (!epic.identifier && !epic.found) {
      // Looked for here, in every worktree and on every branch: name what is
      // missing, not a step that may already have been done.
      lines.push(
        `  !! epic ${epic.name} not found on this branch, in a worktree or on any branch — parent skipped (/spec-push this spec once the epic's stamp is there)`,
      )
    } else if (!epic.identifier) {
      lines.push(`  !! epic ${epic.name} is not linked yet — parent skipped (push the epic, then /spec-push this spec)`)
    } else if (typeof ops.setParent !== 'function') {
      lines.push(`  epic ${epic.identifier}: this tracker cannot express a parent here — skipped`)
    } else {
      try {
        const r = await ops.setParent(result.issue, epic.identifier)
        if (r && r.changed) lines.push(`  parent set: ${result.issue.identifier} under epic ${epic.identifier}`)
      } catch (error) {
        lines.push(`  ?? parent ${epic.identifier}: ${String((error && error.message) || error).split('\n')[0]}`)
      }
    }
  }

  // 4. Sub-issue creates — each stamped as it lands, for the same reason.
  for (const sub of (plan.subIssues && plan.subIssues.create) || []) {
    const created = await ops.mintSubIssue(parentId, sub)
    if (progress) (progress.created = progress.created || []).push(created.identifier)
    const file = resolvePhaseFileIn(snapshotDir, sub.ref)
    if (!file) throw new Error(`no phase file for ref ${sub.ref}`)
    stampSubIssueId(snapshotDir, file, created.identifier, config)
    if (sub.state != null) sent.subIssues.add(String(created.identifier))
    result.subIssues[sub.ref] = created.identifier
    lines.push(`  sub-issue created: ${sub.ref} → ${created.identifier}`)
  }

  // 5. Sub-issue updates — keyed by REF, never by id: the read-back matches
  // sub-issues to phases by ref, and a plan written before updates carried a
  // ref still resolves — by id, off the projection.
  const refById = new Map()
  for (const s of projectionOf(snapshotDir, config).subIssues || []) {
    if (s.id != null) refById.set(String(s.id), s.ref)
  }
  // A phase body edited on the tracker gets the same warning as the spec
  // issue. The read is spent only where the snapshot recorded something to
  // compare against, so an old snapshot costs no extra calls.
  const base = readBase(dir, identifier, config)
  const summary = descriptionMode(config) === 'summary'
  for (let sub of (plan.subIssues && plan.subIssues.update) || []) {
    const streams = base && base.subIssueStreams
    const compare = sub.goal != null && streams && streams[String(sub.id)]
    // Summary mode always reads the live body: the block is spliced into it.
    if (compare || (summary && sub.goal != null)) {
      const before = await adapter.readIssue(sub.id)
      sub = spliced(sub, 'goal', before, config, sub.id, lines)
      // The same exemption as the spec issue: a body that already holds this
      // write is a failed attempt's, not a teammate's.
      if (compare && remoteSubIssueEdited(base, sub.id, before, config) === true && remoteHoldsBody(before, sub.goal, config) !== true) {
        lines.push(ops.remoteEditedLine(sub.id))
      }
    }
    await ops.updateSubIssue(sub)
    if (sub.state != null) sent.subIssues.add(String(sub.id))
    result.subIssues[sub.ref || refById.get(String(sub.id)) || sub.id] = sub.id
    lines.push(`  sub-issue updated: ${sub.id}`)
  }

  // 5b. Retire an epic's leftover phase sub-issues (spec feat-epic-migration,
  // Decision 2). Never fatal: a tracker without the seam names the ids once and
  // they are forgotten — the line is the record; a retire that FAILS keeps its
  // id in the snapshot, so the next push tries again.
  const keepSubIssues = []
  const retire = (plan.subIssues && plan.subIssues.retire) || []
  if (retire.length && typeof ops.retireSubIssue !== 'function') {
    lines.push(`  this tracker cannot retire sub-issues here — close by hand: ${retire.join(', ')}`)
  } else {
    for (const id of retire) {
      try {
        await ops.retireSubIssue(id)
        lines.push(`  sub-issue retired: ${id} (no phase claims it on an epic)`)
      } catch (error) {
        keepSubIssues.push(id)
        lines.push(`  ?? retire ${id}: ${String((error && error.message) || error).split('\n')[0]}`)
      }
    }
  }

  // 6. Read back what the tracker stored and run the SAME check verify runs.
  const stored = { issue: undefined, subIssues: {} }
  if (result.issue) {
    const back = await adapter.readIssue(result.issue.id)
    if (back && typeof back.description === 'string') stored.issue = back.description
  }
  for (const [ref, id] of Object.entries(result.subIssues)) {
    const back = await adapter.readIssue(id)
    if (back && typeof back.description === 'string') stored.subIssues[ref] = back.description
  }
  const verify = helpers.verifyLines(snapshotDir, config, stored, result.issue ? result.issue.identifier : identifier)
  lines.push(...verify.map((l) => `  ${l}`))
  const lost = verify.some((l) => l.includes('!!') || l.includes('??'))

  // 7. Record the snapshot from the now-stamped files, so the next push is empty.
  const file = recordPush({ dir, snapshotDir, identifier: helpers.specIdentifier(snapshotDir, config), config, sent, keepSubIssues })
  // A repo path, `/`-separated on every platform — the form every other
  // spec path in this output takes.
  const snapshotPath = path.relative(dir, file).split(path.sep).join('/')
  lines.push(`  snapshot: ${snapshotPath}`)
  if (heldState) lines.push(`  state held: ${identifier} → ${heldState} waits for the merge — /spec-complete sends it with --send-held`)
  if (fellBack) {
    lines.push(`  !! nothing was held for ${identifier} — sent the whole plan; ${snapshotPath} now differs from the merged copy`)
  }
  return { result, lines, lost }
}

/**
 * Under `mapping.description: "summary"` the planned body is the block alone,
 * and the write must be the block SPLICED into what the tracker holds, so the
 * team's text around it survives. `spec` mode returns the payload untouched.
 *
 * A damaged block (a delimiter someone edited) is cannot-tell: the body is
 * left out of the write entirely and the run says so. Guessing the edges would
 * eat the team's text, and prepending would leave two blocks.
 */
function spliced(payload, key, live, config, label, lines) {
  if (descriptionMode(config) !== 'summary' || payload[key] == null) return payload
  const hook = config && config.remote && config.remote.description
  const current = live && typeof hook === 'function' ? hook(live) : live ? live.description : undefined
  // Nothing read back is not an empty body: write nothing rather than guess.
  if (typeof current !== 'string') {
    lines.push(`  ?? ${label}: could not read its body — summary block not written`)
    return { ...payload, [key]: undefined }
  }
  const next = spliceBlock(current, payload[key], config)
  if (next == null) {
    lines.push(`  !! ${label}: its summary block's delimiters were edited — block not written; repair them and re-push`)
    return { ...payload, [key]: undefined }
  }
  return { ...payload, [key]: next }
}

// The phase file a sub-issue ref names — the ref is the phase-file basename.
function resolvePhaseFileIn(snapshotDir, ref) {
  const want = String(ref).replace(/\.md$/, '')
  return listPhaseFiles(snapshotDir).find((f) => f.replace(/\.md$/, '') === want) || null
}

/**
 * `--hold-state` / `--send-held` as every provider's `apply` reads them: one
 * spec, one of the two, never both. Returns `{ holdState, sendHeld }`, or
 * `{ error }` for the provider to print and exit 1 on.
 */
function heldFlags(flags, program) {
  const holdState = !!(flags && flags.holdState)
  const sendHeld = !!(flags && flags.sendHeld)
  if (holdState && sendHeld) return { error: `${program} apply: --hold-state and --send-held are two runs, not one` }
  if ((holdState || sendHeld) && flags.all != null) {
    return { error: `${program} apply --all: --hold-state and --send-held act on one spec at a time` }
  }
  return { holdState, sendHeld }
}

/**
 * What the MCP transport adds to its "nothing written" note, so the hand-applied
 * push ends with the same snapshot the API path would record. Null when neither
 * flag is set.
 */
function heldOverMcp({ holdState, sendHeld }, program) {
  if (holdState) {
    return (
      "  --hold-state: apply the plan WITHOUT the spec issue's state, then record with\n" +
      `  \`${program} record <spec> --held\` — /spec-complete sends the state after the merge.`
    )
  }
  if (sendHeld) {
    return (
      "  --send-held: if `plan` is empty, send the spec issue's state alone and record\n" +
      '  nothing — the merged snapshot already says it. If it is not, /spec-pr\n' +
      '  held nothing: apply it whole and record as usual.'
    )
  }
  return null
}

module.exports = { applySpecPlan, heldFlags, heldOverMcp }
