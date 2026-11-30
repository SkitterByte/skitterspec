---
github_identifier: "#387"
github_url: "https://github.com/SkitterByte/skitterspec/issues/387"
---

# A three-letter code per project and product in session titles

> **Type:** Feature
> **Name:** feat-product-colours (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/387
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/src/env/code.js, packages/common/src/env/colour.js, packages/common/src/env/title.js, packages/common/src/env/config.js, packages/common/src/cli.js, packages/common/src/products.js, packages/common/assets/commands/spec-colour.md, docs/reference.html
> **Docs:** reference

## Summary

Session titles lead with a three-letter code for the project, or for the
product in a repo with several, in place of a coloured square:
`SKS 🔄 2/4 feat-x`. A code says which project or product a session belongs
to without having to remember which colour is which.

## Problem

Titles lead with a coloured square per project (`feat-session-title-idle`
decision 11). The square only means something to someone who remembers the
mapping, and eight squares soon run out across a machine's projects. A repo
holding several products shares one square across all of them, so a session
in one product looks like a session in another, though each product has its
own specs and releases. Products already carry a committed three-letter
`code` that `status` and `tada` print, so titles can use the same vocabulary.

## Acceptance criteria

- A session in a spec reads `<CODE> 🔄 <n>/<total> <spec>`, e.g.
  `SKS 🔄 2/4 feat-x`; finished reads `SKS ✅ feat-x`; outside a spec,
  `SKS <label>`.
- A project with nothing set gets a code derived from its name, and no two
  projects on this machine derive the same one. It never changes once shown.
- `session.code: "ABC"` in `env.config.json` sets the code for everyone on
  the project, and wins over the derived one.
- In a repo with `products.json`, a session in a spec shows that spec's
  product's `code`; a session in no spec shows the default product's.
- `skitterspec spec-env code` shows this project's code (and each product's),
  lists the other projects' codes on this machine and flags any shared code.
  `spec-env code ABC` writes `session.code`; `--unset` removes it.
- `session.code: false` ends titles with `· <project>`, as before squares.
- No title shows a coloured square. `/spec-colour` and `spec-env colour` are
  gone, and an `update` removes the installed `/spec-colour` command.
- A malformed `products.json` or `env.config.json` code, or an unreadable
  `local.json`, falls back to the derived project code and writes nothing
  over.

## Decisions

1. **A code replaces the square everywhere.** One vocabulary for projects and
   products, matching the product codes `status` and `tada` already print.
   Rejected: a code only in multi-product repos, which keeps two vocabularies;
   and square plus code, which spends about four more of the phone's ~27
   characters.
2. **`CODE` then a space, before the state.** `SKS 🔄 2/4 feat-x`,
   `SKS ✅ feat-x`, `SKS <label>`. Rejected: flush (`SKS🔄`), one character
   shorter and harder to read.
3. **A project's code is committed as `session.code` in `env.config.json`;
   unset, it is derived.** A code is shared vocabulary, like a product's
   `code`, so the team sees the same one. Three letters, case-insensitive,
   shown upper-case (`CODE_RE` from `products.js`). Rejected: per machine like
   colours, where each person reads different codes; and no derivation, which
   leaves most projects nameless until someone sets one.
4. **A derived code is unique on this machine and pinned on first use.** The
   candidates, in order: where the name shares a prefix of three letters or
   more with another project on this machine, its first two letters plus each
   letter after the family's (shortest) shared prefix (`skitterspec` → SKS,
   `skitterload` → SKL); the initials of a hyphenated or underscored name
   (padded from its last word, `jira-smoke` → JSM); the first letter plus the next two
   consonants; then the first letter plus each later pair of letters in name
   order. The first candidate no other project on this machine holds wins
   (holders as `feat-session-title-idle` decision 13 finds them, each
   product counted), and is pinned in `.spec-env/local.json` `code` so a new
   project never moves it. When every candidate is held, the first one is
   taken. Rejected: a pure hash of the name, unreadable; deriving afresh on
   every prompt, which moves a code when a project appears.
5. **The square follows the spec's product; outside a spec, the default
   product's.** A spec's product is the folder it sits in (`productOf`), and
   `defaultProduct` is required with two or more. A product's code is its
   committed `code`, never derived; a clash with another project is only
   flagged by the listing. Rejected: the product by working folder, which a
   session started at the repo root never sets.
