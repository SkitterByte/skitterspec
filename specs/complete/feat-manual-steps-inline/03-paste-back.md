---
github_issue_id: "#483"
---

# Phase 3 — Pasted results tick the steps ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the run-all output, pasted back, ticks the steps that passed, keeps
the output as evidence and names the ones still open.

## Tasks

- [x] `readResults(text)`: the markers become `{ ok, failed, unrun }`. Text
      with no markers is all unrun
- [x] `spec-env manual <spec> --results <file|->` ticks the `ok` steps in the
      phase file, writes `evidence/phase-N-manual.txt` and prints what is
      still open
- [x] `/spec-next` §3: on pasted output, pipe it to `--results`, then ask about
      each step still open (failed: show its output; unrun: ask whether it
      was done)
- [x] Tests: ticks only `ok` steps; a failed step stays open; output with no
      markers ticks nothing; a step ticked by hand stays ticked
- [x] Update `docs/reference.html` and stamp it; run `pnpm build && pnpm test`, green

## Notes

- A marker counts at the end of a line, not only on its own: under
  `2>&1 | tee` the confirm prompt (stderr, no newline) and the `ok` marker
  share a line. The sh script now also ends the prompt with a newline.
- `tickSteps` checks each step's words against the `begins:` header, so a
  number that names a different step since the script was printed is left
  unticked and reported.
- The evidence file is appended to, never replaced, so a second paste keeps
  the first.
