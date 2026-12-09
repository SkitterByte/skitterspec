---
github_issue_id: "#470"
---

# Phase 5 — Manual steps as a guide ✅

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

- [x] Extend `env/manual.js` to read every open step across the phase files
      in phase order, not only the first phase that owes them, and a
      `## Proof` as a step whose `Query:` file is read inline (a missing file
      is named, and the step still shown)
- [x] Add the `Result:` line to the phase grammar (`env/phases.js`),
      `assets/rules/spec-format.md` and the `/spec` template: a step that
      wants a result back, with what a good one looks like
- [x] Add the `<spec>.steps.json` store on `env/sidecar.js`: Done presses and
      results keyed by phase, step and script, bounded, validated like an
      answer; a corrupt store still shows the steps and takes nothing
- [x] Add the Steps tab to the spec page, first in the tab order (decision
      22), shown only when a step is open: one step per screen on a phone
      with an index (`PStepIndex`, `PStepScript`), the list beside the step on
      a desktop (`DStepScript`), each script in full with its language label
      and Copy, reusing the panel's copy blocks
- [x] Under each script whose step has a `Result:` line, a result box; on
      each step, Done. Both are plain form posts to a token-admitted
      `<spec>/step` route on the review server, forwarded by the hub
- [x] Keep a proof's Passed disabled until a result is in (`PStepProof`)
- [x] Mark a step "at the desk" when it carries a shell script (decision 28)
- [x] Add `spec-env steps <spec> --json` (the store, with each entry's step),
      and have `/spec-next` and `/spec-resume` apply what is waiting: tick the
      step, write the result under its `Result:` line (a proof's `Actual` and
      `evidence/`), commit, and say the tick was the reader's
- [x] On the hub, a spec with open steps links to its Steps tab; the panel
      stays only where the page is not served
- [x] Add `packages/common/test/spec-steps.test.js`, with the stays-silent
      cases: no manual steps (no Steps tab), a step with no script, a query
      file that is missing (named, the step still shown), a corrupt store
- [x] Update `docs/review.html` and `docs/hub.html` and run
      `node scripts/docs-freshness.js verify review hub`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [x] Restart the review server so it serves this build (it runs the built
      engine, not the source); take the links from what it prints

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  pnpm build
  node packages/common/bin/skitterspec.js spec-env review serve --stop
  node packages/common/bin/skitterspec.js spec-env review serve --host 0.0.0.0
  ```

- [x] On the phone, open this spec's page, open the SQL step on the Steps
      tab, copy its script, send what it prints, then press Done
  - Where: the spec's page on the phone; any SQL console, or type the line

  ```sql
  SELECT 'sent from the phone' AS probe;
  ```

  - Result: it prints sent from the phone

  - Sent from the page, 2026-12-09 08:41 UTC:

  ```result
  Sent from the phone
  ```

- [x] On the proof's screen, check the query shows inline and Passed is
      disabled; send a result, then press Passed

- [x] Run `/spec-resume feat-spec-page-questions` and check this file holds
      the ticks, the result under the SQL step, and the proof's Actual, Evidence
      and Passed

## Proof

**Hypothesis:** a proof can be read, answered and passed from the phone.
**Query:** `queries/probe.sql`
**Expected:** the query shows on the proof's screen, and Passed opens once a result is in
**Actual:** Sent from phone
**Evidence:** `evidence/phase-5-2026-12-09.txt`

```sh
cat specs/in-progress/feat-spec-page-questions/queries/probe.sql
```

- [x] Passed
