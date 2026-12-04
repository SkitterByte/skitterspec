---
github_issue_id: "#449"
---

# Phase 2 — Encode on send, accuse on compare, repair on re-push ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** placeholders reach Boards intact, a dropped one fails verify, and an
already-mirrored spec is repaired by an ordinary push. Proven by
`placeholder.test.js` going green.

## Tasks

- [x] Add `encodeForSend` to sync-core's dialect (`src/dialect.js`, identity
      default, documented in the header) and apply it to the final issue
      description and every sub-issue body at the end of `normalizeLocal`,
      before anything is hashed.
- [x] Implement it in the Azure dialect: encode a tag-opening `<` (followed by
      a letter, `/` or `?`) as `&lt;`, the same in every context
      (Decision 4).
- [x] Remove the tag strip from `azureCanonicalForCompare` but keep the entity
      decode. Rewrite its comment, replacing the old BLIND SPOT note with what
      could fool the check now.
- [x] Rewrite the fixtures that model Azure as stripping on a clean round trip
      (`azureStores` in `dialect.test.js`, `boardsStored` in
      `manual-steps.test.js`). They now encode first and keep stripping only
      what Azure would still strip.
- [x] Drop the `{ todo: RED }` flag from the two red tests in
      `placeholder.test.js`; they must pass outright.
- [x] Extend `placeholder.test.js`:
  - [x] **Stays silent:** `<name>` in prose and in a code span, sent through
        `encodeForSend`, then Azure's stored form, then the read-path decode,
        compares `ok: true`.
  - [x] **Repair:** a snapshot recorded from the pre-fix projection (identity
        encode) plus the Azure dialect plans a description update.
  - [x] **Upgrade stays silent:** a pre-fix `descriptionStream` against today's
        lossy stored text gives `remoteDescriptionEdited` `false`, for tokens
        the old compare also stripped. A token it missed (`<level|x.y.z>`)
        gives the same answer before and after the fix.
  - [x] **Untouched:** `a < b`, `<=` and the comment delimiters pass through
        `encodeForSend` byte-identical.
- [x] Update `docs/azure-boards.html` (the verify row and the dialect notes),
      then `node scripts/docs-freshness.js verify azure-boards`.
- [x] Add `packages/sync-core/test/encode-for-send.test.js`: the hook is
      identity by default, runs once and last on every body, and changes the
      snapshot hash.
- [x] `pnpm build` (vendor copies), then `pnpm test`, green.

## Manual steps

- [x] From the ereqs checkout's root, re-push the spec that showed the loss
      with this branch's built CLI. Confirm it updates AB#1272 and that verify
      prints no `character(s) lost`:

  ```sh
  AB=/Users/reubengreaves/code/skitterspec-wt/azure-placeholder-stripping/packages/skitterspec-azure-boards/bin/skitterspec-azure-boards.js
  node $AB spec-sync states --json > /tmp/ab-states.json
  node $AB spec-sync plan chore-release-changed-products --workspace-states /tmp/ab-states.json --json > /tmp/ab1272.plan.json
  node $AB spec-sync apply chore-release-changed-products --plan /tmp/ab1272.plan.json
  ```

- [x] Open AB#1272 in the Boards UI and confirm
      `release.cjs --changed --<product> <level|x.y.z> [--skip <p>]` reads in full.
