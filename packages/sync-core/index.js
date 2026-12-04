'use strict'

/**
 * Provider-neutral one-way sync engine (repo → tracker).
 *
 * Every function is parameterised by a plain `config` object — it knows nothing
 * about any specific tracker. The repo is the source of truth: the engine builds
 * a local projection, diffs it against a committed last-pushed snapshot
 * (`planChanges`), and returns a create/update plan the provider skill applies
 * over its API. No remote content is read for CONTENT: nothing the tracker holds
 * ever feeds the projection, the snapshot, or a repo file. `compareStored` is the
 * one function that looks at a tracker value, and it only checks that what was
 * stored matches what was sent — it merges nothing (see `src/verify.js`).
 */

const { ownsField, ownershipOf, normalizeLocal, LIFECYCLE_BUCKETS, lintPhases, readSnapshot, parseFrontmatter, remoteWorkflowState, remoteStateReading, stateNamesFor, titleFromText, validateStates, stateSuggestions, effectiveStates, specHeaders, parseWaitsOn, linkedIncident, linkedEpic, phaseModeFor } = require('./src/normalize.js')
const { planChanges, snapshotOf, isEmptyPlan, hashField, stableStringify, remoteDescriptionEdited, remoteSubIssueEdited, remoteHoldsBody } = require('./src/compare.js')
const { readBase, writeBase } = require('./src/base.js')
const { push, recordPush, projectionOf } = require('./src/push.js')
const { writeFrontmatter, deleteFrontmatter, stampSubIssueId, stampIssueId, findPhaseFileByTitle, listPhaseFiles } = require('./src/write.js')
const { detectLegacyMirror } = require('./src/legacy.js')
const { compareStored, stream } = require('./src/verify.js')
const { descriptionMode, delimitersFor, blockOf, wrapBlock, spliceBlock, comparableDescription, progressOf, DELIMITERS } = require('./src/summary.js')
const { identityDialect, dialectOf } = require('./src/dialect.js')
const { fieldsOf } = require('./src/fields.js')
const { renderTaskBlock, findTaskBlocks, wrapEmphasisAware, collapseHyphenAware, inferWidth, fenceMask, DEFAULT_WIDTH } = require('./src/task-block.js')
const { parseManualSteps } = require('./src/manual-steps.js')
const { planRetarget, applyRetarget, deriveRecordedKey, isEmptyRetarget, dirtyPaths } = require('./src/retarget.js')

module.exports = {
  ownsField,
  ownershipOf,
  normalizeLocal,
  // Exported for `spec-sync list`: an `inline`-mode spec has no phase sub-issues
  // to read, so the listing must resolve the mode rather than assume `subissue`.
  phaseModeFor,
  lintPhases,
  readSnapshot,
  parseFrontmatter,
  projectionOf,
  planChanges,
  snapshotOf,
  isEmptyPlan,
  push,
  recordPush,
  remoteWorkflowState,
  remoteStateReading,
  stateNamesFor,
  titleFromText,
  validateStates,
  stateSuggestions,
  effectiveStates,
  specHeaders,
  parseWaitsOn,
  linkedIncident,
  linkedEpic,
  hashField,
  stableStringify,
  readBase,
  writeBase,
  writeFrontmatter,
  deleteFrontmatter,
  stampSubIssueId,
  stampIssueId,
  findPhaseFileByTitle,
  listPhaseFiles,
  detectLegacyMirror,
  compareStored,
  // The summary block: what a ticket carries under `mapping.description:
  // "summary"`, and the splice that writes it beside the team's own text.
  descriptionMode,
  delimitersFor,
  blockOf,
  wrapBlock,
  spliceBlock,
  comparableDescription,
  // How far along a spec is, from its own checkboxes (null: no checkboxes).
  progressOf,
  DELIMITERS,
  // The tolerant reduction behind both `compareStored` and the snapshot's
  // `descriptionStream` hash — exported so a provider can reduce a read-back the
  // same way rather than writing a second one that disagrees.
  stream,
  // Did someone else edit the tracker's description since the last push?
  // Three-valued; `null` is cannot-tell and must never be reported as drift.
  remoteDescriptionEdited,
  remoteSubIssueEdited,
  remoteHoldsBody,
  // Provider seams: the frontmatter field vocabulary and the markdown dialect
  // a provider's config supplies (`config.fields` / `config.dialect`).
  fieldsOf,
  identityDialect,
  dialectOf,
  // The lifecycle buckets, exported once so providers and tests stop growing
  // private copies (the tracker-free common package keeps its own — it cannot
  // depend on this package).
  LIFECYCLE_BUCKETS,
  // Task-block helpers a provider's own text tooling builds on (the Linear
  // sanitiser reflows emphasis-aware with these).
  renderTaskBlock,
  findTaskBlocks,
  wrapEmphasisAware,
  collapseHyphenAware,
  inferWidth,
  fenceMask,
  DEFAULT_WIDTH,
  // A phase file's `## Manual steps` section, for the skills' listing.
  parseManualSteps,
  planRetarget,
  applyRetarget,
  deriveRecordedKey,
  isEmptyRetarget,
  dirtyPaths,
}
