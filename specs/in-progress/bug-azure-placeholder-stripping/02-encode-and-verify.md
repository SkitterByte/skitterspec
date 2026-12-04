---
github_issue_id: "#449"
---

# Phase 2 — Encode on send, accuse on compare, repair on re-push ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** placeholders reach Boards intact, a dropped one fails verify, and an
already-mirrored spec is repaired by an ordinary push. Proven by
`placeholder.test.js` going green.

## Tasks

- [ ] Add `encodeForSend` to sync-core's dialect (`src/dialect.js`, identity
      default, documented in the header) and apply it to the final issue
      description and every sub-issue body at the end of `normalizeLocal`,
      before anything is hashed.
- [ ] Implement it in the Azure dialect: encode a tag-opening `<` (followed by
      a letter, `/` or `?`) with phase 1's per-context choice for prose, code
      spans and fenced blocks.
- [ ] Remove the tag strip from `azureCanonicalForCompare` but keep the entity
      decode. Rewrite its comment, replacing the old BLIND SPOT note with what
      could fool the check now.
- [ ] Rewrite the fixtures that model Azure as stripping on a clean round trip
      (`azureStores` in `dialect.test.js`, `boardsStored` in
      `manual-steps.test.js`). They now encode first and keep stripping only
      what Azure would still strip.
- [ ] Drop the `{ todo: RED }` flag from the two red tests in
      `placeholder.test.js`; they must pass outright.
- [ ] Extend `placeholder.test.js`:
  - [ ] **Stays silent:** `<name>` in prose and in a code span, sent through
        `encodeForSend`, then Azure's stored form, then the read-path decode,
        compares `ok: true`.
  - [ ] **Repair:** a snapshot recorded from the pre-fix projection (identity
        encode) plus the Azure dialect plans a description update.
  - [ ] **Upgrade stays silent:** a pre-fix `descriptionStream` against today's
        lossy stored text gives `remoteDescriptionEdited` `false`.
  - [ ] **Untouched:** `a < b`, `<=` and the comment delimiters pass through
        `encodeForSend` byte-identical.
- [ ] Update `docs/azure-boards.html` (the verify row and the dialect notes),
      then `node scripts/docs-freshness.js verify azure-boards`.
- [ ] `pnpm build` (vendor copies), then `pnpm test`, green.

## Manual steps

- [ ] With the built package linked into ereqs, re-push the spec that showed
      the loss and confirm verify prints no lost characters:

  ```sh
  pnpm exec skitterspec spec-sync apply chore-release-changed-products
  ```

- [ ] Open AB#1272 in the Boards UI and confirm
      `release.cjs --changed --<product> <level|x.y.z> [--skip <p>]` reads in full.
