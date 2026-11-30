---
github_issue_id: "#388"
---

# Phase 1 — Titles lead with a project or product code, squares retired 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** a session's title reads `CODE <state> <spec>` with its project's or
product's code, unique across this machine's projects, proven by engine tests
over fake projects and a fake multi-product repo.

## Tasks

- [x] `env/code.js`: `deriveCandidates`, `pickCode`, `ensureCode` (committed
      `session.code`, else pinned `local.json` `code`, else pick and pin), and
      a product's committed `code` (decisions 3–5)
- [x] `env/config.js`: `session.code` (three letters or `false`, default
      derived); `session.colour: false` read as `session.code: false`
      (decision 7)
- [x] `titleFor`: `code` replaces `colour`, spaced: `SKS 🔄 2/4 x`,
      `SKS ✅ x`, `SKS label` (decision 2)
- [x] `specEnvTitle`: the session spec's product (`productOf`), else the
      default product; otherwise the project code (decision 5)
- [x] `otherProjectCodes` (from `otherProjectColours`): one entry per project,
      or per product of a repo with products
- [x] Cannot tell routes to the derived code and writes nothing over
      (decision 8)
- [x] Set `session.code: "SKS"` in this repo's `env.config.json`
- [x] Tests: derivation examples (hyphenated, single word, short name); two
      projects that derive alike get different codes; a pinned code never
      moves; a committed code wins; full house repeats rather than fails;
      products show their own code and no-spec shows the default's; a repo
      without products is unchanged apart from the code; `session.colour:
      false` keeps the name; malformed inputs stay silent and write nothing
- [x] Run `pnpm build`, `pnpm relink` and `pnpm test` — green before the
      phase is done
- [x] Retire squares here rather than in phase 2: `env/colour.js`,
      `spec-env colour`, the hook's `/spec-colour` handling, the
      `spec-colour.md` asset and this repo's linked copy, and their rows in
      the READMEs, `docs/index.html` and `docs/reference.html`

## Manual steps

- [ ] In a session in this worktree, send a prompt and check the title reads
      `SKS 🔄 0/2 feat-product-colours`
