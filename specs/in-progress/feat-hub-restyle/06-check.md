---
github_issue_id: "#479"
---

# Phase 6 — Check and Parked ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a due parked spec can be answered from the hub (Yes, Ask later,
Stop asking), kept in the hub's own state (decision 6), proven by
`hub-server.test.js`.

## Tasks

- [ ] Add `hub/state.js`: read and write `~/.skitterspec/hub/checks.json`
      (honouring `--state-dir` and `SKITTERSPEC_HUB_DIR`), keyed by project
      and spec; an unreadable file is cannot tell and is never written over
- [ ] Add POST `/<token>/check/<project>/<spec>` with `yes`, `later
      <date>`, `stop` and `undo`; same-origin and token checked; every other
      write still refused
- [ ] Check card (`NCheck`, `NPCheck`): Yes turns it into Continue with the
      `/spec-resume` start command (`NPickup`, `NPPickup`), undoable; Ask
      later hides it from Needs you until the date; Stop asking leaves it in
      Parked with no reminder
- [ ] The page works without script: each answer is a form
- [ ] Tests: each answer round-trips; a bad date or unknown spec is
      refused; a GET never writes; a corrupt state file is reported and
      kept; a spec that is no longer parked ignores its stale answer
- [ ] Update `docs/hub.html` and `docs/reference.html` (the hub is no longer
      read-only); `node scripts/docs-freshness.js verify hub reference`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Park a spec with a due date in the past, answer its Check from the
      phone with Ask later, then Yes, and paste the start command into a
      terminal
