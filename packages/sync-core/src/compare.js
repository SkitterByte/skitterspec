'use strict'

/**
 * One-sided change detection for one-way sync (repo → tracker).
 *
 * The repo is the source of truth; Linear is a generated mirror. We never read
 * remote content. Instead we record a **last-pushed snapshot** — a content hash
 * per object — and diff the current local projection against it:
 *
 *   - an item with no id            → CREATE (never pushed)
 *   - an item whose hash changed    → UPDATE (edited since last push)
 *   - an item whose hash matches    → skip (unchanged)
 *
 * `planChanges(projection, snapshot)` returns the create/update plan the push
 * skill applies over MCP; `snapshotOf(projection)` is what we record afterwards.
 *
 * Pure and deterministic: hashes are a sorted-key JSON → SHA-1, so key order and
 * null/undefined never cause a false diff. No Date.now()/Math.random().
 */

const { createHash } = require('node:crypto')
// The tolerant reduction `verify.js` already uses to tell the tracker's own
// reserialisation apart from a real edit. Imported rather than reimplemented:
// two reductions that disagree would be two different answers to one question.
// Dialect-parameterised: the provider's `config.dialect` names the transforms.
const { stream } = require('./verify.js')
const { comparableDescription } = require('./summary.js')

// Deterministic JSON: object keys sorted recursively; array order preserved.
// undefined normalises to null.
function stableStringify(value) {
  if (value === undefined || value === null) return 'null'
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}

// Stable content hash of a value.
function hashField(value) {
  return createHash('sha1').update(stableStringify(value)).digest('hex')
}

// --- content hashes (id / local handles excluded, so they never affect the
//     diff — an id stamped in after a create must not read as an edit) ---------

// The spec ISSUE fields the repo owns and pushes: prose + workflow state.
// Priority, labels, cycles and comments are Linear-native triage — one-way sync
// neither pushes nor reads them, so a PM's triage is never clobbered.
//
// The COMBINED hash, retained for snapshots written before the fields were split
// (and read by any older CLI still pointed at this repo). New pushes diff
// `issueFields` below; this stays so neither direction breaks on the other.
function specIssueHash(p) {
  return hashField({ description: p.description ?? null, state: p.status ?? null })
}

// Per-field hashes of the same two values.
//
// They are hashed SEPARATELY because skitterspec tells the tracker about its
// own transitions and nothing else. The description is resent whenever it
// changes; the state only when the spec itself moves. Welding the two meant any
// prose edit re-emitted the state and dragged back an issue someone had moved
// on the tracker — which is theirs to do. Diffing them apart is what lets a
// push touch the description without re-asserting a state.
function specIssueFieldHashes(p, config) {
  const hashes = {
    description: hashField(p.description ?? null),
    state: hashField(p.status ?? null),
  }
  // ONLY WHEN THE FIELD IS IN PLAY. A repo that has not opted `assignee` into
  // `sync.fieldOwnership` must not accumulate assignee hashes in its snapshots —
  // "the feature is inert" has to include the files it writes, or opting in later
  // would find a history of hashes it never agreed to.
  if (p.assignee !== undefined) hashes.assignee = hashField(p.assignee ?? null)

  // A SECOND HASH OF THE SAME TEXT, answering a different question.
  //
  // `description` above decides what to PUSH: it is exact, because any
  // difference between the repo and what the repo last sent is a difference the
  // repo should send again. This one decides whether SOMEBODY ELSE has been
  // here, and for that exactness is precisely wrong — the tracker reserialises
  // markdown on save (bullets rewritten, ordered lists renumbered, table
  // separators collapsed), so comparing the exact hash against a read-back would
  // report a human edit on every intact mirror in the workspace.
  //
  // So it hashes the `stream` reduction instead: word characters only, which is
  // what `compareStored` already compares and what makes every benign transform
  // invisible. The cost is the mirror image — an edit consisting ONLY of
  // punctuation or formatting is invisible here too — and that is the right way
  // round: the unknown case goes to the branch that says nothing rather than the
  // one that accuses (`.claude/rules/negative-checks.md` rule 4).
  //
  // It is recorded and never planned on. `issueChanges` reads `description`,
  // `state` and `assignee` by name and never iterates this object, so adding a
  // key here cannot make a push pending — there is a test for exactly that.
  hashes.descriptionStream = hashField(stream(p.description ?? '', config))
  return hashes
}

