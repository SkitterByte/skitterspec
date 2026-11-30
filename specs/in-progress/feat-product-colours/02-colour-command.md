---
github_issue_id: "#389"
---

# Phase 2 — `spec-env code`, squares retired ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `spec-env code` shows and sets the code, and every trace of squares
is gone, proven by engine tests and an `update` of an installed project.

## Tasks

- [ ] `spec-env code`: bare shows this project's code and each product's,
      then the other projects' codes, flagging a shared code; `ABC` writes
      `session.code` to `env.config.json` and `--unset` removes it; anything
      but three letters is refused (decision 6)
- [ ] Remove `spec-env colour`, `env/colour.js`, the title hook's
      `/spec-colour` handling and `spec-colour.md` from every package
      (decision 7)
- [ ] Make sure `update` removes the installed `/spec-colour` command; if the
      manifest keeps a dropped file, retire it the way earlier removed
      commands were
- [ ] Tests: set, unset and refuse; the listing names products and flags a
      clash; `update` over an install with `/spec-colour` removes it
- [ ] Update `docs/reference.html` (`spec-env code`, `spec-env title`, the
      `/spec-colour` and `spec-env colour` rows removed), run
      `node scripts/docs-freshness.js verify reference`, `pnpm build`,
      `pnpm relink` and `pnpm test` — green before the phase is done

## Manual steps

- [ ] Run `skitterspec spec-env code` and check it lists skitterspec as SKS
      and the other projects on this machine with their codes
- [ ] In a scratch skitterspec repo with two products, start a session in a
      spec of each and check the titles show the two product codes
