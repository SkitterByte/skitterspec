---
github_issue_id: "#375"
---

# Phase 1 — Fixer and guard cover hooks, commands and registrations ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** `claude-relink.js` can plan and apply the hook, command and
registration fixes, and `claude-links.test.js` reports each fault — proven on
fixtures, with this repo's own `.claude/` not yet asserted.

## Tasks

- [ ] Add `shippedHooks` and `shippedCommands` to `claude-relink.js`, read from
      the source packages like `shippedSkills`
- [ ] Add a hooks planner: `current` when the copy is byte-equal to the asset,
      `copy` when it is missing, stale or a link
- [ ] Add a commands planner on the existing `rendered`/`render` states, the
      render being `renderExec(asset, root)`
- [ ] Add a settings step: plan the `HOOKS` entries missing from
      `.claude/settings.json`, apply through `ensureHooks`
- [ ] Wire all three into `run`, `--dry-run` included; keep the
      nothing-to-do line when every lane is clean
- [ ] Replace the "commands deliberately absent" comment with what is true now
- [ ] Add checks to `claude-links.test.js` as functions of (names, dir), each
      with a fires case and a stays-silent case on a fixture: a stale hook, a
      missing hook, a stale command, an unregistered hook; silent on an
      unshipped hook or command and on a current install
- [ ] Assert the fixer is idempotent on a fixture: a second run plans nothing
      and writes nothing
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

The repo-level assertions (this checkout's own `.claude/`) arrive in phase 2,
with the refresh that makes them pass. Adding them here would leave the suite
red between the two phases.
