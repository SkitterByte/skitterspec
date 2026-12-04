---
github_identifier: "#447"
github_url: "https://github.com/SkitterByte/skitterspec/issues/447"
---

# Bug: Azure Boards push silently drops every `<placeholder>`

> **Type:** Bug
> **Name:** bug-azure-placeholder-stripping (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/447
> **Author:** Reuben Greaves
> **Raised:** 2026-12-04
> **Area:** packages/sync-core/src/dialect.js, packages/sync-core/src/normalize.js, packages/azure-boards/src/dialect.js, packages/azure-boards/test/, scripts/spikes/azure-placeholder-encoding.js, docs/azure-boards.html
> **Docs:** azure-boards

## Summary

Pushing a spec to Azure Boards loses every placeholder shaped like an HTML tag
(`<name>`, `<select>`, `<level|x.y.z>`), and verify reports the mirror as intact.
After the fix, placeholders reach Boards and show in its UI. A dropped one fails
verify, and the next ordinary push repairs every affected mirror.

## Symptom

> `@skitterbyte/skitterspec-azure-boards` 5.4.2 sends spec markdown to Azure
> verbatim. Azure's sanitiser deletes anything shaped like an HTML tag, even
> inside backtick code spans: `<product>`, `<name>`, `<level|x.y.z>`. The
> mirror reads wrong. For example,
> `` `release.cjs --changed --<product> <level|x.y.z> [--skip <p>]` `` is
> stored as `` `release.cjs --changed --  [--skip ]` ``.

Live: `spec-sync apply chore-release-changed-products` on AB#1272 in ereqs
printed `8 character(s) lost … sent: …cjschangedlevelxyzskipforceyespush…
stored: …cjschangedskipforceyespush…`. In ereqs, 233 of 596 Boards-linked
overviews hold at least one tag-shaped token (`<select>` 28, `<id>` 25,
`<Env>` 19, `<name>` 18, `<state>` 16, `<uuid>` 15). There is no workaround:
the repo copy is right and only the mirror is wrong.

## Root cause

Two halves. **Send:** the Azure dialect has no outbound encoding. The
projection's `<` reaches Boards raw (`packages/azure-boards/src/api.js` `itemPatch`),
and the sanitiser strips the token. **Verify:** `azureCanonicalForCompare`
(`packages/azure-boards/src/dialect.js:104`) strips `<\/?[a-zA-Z][a-zA-Z0-9-]*>`
from **both** sides, an accommodation `bug-azure-boards-adoption-fixes` made
after it saw the deletions live. Matching the sanitiser this way made verify
blind to exactly the loss it exists to catch. Only tokens the regex misses, like
`<level|x.y.z>`, still surface, and then only the first difference.

## Failing test (red)

`packages/azure-boards/test/placeholder.test.js`, run with
`node --test packages/azure-boards/test/placeholder.test.js`:

- *a stored copy missing <bucket> and <name> reports loss*: `actual: true, expected: false`
- *a code span missing <product> and <p> counts every dropped token*: `actual: 8, expected: 16`

Both carry `{ todo: RED }` until phase 2. They still run and print their
failure, but they do not fail the suite this branch commits under.

## Acceptance criteria

- A placeholder in prose, in a code span and in a fenced block shows visibly
  in the Boards UI after a push (proven by phase 1's probe and the manual
  check in phase 2).
- Verify reports a dropped placeholder as loss (proven by `placeholder.test.js`,
  the accusing tests).
- `<name>` in prose and in a code span round-trips clean through encode, then
  Azure's stored form, then compare (proven by `placeholder.test.js`, the
  stays-silent test).
