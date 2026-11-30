---
github_issue_id: "#389"
---

# Phase 2 — `spec-env code`, `/spec-colour` removed on update ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `spec-env code` shows and sets the code, and an installed
`/spec-colour` is removed on update, proven by engine tests and an `update` of an installed project.

## Tasks

- [x] `spec-env code`: bare shows this project's code and each product's,
      then the other projects' codes, flagging a shared code; `ABC` writes
      `session.code` to `env.config.json` and `--unset` removes it; anything
      but three letters is refused (decision 6)
- [x] Make sure `update` removes the installed `/spec-colour` command; if the
      manifest keeps a dropped file, retire it the way earlier removed
      commands were
- [x] Tests: set, unset and refuse; the listing names products and flags a
      clash; `update` over an install with `/spec-colour` removes it
- [x] Update `docs/reference.html` (`spec-env code`), run
      `node scripts/docs-freshness.js verify reference`, `pnpm build`,
      `pnpm relink` and `pnpm test` — green before the phase is done

- [x] Prefix rule (decision 4): a name sharing a prefix of three letters or
      more with another project leads with its first two letters plus each
      letter after the family's shortest shared prefix; tests for the
      family, a clash, a lone name and a too-short prefix

## Manual steps

- [x] Run `skitterspec spec-env code` and check it lists skitterspec's code
      (the kept SKR until this lands, SKS after) and the other projects on
      this machine with their codes
- [ ] In a scratch skitterspec repo with two products, start a session in a
      spec of each and check the titles show the two product codes
      - 2026-11-30 — Deferred until after release: no two-product repo can
        run this engine before it ships, and releasing needs this spec
        landed. The engine tests cover it (`env-code.test.js`, products
        cases).