/**
 * Has the tracker's copy of the description been edited by someone other than
 * this repo, since the last push?
 *
 * THREE ANSWERS, and the third is the point: `true`, `false`, and `null` for
 * cannot-tell. Only `true` may be reported to a user, because only `true` is
 * evidence. The three cannot-tells, each an absence that proves nothing:
 *
 *   - no `issueFields.descriptionStream` in the snapshot. EVERY snapshot written
 *     before this function existed lacks it, so reading that absence as evidence
 *     would accuse every spec in every repo on the first run after an upgrade.
 *     This is the blind spot that matters most here.
 *   - no `description` key on the remote object. The caller did not ask the
 *     tracker for it, or could not.
 *   - a `description` that is not a string. The same blind spot `compareStored`
 *     documents: a value the caller never fetched is indistinguishable from one
 *     the tracker really holds empty.
 *
 * Pure: no I/O, no clock, no randomness.
 *
 * @param {object|null} snapshot  the committed last-pushed snapshot
 * @param {object|null} remote    what the tracker currently holds for the issue
 * @returns {boolean|null}
 */
function remoteDescriptionEdited(snapshot, remote, config) {
  const fields = snapshot && snapshot.issueFields
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return null
  const recorded = fields.descriptionStream
  if (typeof recorded !== 'string' || !recorded) return null

  if (!remote || typeof remote !== 'object') return null
  // A provider whose remote shape differs supplies `config.remote.description`.
  const hook = config && config.remote && config.remote.description
  const raw = typeof hook === 'function' ? hook(remote) : 'description' in remote ? remote.description : undefined
  // In summary mode only the block is the repo's: text around it is the team's
  // and is never drift. A block that is missing or damaged is cannot-tell.
  const text = comparableDescription(raw, config)
  if (typeof text !== 'string') return null

  return hashField(stream(text, config)) !== recorded
}

/**
 * The same question for one phase SUB-ISSUE: has its body been edited on the
 * tracker since the last push? It matters most where the tracker renders a
 * phase's task list as clickable boxes — GitHub does — because ticking one
 * there is an edit the next push replaces.
 *
 * The same three answers and the same cannot-tells as above, plus one of its
 * own: no `subIssueStreams` in the snapshot, or none for this id. Every
 * snapshot written before this existed lacks it, and a phase whose body was
 * never sent (no goal) has nothing recorded.
 *
 * @param {object|null} snapshot  the committed last-pushed snapshot
 * @param {string} id             the sub-issue's id as the snapshot keys it
 * @param {object|null} remote    what the tracker currently holds for it
 * @returns {boolean|null}
 */
function remoteSubIssueEdited(snapshot, id, remote, config) {
  const streams = snapshot && snapshot.subIssueStreams
  if (!streams || typeof streams !== 'object' || Array.isArray(streams)) return null
  const recorded = streams[String(id)]
  if (typeof recorded !== 'string' || !recorded) return null
  return remoteDescriptionEdited({ issueFields: { descriptionStream: recorded } }, remote, config)
}
/**
 * Does the tracker ALREADY hold `body` — the body this push is about to write?
 * Compared exactly as `remoteDescriptionEdited` compares, so a tracker's
 * reserialisation and a summary block spliced among the team's text both read
 * as the same body.
 *
 * It is what keeps a retried push from accusing the tracker
 * (bug-partial-apply-phantom-edit): a push that wrote a body and then failed
 * before recording its snapshot leaves the snapshot describing the body from
 * BEFORE the write, so the retry sees a difference. Where the difference is
 * exactly what the retry would write, the edit was this push's own.
 *
 * WHAT WOULD FOOL THIS: a teammate who, by hand, typed exactly the body the
 * repo was about to send. Then there is nothing of theirs to overwrite, so
 * staying silent loses nothing.
 *
 * `null` when it cannot tell (no body to compare, or a remote with none).
 */
function remoteHoldsBody(remote, body, config) {
  if (typeof body !== 'string' || !body) return null
  const mine = comparableDescription(body, config)
  if (typeof mine !== 'string') return null
  const recorded = hashField(stream(mine, config))
  const edited = remoteDescriptionEdited({ issueFields: { descriptionStream: recorded } }, remote, config)
  return edited === null ? null : !edited
}

// A phase SUB-ISSUE: its name, goal and state (all repo-owned).
const subIssueHash = (s) => hashField({ name: s.name ?? null, goal: s.goal ?? null, state: s.state ?? null })

