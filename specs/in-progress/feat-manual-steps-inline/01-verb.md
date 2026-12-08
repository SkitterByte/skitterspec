---
github_issue_id: "#481"
---

# Phase 1 — The verb, its scripts and the report rule ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `spec-env manual <spec>` prints the open steps with their commands,
plus run-all scripts for sh and PowerShell, and every report prints that
output instead of naming a file.

## Tasks

- [x] `env/manual.js`: a twin of sync-core's `parseManualSteps` (and
      `parseProofStep`), plus `manualSteps(dir, spec)`, which finds the
      current phase and returns its open steps
- [x] `renderSteps(steps)`: numbered steps with every block fenced verbatim
- [x] `scriptFor(steps, 'sh'|'ps')`: runs each block in its own shell and pauses
      with a prompt (`read _ </dev/tty` / `Read-Host`) on any other step.
      Markers are `=== step N: ok ===` and `=== step N: exit K ===`
- [x] `cli.js`: `spec-env manual <spec> [--script sh|ps] [--json]`. Bare
      means the spec resolved from cwd. No open steps prints
      `no open manual steps` and exits 0
- [x] `spec-reports.md`: replace "A step's script stays in the phase file…"
      with: print the `spec-env manual` output above the table, and keep a
      row per step. Point `/spec-next` §3 at the verb
- [x] Tests: `manual-steps.test.js` covers the twin agreeing with sync-core
      on shared fixtures, verbatim rendering, an sh script run end to end with
      a fake tty, and the stays-silent case (a phase with no section). Update
      `assets-report-contract.test.js` and `assets-manual-steps.test.js`
- [x] Update `docs/reference.html` (the verb) and stamp it; run
      `pnpm build && pnpm test`, green

## Notes

- The run-all script **stops at the first step that is not `ok`**: later
  steps often build on earlier ones, so running past a failure is the
  destructive side of a cannot-tell. A step left unrun has no marker, so
  phase 3 leaves it open.
- The `[y/N]` prompt goes to stderr, so `2>&1 | tee` still shows it and the
  answer is read from `/dev/tty`. `SKITTERSPEC_TTY` points that read at a
  file, which is what the tests use.
- The PowerShell run test needs PowerShell, so it is skipped on this Mac and
  runs on the Windows CI job. Its quoting is checked here regardless.
- A line starting with `'@` in a block shown by the PowerShell script gets a
  leading space, since it would otherwise end the here-string.
