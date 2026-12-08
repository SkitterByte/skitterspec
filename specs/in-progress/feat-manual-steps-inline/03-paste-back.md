---
github_issue_id: "#483"
---

# Phase 3 — Pasted results tick the steps ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the run-all output, pasted back, ticks the steps that passed, keeps
the output as evidence and names the ones still open.

## Tasks

- [ ] `readResults(text)`: the markers become `{ ok, failed, unrun }`. Text
      with no markers is all unrun
- [ ] `spec-env manual <spec> --results <file|->` ticks the `ok` steps in the
      phase file, writes `evidence/phase-N-manual.txt` and prints what is
      still open
- [ ] `/spec-next` §3: on pasted output, pipe it to `--results`, then ask about
      each step still open (failed: show its output; unrun: ask whether it
      was done)
- [ ] Tests: ticks only `ok` steps; a failed step stays open; output with no
      markers ticks nothing; a step ticked by hand stays ticked
- [ ] Update `docs/reference.html` and stamp it; run `pnpm build && pnpm test`, green