6. **`spec-env code` reads and writes the committed setting.** Bare, it
   lists; `spec-env code ABC` writes `session.code` and `--unset` removes it,
   leaving the change to commit. Product codes are edited in
   `products.json` by hand. No slash command: the setting is committed, so the
   next prompt shows it, and a same-prompt command (`/spec-colour`'s reason)
   is not needed.
7. **Squares are retired.** `env/colour.js`, `spec-env colour` and the
   `/spec-colour` command are removed. A `colour` key left in `local.json` is
   ignored, never deleted. `session.colour: false` is still read as
   `session.code: false`, so a project that turned squares off keeps its name.
8. **Cannot tell routes to the derived project code.** A malformed
   `products.json`, an unmatched product, or a `session.code` that is not
   three letters gives the derived code; an unreadable `local.json` gives the
   first candidate unpinned and writes nothing
   (`.claude/rules/negative-checks.md` rule 4).

## Solution overview

`env/code.js` replaces `env/colour.js`: `deriveCandidates(name)`,
`pickCode(name, taken)`, `ensureCode(rootDir, config, project, others)` (the
committed `session.code`, else the pinned `local.json` `code`, else pick and
pin), and `codeFor(product)` for products. `specEnvTitle` resolves the
session spec's product (else the default) and passes the code to `titleFor`,
which builds `CODE <state> <spec>`. `otherProjectCodes` (was
`otherProjectColours`) yields one entry per project, or per product.
`spec-env code` replaces `spec-env colour`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | add | `env.config.json` `session.code`: `"ABC"` or `false` |
| Config key | update | `session.colour: false` read as `session.code: false` |
| State file | update | `.spec-env/local.json` gains `code`; `colour` ignored |
| CLI command | add | `spec-env code [ABC] [--unset] [--json]` |
| CLI command | remove | `spec-env colour` |
| Command | remove | `/spec-colour` |
| Service | update | `spec-env title`: `CODE <state> <spec>`, product-aware |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Titles lead with a project or product code, squares retired | ✅ | [01-product-square.md](01-product-square.md) |
| 2 | `spec-env code`, `/spec-colour` removed on update | ✅ | [02-colour-command.md](02-colour-command.md) |

## Open questions

- None.

## Changelog

- 2026-11-30 — Spec created, from the follow-up `feat-session-title-idle`
  recorded at completion.
- 2026-11-30 — Linked to GitHub at /spec-start (#387); /spec had skipped its
  linking step.
- 2026-11-30 — Redesigned before phase 1: a three-letter code per project and
  product replaces coloured squares everywhere (decisions 1–8 rewritten). The
  folder, branch and phase file names keep `colour`; renaming them costs more
  than the misnomer.
- 2026-11-30 — Phase 1: squares retired here, not in phase 2. With titles on
  codes, `spec-env colour` and `/spec-colour` set something nothing shows,
  and the docs tests require the docs to match what ships. Phase 2 keeps
  `spec-env code` and removing an installed `/spec-colour` on update.
- 2026-11-30 — Phase 1: decision 4 pads initials from the last word
  (`jira-smoke` → JSM, `vm-bridge` → VBR), which reads better than the first.
- 2026-11-30 — Phase 1 checked: this session's title changed to a code. Before
  landing, the primary checkout's engine reads no `session.code`, so it shows
  a derived, pinned code (SKR on this machine); the committed SKS wins once
  `env.config.json` lands.
- 2026-11-30 — Phase 2: decision 4 gains a prefix rule, asked for at the
  manual check. Names in a family (`skitter*`) all derived SKT, because the
  letters that tell them apart come after what they share. They now lead with
  those letters: skitterspec SKS, skitterload SKL, skittership SKH once SKS
  is held. A project alone on a machine keeps the consonant rule.
- 2026-11-30 — Phase 2 checked: `spec-env code` listed SKR (kept, until SKS
  lands), SKL, SKS, ERQ and TND. The two-product title check is deferred
  until after release, since no such repo can run this engine first; the
  engine tests cover it.
- 2026-11-30 — Completed; all phases done, tests green. Deferred: the
  two-product title check (phase 2), until after release.
