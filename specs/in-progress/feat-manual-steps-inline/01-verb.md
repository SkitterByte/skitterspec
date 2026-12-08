---
github_issue_id: "#481"
---

# Phase 1 — The verb, its scripts and the report rule ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `spec-env manual <spec>` prints the open steps with their commands,
plus run-all scripts for sh and PowerShell, and every report prints that
output instead of naming a file.

## Tasks

- [ ] `env/manual.js`: a twin of sync-core's `parseManualSteps` (and
      `parseProofStep`), plus `manualSteps(dir, spec)`, which finds the
      current phase and returns its open steps
- [ ] `renderSteps(steps)`: numbered steps with every block fenced verbatim
- [ ] `scriptFor(steps, 'sh'|'ps')`: runs each block in its own shell and pauses
      with a prompt (`read _ </dev/tty` / `Read-Host`) on any other step.
      Markers are `=== step N: ok ===` and `=== step N: exit K ===`
- [ ] `cli.js`: `spec-env manual <spec> [--script sh|ps] [--json]`. Bare
      means the spec resolved from cwd. No open steps prints
      `no open manual steps` and exits 0
- [ ] `spec-reports.md`: replace "A step's script stays in the phase file…"
      with: print the `spec-env manual` output above the table, and keep a
      row per step. Point `/spec-next` §3 at the verb
- [ ] Tests: `manual-steps.test.js` covers the twin agreeing with sync-core
      on shared fixtures, verbatim rendering, an sh script run end to end with
      a fake tty, and the stays-silent case (a phase with no section). Update
      `assets-report-contract.test.js` and `assets-manual-steps.test.js`
- [ ] Update `docs/reference.html` (the verb) and stamp it; run
      `pnpm build && pnpm test`, green