- A spec whose snapshot was recorded before the fix plans a description
  update, so a plain `/spec-push` repairs its mirror (proven by
  `placeholder.test.js`, the repair test, and the live re-push of AB#1272).
- An upgrade does not accuse an intact mirror of a Boards-side edit (proven by
  `placeholder.test.js`, the upgrade stays-silent test).

## Decisions

1. **Bug, fixed on main.** It ships as a normal patch release. skitterspec's npm
   packages keep patch bumps, so there is no hotfix.
2. **Encode in a new sync-core dialect hook, `encodeForSend`.** It is identity
   by default and applied once to every final projected body (issue description
   and each phase sub-issue) at the end of `normalizeLocal`, before hashing.
   The encoded text is therefore what is hashed, so every affected spec's exact
   `description` hash changes and the next push resends it with no manual step.
   Two alternatives were rejected. Escaping inside Azure's `canonicalize` would
   miss bodies appended after it (`withInlinePhases`, `relatedIncidentLine`,
   `epicLine`). Escaping at the API boundary would leave the hashes unchanged,
   so nothing would re-push.
3. **Escape only a tag-opening `<`**, meaning one followed by a letter, `/` or
   `?`. `a < b`, `<=` and the summary `<!-- skitterspec:begin -->` delimiter
   are untouched. `>` is left alone: Azure already entity-encodes a stray `>`,
   and escaping it would break blockquotes.
4. **`&lt;` in every context, measured.** Phase 1 (AB#1322) showed that Boards
   decodes entities inside code spans and fenced blocks as well as in prose,
   so `&lt;name>` displays as `<name>` everywhere. A zero-width space and a
   backslash were both stripped, and `‹ ›` survives but is the wrong character.
   CommonMark would show `&lt;` literally inside a code span, but Boards
   departs from it here, so the encoder needs no context detection.
5. **Verify keeps decoding entities and stops stripping tags.** Decoding is
   still needed because Azure encodes specials on store and the read path
   decodes them. Stripping goes, so a lost token is lost word characters.
6. **Upgrade safety needs no migration.** Old `descriptionStream` hashes were
   taken over the stripped form, and today's lossy stored text reduces to that
   same stream under the new compare. An intact-but-lossy mirror is therefore
   not accused of a Boards-side edit. The repair comes from the exact hash
   (Decision 2).

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Dialect hook | add | `encodeForSend(text)` in sync-core, identity default |
| Azure dialect | update | implements `encodeForSend`; `canonicalForCompare` no longer strips tags |
| Projection | update | Azure description and sub-issue bodies carry encoded `<` |
| CLI command | update | `spec-sync verify` (azure) reports dropped placeholders |

## Phases

Status: ⬜ not started · 🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Measure what Boards stores and renders for each encoding | ✅ | [01-encoding-probe.md](01-encoding-probe.md) |
| 2 | Encode on send, accuse on compare, repair on re-push | ✅ | [02-encode-and-verify.md](02-encode-and-verify.md) |

## Open questions

- None.

## Changelog

- 2026-12-04 — Bug reproduced; failing test added (red). Handed off from
  `/spec` with Decisions 2–4 agreed in the grill. The fix is split into two
  phases because the code-span encoding has to be measured live first, so it
  stays red for `/spec-next`.
- 2026-12-04 — Phase 1 measured on AB#1322: `&lt;` renders as `<` in prose,
  code spans and fences, so Decision 4 is now one encoding everywhere. The
  zero-width-space, backslash and guillemet candidates were all rejected.
- 2026-12-04 — Phase 2: a token the old compare never stripped but Azure did
  (`<level|x.y.z>`) already made its mirror read as edited on Boards. That is
  a warning that never blocks `apply`, and it appears at most once: the repair
  push records a fresh snapshot. The fix neither widens nor narrows it, and a
  test pins that. Decision 6 holds for every token the old regex covered.
- 2026-12-04 — Phase 2 checked live: re-pushing chore-release-changed-products
  from ereqs updated AB#1272, verify reported `1 description(s) round-tripped
  intact`, and the Boards UI shows
  `release.cjs --changed --<product> <level|x.y.z> … [--skip <p>]` in full,
  with `<pm>` and `<version>` back in their code spans. The one-time "edited on Boards" warning
  appeared as predicted. The manual step's command was corrected to plan with
  `--workspace-states` first.
- 2026-12-04 — Completed; all phases done, tests green.
