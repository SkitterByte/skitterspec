---
github_issue_id: "#281"
---

# Phase 3 — Install and conversion guide ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** Someone with any existing install can move to the new layout by
following the steps, without reading code (proven by walking the steps on this
machine's real projects and the Windows VM).

## Tasks

- [x] `MIGRATION.md` entry in the base and all four providers: what changed
      (the alias is gone, the base answers `skitterspec`) and the
      conversion table from the overview, with exact commands.
- [x] Spell out the order for an old global provider: upgrade it first, then
      install the base (decision 10). Quote the `EEXIST` message so a reader
      who hit it finds the fix.
- [x] Solo committed install → `init --local`: commit the staged removals,
      remove the dependency and the lockfile entry, install globally, run
      `update`.
- [x] Team install: add the base as a second dev dependency, both at
      `@latest` (not "the same version": decision 3 was dropped).
- [x] Windows VM: the same global installs inside the VM, then `update --all`
      there.
- [x] Docs: an "Installing globally" section in `index.html`, the bin change on
      each provider page, `--all` in `reference.html`; run
      `node scripts/docs-freshness.js verify` for each page touched.
- [x] Replace the "Pick one distribution" section in
      `packages/skitterspec/README.md` ("a separate superset you install
      instead of this one", "Install exactly one") with the base-beside-a-
      provider wording the root `README.md` already uses.
- [x] Walk the guide on this machine's projects (skitterload, LSC on the Mac
      and on the VM) and fix anything that didn't match.
  - [x] 1. After the release, on the Mac: `npm i -g @skitterbyte/skitterspec@latest @skitterbyte/skitterspec-github@latest @skitterbyte/skitterspec-azure-boards@latest`
        succeeds, and `skitterspec --version`, `skitterspec-github --version`
        and `skitterspec-azure-boards --version` all answer. *Checked
        2026-11-30: 25.0.0, 5.0.0, 5.0.0.*
  - [x] 2. `skitterspec update --all` on the Mac: skitterload, skittership and
        FF.CSC.Solution show `updated` or `current`; ereqs, jira-smoke,
        skitterspec and tendering are listed as team installs.
    - 2026-11-30 — 6 projects: ereqs, FF.CSC.Solution, skitterload and
      skittership `current`; skitterspec and tendering listed as team
      installs. Two differences from the 2026-11-20 list, neither a
      defect: ereqs has since become a local install, and jira-smoke is
      no longer in Claude Code's project list, so it is not found
      (decision 7).
  - [x] 3. In skitterload, from the repo root, `/spec-live status` answers
        with the engine (no 404, no `command not found`). *Answered 2026-11-30:
        the workbench report, free.*
  - [x] 4. In the Windows VM (cmd):
        `npm i -g @skitterbyte/skitterspec@latest @skitterbyte/skitterspec-azure-boards@latest`,
        then `skitterspec update --all`; FF.CSC.Solution shows `updated` or
        `current`.
    - 2026-11-30 — First try failed with E404: the package was typed
      without its `@skitterbyte/` scope. The step now spells the line out.
      `update --all` printed `1 project` and the paste ended before its row.
    - 2026-11-30 — With the scoped line: installed, then
      `FF.CSC.Solution  local · azure-boards  current`.
- [x] Run `pnpm test`, green.
