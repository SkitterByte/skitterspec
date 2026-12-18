---
github_issue_id: "#648"
---

# Phase 1 — This repo runs auto, and `/spec-init` asks ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a spec with no `Run:` header builds every green phase without a
verdict stop, here and in any project that answers auto at init. This is
proven by a stub eval run.

## Tasks

- [ ] Add `"auto": { "default": "auto" }` to `specs/.core/env.config.json`,
      and document the key in `specs/.core/env.config.md` if it isn't there
- [ ] `/spec-init` (`packages/common/assets/skills/spec-init/SKILL.md`): ask
      "auto or supervised by default?", recommending auto when
      `review.reviewers` is set and supervised otherwise. Write
      `auto.default` only for auto
- [ ] Let `eval run` take a scenario `config` block that is written into the
      throwaway repo's `env.config.json`. Make `two-green-phases` drop
      `--auto` from its prompt and set `auto.default: auto` there
- [ ] Update `docs/reference.html` (`auto.default`, the init question), then
      `node scripts/docs-freshness.js verify reference`
- [ ] Tests: `run.test.js` (config gives auto, a `Run: supervised` header
      gives supervised, no config gives supervised), `eval-run.test.js`
      (config-driven `two-green-phases` → 0 avoidable, 1 `run-end`), and a
      spec-init asset test for the question. `pnpm build && pnpm test` green

## Self-checks

- [ ] A stub run with the default config makes no avoidable stop

  ```sh
  pnpm exec skitterspec eval run two-green-phases --claude scripts/stub-claude.cjs --json
  ```

  - Expect: `json stops.avoidable = 0`
