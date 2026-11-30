---
github_issue_id: "#370"
---

# Phase 3 — Prompt existing projects to set it up ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** an existing project learns that `/spec-ide` exists and gets set up
through the paths it already uses (`skitterspec update` and `/spec-init`), and
the shipped docs name it.

## Tasks

- [x] `skitterspec update` (`resync` in `init.js`) prints one suggestion,
      following the `suggestReleaseWith` precedent, when isolation is on and
      no `ide` is set in any of `.spec-env/local.json`, `SKITTERSPEC_IDE` or
      `env.config.json`. The line names what detection would pick, or says
      none was found, and gives `skitterspec spec-env ide --set <ide>`.
- [x] Add a `/spec-init` step (beside 0c) that asks for a personal IDE
      (`spec-env ide --set`, local to this machine, no branch) and offers a
      project default (the `ide` key, set on a `/no-spec` branch, as in 0c).
      A re-run skips the step when an IDE is already set.
- [x] Name `/spec-ide` in `assets/claude-md-section.md` and in
      `assets/rules/spec-planning.md` (Skills vs commands, as the one command
      Claude may run).
- [x] Add `"ide": ""` to `assets/core/env.config.json.example`.
- [x] Re-read `docs/linear.html` (the completion check flagged it), then run
      `verify linear`.
- [x] Tests: the update suggestion fires when nothing is set, and **stays
      silent** when any one of the settings is set or isolation is off.
      Prose and asset tests stay green.
- [x] Sync the repo's own `CLAUDE.md` section: a test requires it to match the
      shipped template exactly.
- [x] Run `pnpm build`, then `pnpm test`, which must be green.
