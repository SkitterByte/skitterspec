---
github_issue_id: "#398"
---

# Phase 3 — `/spec-settings` command and docs ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** A person types `/spec-settings` in Claude Code and sees or changes
any v1 setting, with the warnings in place. Proven by asset and inventory
tests.

## Tasks

- [ ] `assets/commands/spec-settings.md`: `disable-model-invocation`, pre-runs
      `{{exec}} skitterspec settings $ARGUMENTS`, and relays verbatim. The
      prose covers what's person-only, that secrets are never set here, and
      the `!` warning.
- [ ] Render the copy into `.claude/commands/` (pnpm exec).
- [ ] `spec-planning.md`: add `/spec-settings` to the person-only command
      list.
- [ ] READMEs (skitterspec, common, providers) command tables, `docs/index.html`
      chip, `docs/reference.html` rows for `settings` and the secret guard.
      Stamp with `docs-freshness.js verify`.
- [ ] Tests: command inventory, frontmatter, the README rows, and that the
      rendered copy matches the asset. Run `pnpm build && pnpm test`, green.
