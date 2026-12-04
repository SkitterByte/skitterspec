---
github_issue_id: "#434"
---

# Phase 1 — Parse the section and hold the phase open ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the engine reads a `## Proof` section and will not call its phase
done until a person has ticked `Passed`; proven by unit tests.

## Tasks

- [ ] Add `readProof(phaseText)` to `packages/common/src/env/phases.js`:
      hypothesis, query path, expected, actual, evidence, the fenced command
      and `passed`; `null` when there is no section
- [ ] Make `phaseIsDone` false while a proof exists and is not passed, with a
      comment naming what would fool it (a `Passed` box nested under a step)
- [ ] Report an open proof through `sync-core`'s manual-steps reader so the
      tracker summary lists it as an open step
- [ ] Document the section and the `evidence/` folder in `spec-format.md`
- [ ] Add stays-silent tests: no section; a section inside a fenced block; a
      heading `## Proof of concept`
- [ ] Extend `env-phases.test.js` and `env-nextaction.test.js`; run
      `pnpm test` — green before the phase is done
