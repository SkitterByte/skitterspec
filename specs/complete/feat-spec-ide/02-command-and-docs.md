---
github_issue_id: "#369"
---

# Phase 2 — `/spec-ide` command and docs ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `/spec-ide` ships as a command Claude can run, it is documented, and
the built distributions carry it.

## Tasks

- [x] Add `packages/common/assets/commands/spec-ide.md`, modelled on
      `spec-live.md`. It pre-runs `{{exec}} skitterspec spec-env ide
      $ARGUMENTS`, relays the output verbatim, and has no
      `disable-model-invocation`.
- [x] Document the `ide` key, `.spec-env/local.json` and `SKITTERSPEC_IDE` in
      `packages/common/assets/core/env.config.md`, with the precedence order.
- [x] Add a `/spec-ide` row to `docs/reference.html` (the `spec-env ide` row
      landed in phase 1),
      then run `node scripts/docs-freshness.js verify reference`.
- [x] Add an asset test that the command exists in the built distribution and
      is model-invocable.
- [x] List `/spec-ide` in every command table (`packages/skitterspec`,
      `packages/skitterspec-linear` and `packages/common` READMEs, the
      `docs/index.html` chips), noting it as the one command Claude may run.
- [x] Give `init-commands.test.js`'s "every command is user-only" guard one
      named exemption for `spec-ide.md`, with its reason.
- [x] Run `pnpm build`, then `pnpm test`, which must be green.
