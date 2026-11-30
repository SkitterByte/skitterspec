---
github_issue_id: "#369"
---

# Phase 2 — `/spec-ide` command and docs ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `/spec-ide` ships as a command Claude can run, it is documented, and
the built distributions carry it.

## Tasks

- [ ] Add `packages/common/assets/commands/spec-ide.md`, modelled on
      `spec-live.md`. It pre-runs `{{exec}} skitterspec spec-env ide
      $ARGUMENTS`, relays the output verbatim, and has no
      `disable-model-invocation`.
- [ ] Document the `ide` key, `.spec-env/local.json` and `SKITTERSPEC_IDE` in
      `packages/common/assets/core/env.config.md`, with the precedence order.
- [ ] Add a `/spec-ide` row to `docs/reference.html` (the `spec-env ide` row
      landed in phase 1),
      then run `node scripts/docs-freshness.js verify reference`.
- [ ] Add an asset test that the command exists in the built distribution and
      is model-invocable.
- [ ] Run `pnpm build`, then `pnpm test`, which must be green.