/**
 * The snapshot to commit after a successful push: the spec-issue hash plus a
 * content hash per sub-issue that currently has an id. Create items (id == null)
 * aren't recorded until the skill stamps their returned id and the next
 * projection includes it.
 */
function snapshotOf(projection, config) {
  const p = projection || {}
  const byId = (arr, hash) => {
    const out = {}
    for (const item of arr || []) if (item && item.id != null) out[String(item.id)] = hash(item)
    return out
  }
  return {
    // Both shapes are written: `issueFields` is what a current push diffs, and
    // `issue` keeps a snapshot readable by anything still expecting the combined
    // hash. Cheap insurance — two SHA-1s of text already in hand.
    issue: specIssueHash(p),
    issueFields: specIssueFieldHashes(p, config),
    subIssues: byId(p.subIssues, subIssueHash),
    // Recorded and never planned on, like `descriptionStream`: `planChanges`
    // reads `subIssues` by name, so this key cannot make a push pending. Only a
    // phase whose body is actually sent (a string goal) gets one.
    subIssueStreams: byId(
      (p.subIssues || []).filter((s) => s && typeof s.goal === 'string'),
      (s) => hashField(stream(s.goal, config)),
    ),
  }
}

/**
 * The `stateNames` record for a snapshot: the tracker state name each item was
 * last SENT, `{ issue, subIssues: { <id>: name } }`, or null when there is
 * nothing to record (no provider hook, nothing ever sent).
 *
 * An item this push sent a state for (`sent`) records today's resolution. Any
 * other item keeps the name the previous snapshot had for it, or gets none —
 * the absence `planChanges` reads as cannot-tell. Writing today's name for an
 * item that was not sent would record a claim about the tracker nobody made.
 *
 * @param {object} projection  the projection, carrying `stateName`s
 * @param {object|null} previous  the snapshot being replaced
 * @param {{ issue?: boolean, subIssues?: Set<string> }|null} sent
 */
function stateNamesRecord(projection, previous, sent) {
  const p = projection || {}
  const before = (previous && previous.stateNames) || {}
  const beforeSubs = before.subIssues || {}
  const sentSubs = (sent && sent.subIssues) || new Set()
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)
  const out = { subIssues: {} }
  if (sent && sent.issue && p.stateName !== undefined) out.issue = p.stateName
  else if (has(before, 'issue')) out.issue = before.issue
  for (const s of p.subIssues || []) {
    if (!s || s.id == null) continue
    const id = String(s.id)
    if (sentSubs.has(id) && s.stateName !== undefined) out.subIssues[id] = s.stateName
    else if (has(beforeSubs, id)) out.subIssues[id] = beforeSubs[id]
  }
  if (!has(out, 'issue') && !Object.keys(out.subIssues).length) return null
  return out
}

/**
 * The `placement` record for a snapshot: the place this push SENT, or the one
 * the previous snapshot had when this push sent none, or undefined. The same
 * rule as `stateNamesRecord` — recording a place nobody wrote would claim the
 * tracker holds it.
 */
function placementRecord(projection, previous, sent) {
  const p = projection || {}
  if (sent && sent.placement && p.placement !== undefined) return p.placement
  return previous && typeof previous.placement === 'string' ? previous.placement : undefined
}

// Has the state an unchanged item maps to moved under it — a state-map edit in
// the config rather than a move of the spec? Only a RECORDED name can say: an
// item with none is cannot-tell and plans nothing, so an upgrade or a config
// change never turns into a workspace-wide resend. A bucket that now sends no
// state (`null`) has nothing to resend.
function remapped(recorded, current) {
  if (recorded === undefined || current === undefined || current === null) return false
  return recorded !== current
}

/**
 * Diff the local projection against the last-pushed snapshot.
 * @returns {{ issue?: object, subIssues: {create,update} }}
 *   `unstamped` (when present) lists phases whose stamp is missing while the
 *   snapshot still remembers an unminted-for id — ambiguous, so neither created
 *   nor updated. create items carry a `ref` (local handle) and no id; update items carry both
 *   — the `ref` because the read-back check matches sub-issues to phases BY ref,
 *   and an update with only an id makes every one of them look unmatched.
 *   `plan.issue` (when present) is the spec issue's description + state; the push
 *   skill applies its provider's project/grouping choice on top of it.
 */
