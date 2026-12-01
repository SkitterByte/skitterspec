---
github_issue_id: "#392"
---

# Phase 1 — Engine: `run mode`, precedence, `--always`, sticky `--supervised` ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `spec-env run mode` switches a spec's run and your project default.
`resolve` honours both, and `--supervised` sticks. Proven by unit and CLI
tests.

## Tasks

- [ ] `run.js`: add pure `switchMode(record, { mode, then, at, via, startPhase })`.
      It opens a record when there is none and appends to `switches[]`.
      Keep `openRun` keeping an active record as it does today.
- [ ] `run.js`: add `readUserDefault` / `writeUserDefault` for
      `<stateDir>/auto.json` (`{ mode, then }`). A corrupt or absent file is
      cannot-tell and means no default; never write over a corrupt file.
- [ ] `resolveRun`: add a `user` input slotted in after the header and before
      config (`modeFrom`/`thenFrom: "user"`). An active record with
      `mode: "supervised"` resolves supervised from `"run"`.
- [ ] `cli.js` `specEnvRun`: add the `mode` action (`on|off`, `--then`,
      `--always`, `--via`, `--json`). With no argument it prints the
      effective mode with its source, the ending, and the user default.
      Bare `on`/`off` with no resolvable spec refuses unless `--always` is
      given. The start phase is the first unfinished phase.
- [ ] `cli.js` `resolve`: `--supervised` with an existing record writes
      `mode: "supervised"` and logs a `flag` switch. With no record it still
      writes nothing.
- [ ] Update the `run.js` header comment and the `specEnvRun` doc comment
      (override, not just "active run").
- [ ] Tests in `env-run.test.js` and `cli-spec-env-run.test.js`: the
      precedence table, including user versus header versus config;
      off-then-bare-resolve stays supervised; on with no record opens at the
      first unfinished phase; `--always` with no spec; corrupt `auto.json`
      is ignored and kept; a stays-silent test that a spec with no switch and
      no default resolves exactly as today. Run `pnpm test`; green before
      done.

## Notes

`auto.json` sits beside `runs/` in the primary checkout's state dir
(`stateDirLabel(config)`), which `/.spec-env/` already gitignores.
