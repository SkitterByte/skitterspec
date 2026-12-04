---
github_issue_id: "#435"
---

# Phase 2 — `/spec-next` runs it; the grill writes it ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a proof phase is built by running its command and stopping for a
person; proven by asset tests over the built distributions.

## Tasks

- [x] `/spec-next`: on a phase with an open proof, build the tasks before it,
      show the command and confirm it once, run it, write `Actual` and save
      the output to `evidence/<phase>-<date>.txt`
- [x] `/spec-next`: on a command that cannot run, write that into `Actual`
      and stop; never mark the proof failed
- [x] `/spec-next`: render with `--buttons manual`, end `⚠️` with `Next`
      naming the `Passed` box as the open step
- [x] `autonomous.md`: add an open proof to the stop conditions
- [x] `/spec` grill: under testing approach, ask whether anything is proven
      only after a deploy; if so write a proof phase with its query file and
      a `Blocked on:` line; add the section to the phase template
- [x] Update `docs/reference.html` and `docs/review.html`, and run
      `node scripts/docs-freshness.js verify reference review`
- [x] Add `assets-proof.test.js`; run `pnpm build` then `pnpm test` — green
      before the phase is done