function planChanges(projection, snapshot, { linked = false, epic = false } = {}) {
  const p = projection || {}
  const snap = snapshot || {}
  const snapS = snap.subIssues || {}
  const names = snap.stateNames || {}
  const recordedSub = (id) =>
    names.subIssues && Object.prototype.hasOwnProperty.call(names.subIssues, id) ? names.subIssues[id] : undefined

  // Ids the last push minted that no phase claims any more. A phase file's stamp
  // is the only link back to its sub-issue, and it lives in frontmatter — so a
  // whole-file rewrite, a hand edit or a bad merge drops it while the sub-issue
  // carries on existing. This snapshot is the only memory that it was ever
  // minted, and nothing else in the push path re-reads the tracker.
  const claimed = new Set()
  for (const s of p.subIssues || []) if (s.id != null) claimed.add(String(s.id))
  const unclaimed = Object.keys(snapS).filter((id) => !claimed.has(id))

  const subIssues = { create: [], update: [] }
  const unstamped = []
  for (const s of p.subIssues || []) {
    if (s.id == null) {
      // THREE STATES, NOT TWO. "No stamp" means "new phase" only when every id
      // the snapshot remembers is still claimed. With an unclaimed id sitting
      // beside an unstamped phase the two readings — a new phase, and a phase
      // whose stamp was lost — are indistinguishable from here, so this routes to
      // the harmless branch and mints nothing. Being wrong this way costs a
      // re-stamp; the other way cost a duplicate sub-issue and a manual cancel.
      if (unclaimed.length) {
        unstamped.push({ ref: s.ref, name: s.name, candidates: unclaimed.slice() })
      } else {
        subIssues.create.push({ ref: s.ref, name: s.name, goal: s.goal, state: s.state })
      }
    } else if (snapS[String(s.id)] !== subIssueHash(s)) {
      const update = { ref: s.ref, id: s.id, name: s.name, goal: s.goal, state: s.state }
      // No hash on record for an id the spec carries: the snapshot was lost or
      // predates it, so this is a resend, not a move the spec made.
      if (snapS[String(s.id)] === undefined) update.stateResend = 'unknown'
      subIssues.update.push(update)
    } else if (remapped(recordedSub(String(s.id)), s.stateName)) {
      // STATE ONLY: the phase itself is unchanged, so its title and body stay
      // as they are on the tracker.
      subIssues.update.push({ ref: s.ref, id: s.id, state: s.state, stateResend: 'remap' })
    }
  }

  // AN EPIC'S UNCLAIMED IDS ARE LEFTOVERS, NOT LOST STAMPS. An epic has no
  // phases by construction (spec feat-epics, Decision 1), so every sub-issue the
  // snapshot remembers belongs to the plan spec it was converted from — a
  // positive signal. On any other kind an unclaimed id stays the ambiguity it
  // is above, and nothing is retired (spec feat-epic-migration, Decision 2).
  if (epic && unclaimed.length) subIssues.retire = unclaimed.slice()

  // PLACEMENT: where the items belong (Azure's area path). Sent when the
  // project places specs and the place differs from the one last sent. An
  // unrecorded place on a linked spec is sent too: placement only comes into
  // play when the project configures it, so that first push is the move the
  // project asked for, not a guess about someone else's filing.
  const place = p.placement
  const moved = place !== undefined && snap.placement !== place
  if (place !== undefined) for (const c of subIssues.create) c.placement = place
  if (moved) {
    for (const s of p.subIssues || []) {
      if (s.id == null) continue
      const existing = subIssues.update.find((u) => String(u.id) === String(s.id))
      if (existing) existing.placement = place
      else subIssues.update.push({ ref: s.ref, id: s.id, placement: place })
    }
  }

  const plan = { subIssues }
  if (unstamped.length) plan.unstamped = unstamped
  let issue = issueChanges(p, snap, { linked })
  if (moved) issue = { ...(issue || {}), placement: place }
  if (issue) plan.issue = issue
  return plan
}

/**
 * What changed about the spec issue itself — `{description}`, `{state}`, or
 * both, or null when neither did.
 *
 * Three states, not two: a snapshot may carry the split hashes, only the old
 * combined one, or nothing at all. Only the first can say which field moved.
 *
 * The other two are UNKNOWN, and route to the harmless branch — today's welded
 * behaviour, sending both fields. Sending a state that did not change is
 * redundant; withholding one that did would leave the mirror silently stale, and
 * that is the failure worth avoiding. The push rewrites the snapshot in the new
 * shape, so a spec passes through `unknown` exactly once.
 */
