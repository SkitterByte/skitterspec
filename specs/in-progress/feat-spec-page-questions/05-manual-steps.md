---
github_issue_id: "#470"
---

# Phase 5 — Manual steps as a guide ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a reader can work a spec's manual steps from its page alone, copying
each script and sending each result back, proven by `spec-steps.test.js` and
one real run from a phone.

Builds on `feat-manual-steps-inline`, which already reads a phase's open steps
and their scripts (`env/manual.js`), draws the Steps panel with Copy on the
review page and the hub, prints the run-all scripts, and ticks steps from
pasted run-all output (`spec-env manual --results`). This phase adds what that
spec did not: every phase's steps at once, a result sent from the page per
script, and Done from the page. Waiting on a result while the session is
alive, judging it, and the extra step shapes are phase 7.

## Tasks

- [ ] Extend `env/manual.js` to read every open step across the phase files
      in phase order, not only the first phase that owes them, and a
      `## Proof` as a step whose `Query:` file is read inline (a missing file
      is named, and the step still shown)
- [ ] Add the `Result:` line to the phase grammar (`env/phases.js`),
      `assets/rules/spec-format.md` and the `/spec` template: a step that
      wants a result back, with what a good one looks like
- [ ] Add the `<spec>.steps.json` store on `env/sidecar.js`: Done presses and
      results keyed by phase, step and script, bounded, validated like an
      answer; a corrupt store still shows the steps and takes nothing
- [ ] Add the Steps tab to the spec page, first in the tab order (decision
      22), shown only when a step is open: one step per screen on a phone
      with an index (`PStepIndex`, `PStepScript`), the list beside the step on
      a desktop (`DStepScript`), each script in full with its language label
      and Copy, reusing the panel's copy blocks
- [ ] Under each script whose step has a `Result:` line, a result box; on
      each step, Done. Both are plain form posts to a token-admitted
      `<spec>/step` route on the review server, forwarded by the hub
- [ ] Keep a proof's Passed disabled until a result is in (`PStepProof`)
- [ ] Mark a step "at the desk" when it carries a shell script (decision 28)
- [ ] Add `spec-env steps <spec> --json` (the store, with each entry's step),
      and have `/spec-next` and `/spec-resume` apply what is waiting: tick the
      step, write the result under its `Result:` line (a proof's `Actual` and
      `evidence/`), commit, and say the tick was the reader's
- [ ] On the hub, a spec with open steps links to its Steps tab; the panel
      stays only where the page is not served
- [ ] Add `packages/common/test/spec-steps.test.js`, with the stays-silent
      cases: no manual steps (no Steps tab), a step with no script, a query
      file that is missing (named, the step still shown), a corrupt store
- [ ] Update `docs/review.html` and `docs/hub.html` and run
      `node scripts/docs-freshness.js verify review hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] On the phone, open a spec with a SQL step and a proof: copy the script
      from the page, send a result back, press Done, then run `/spec-resume`
      and check the phase file holds the tick and the result
