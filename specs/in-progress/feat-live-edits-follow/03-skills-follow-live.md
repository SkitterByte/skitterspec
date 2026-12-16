---
github_issue_id: "#623"
---

# Phase 3 — Skills build where the live copy is 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** while a spec is live, `/spec-next`, `/spec-diff` fixes and
`/spec-resume` write into the primary checkout, so each change hot-reloads.
Proven by asset tests and a manual round trip.

## Tasks

- [x] `spec-next` SKILL.md: take the build target from `build:` / `buildTree`
      instead of `worktree:`. Skip `--record-primary` / 4b when `live` is true,
      and name that in `Notes`.
- [x] `spec-diff` SKILL.md: fixes take the same target. The `live-on` action
      `cd`s into the primary checkout after `live take` succeeds, and confirms
      the move with `spec-env resolve`.
- [x] `spec-resume` SKILL.md: enter the `build:` tree, not the worktree, when
      the spec is live.
- [x] Before writing a file matching `live.migrations` while live, run
      `spec-env live snapshot <spec>` under `refusedReach: "snapshot"`, and
      name the migration in the report's `Notes` row (spec-next and spec-diff).
- [x] `isolation.md` and the `/spec-live` docs: say that edits made while live
      land on the live copy. Update `docs/reference.html` (`resolve`,
      `live`, `live snapshot`) and run
      `node scripts/docs-freshness.js verify reference`.
- [x] ~~Mirror the asset edits into `.claude/skills` with `pnpm build`.~~
      Not this spec's step: this repo's `.claude/skills` is the installed
      team copy, refreshed by `skitterspec-github update` (see Changelog).
- [x] Asset tests: the built skills name `build:`/`buildTree` as the build
      target, and `live-on` carries the `cd`.
- [x] Run `pnpm build` and `pnpm test`, green.

## Manual steps

- [ ] Put a spec live, ask for a change from its review page, and watch it reload
  - Where: a project with a dev server and a spec in flight
  - Why a person: only a person can see the running app reload in a browser
  - Result: the change shows without a commit or a second `/spec-live`