function issueChanges(projection, snapshot, { linked = false } = {}) {
  const p = projection || {}
  const snap = snapshot || {}
  const both = () => {
    const out = { description: p.description ?? null }
    // UNDER `pull`, THE UNKNOWN PATH SENDS NO STATE. Without split hashes there
    // is no positive signal that the spec moved, and the tracker owns the state
    // — so the harmless reading of "cannot tell" flips: re-asserting would drag
    // back a ticket someone moved on the board. Only a CREATE still sends it,
    // because an issue with no state yet gets its first one from the repo.
    // `linked` is what tells the two apart: an adopted issue has no snapshot
    // either, and its board status is a person's, not ours.
    if (!p.statePulled || !linked) out.state = p.status ?? null
    // A linked issue with no split hashes is a resend: nothing says the spec
    // moved, so the apply must not drag the issue out of a later state.
    if (linked && out.state != null) out.stateResend = 'unknown'
    // ASSERT, NEVER CLEAR, on this path. There are no split hashes here, so
    // whether an assignee was ever pushed is unknown — and the harmless reading
    // of "unknown" is to send one we have and stay silent about one we don't.
    if (p.assignee != null) out.assignee = p.assignee
    return out
  }

  const fields = snap.issueFields
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
    // No split hashes recorded: an old snapshot, or no snapshot at all (a
    // create, which needs both fields anyway).
    if (snap.issue !== specIssueHash(p)) return both()
    // Description and state are unchanged — but the COMBINED HASH SAYS NOTHING
    // ABOUT THE ASSIGNEE, which was never one of its inputs. Absence of evidence
    // again, and the two directions are not equally safe: asserting an assignee
    // the repo actually recorded costs one redundant write, while staying quiet
    // would strand it until some unrelated prose edit happened to push. Clearing
    // is still never guessed at. The push rewrites the snapshot in the split
    // shape, so a spec passes through here exactly once.
    return p.assignee != null ? { assignee: p.assignee } : null
  }

  const want = specIssueFieldHashes(p)
  const changed = {}
  if (fields.description !== want.description) changed.description = p.description ?? null
  if (fields.state !== want.state) changed.state = p.status ?? null
  else if (!p.statePulled && remapped(snap.stateNames && snap.stateNames.issue, p.stateName)) {
    // The tracker owns a pulled state, so a remap never re-asserts it there.
    changed.state = p.status ?? null
    changed.stateResend = 'remap'
  }

  // ASSIGNEE — AN ABSENT SNAPSHOT KEY MEANS "NEVER PUSHED", NOT "WAS NULL".
  //
  // What would fool this check: every spec linked before assignee existed has a
  // snapshot with no `assignee` key, and so does every spec in a repo that never
  // opted the field in. Read that absence as `null` and the first push after
  // upgrade computes null → null → "unchanged"… except where a PM had assigned
  // the issue in Linear, which the repo would then silently clear. The bill for
  // getting this wrong is somebody else's triage, workspace-wide, in one command.
  //
  // So absence is routed to the harmless branch: assert an assignee we actually
  // have, and never send a clear at something we never set.
  // (`.claude/rules/negative-checks.md` — prefer a positive signal to an absence,
  // and bias the unknown case toward inaction.)
  if (want.assignee !== undefined) {
    if (fields.assignee === undefined) {
      if (p.assignee != null) changed.assignee = p.assignee
    } else if (fields.assignee !== want.assignee) {
      // A recorded hash IS a positive signal that the repo pushed this field
      // before, so a change to null here is a retraction of our own assignment
      // rather than a guess at someone else's.
      changed.assignee = p.assignee ?? null
    }
  }

  return Object.keys(changed).length ? changed : null
}

// True when a plan would push nothing.
function isEmptyPlan(plan) {
  const retire = plan.subIssues.retire || []
  return !plan.issue && !plan.subIssues.create.length && !plan.subIssues.update.length && !retire.length
}

module.exports = {
  planChanges,
  remoteDescriptionEdited,
  remoteSubIssueEdited,
  remoteHoldsBody,
  issueChanges,
  specIssueFieldHashes,
  snapshotOf,
  stateNamesRecord,
  placementRecord,
  isEmptyPlan,
  hashField,
  stableStringify,
  specIssueHash,
  subIssueHash,
}
