---
github_issue_id: "#434"
---

# Phase 1 — Parse the section and hold the phase open ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** the engine reads a `## Proof` section and will not call its phase
done until a person has ticked `Passed`; proven by unit tests.

## Tasks

- [x] Add `readProof(phaseText)` to `packages/common/src/env/phases.js`:
      hypothesis, query path, expected, actual, evidence, the fenced command
      and `passed`; `null` when there is no section
- [x] Make `phaseIsDone` false while a proof exists and is not passed, with a
      comment naming what would fool it (a `Passed` box nested under a step)
- [x] Report an open proof through `sync-core`'s manual-steps reader so the
      tracker summary lists it as an open step
- [x] Document the section and the `evidence/` folder in `spec-format.md`
- [x] Add stays-silent tests: no section; a section inside a fenced block; a
      heading `## Proof of concept`
- [x] Extend `env-phases.test.js` and `env-nextaction.test.js`; run
      `pnpm test` — green before the phase is done
