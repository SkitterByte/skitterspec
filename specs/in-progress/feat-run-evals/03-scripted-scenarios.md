# Phase 3 — Scripted scenarios in the sandbox ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `skitterspec eval run <scenario>` builds a fixture spec end to end in
a sandbox and scores it like a real session. It runs on real claude when
asked, and on the stub in tests.

## Tasks

- [x] Add three scenarios under `eval/scenarios/`:
  - `two-green-phases`: should need no stops under auto;
  - `manual-step`: one step with a real `Why a person:`;
  - `open-decision`: one question only a person can answer;
  - each scenario names the stops it expects.
- [x] Add `skitterspec eval run <scenario> [--claude <path>] [--json]`. It
      builds the spec in a throwaway git repo (the distribution installed
      into it for a real run), scores the session the run left, and removes
      the repo.
- [x] Teach `scripts/stub-claude.cjs` to play a scenario's script, so the
      stub's session transcript can be scored like a real one.
- [x] Add `eval-run.test.js` on the stub: each scenario scores its expected
      stops, and `two-green-phases` scores zero avoidable stops.
- [x] Keep real-claude runs out of `pnpm test` (decision 7).
- [x] Run `pnpm test`; green before the phase is done.

## Self-checks

- [x] A scenario runs and scores on the stub

  ```sh
  node packages/common/bin/skitterspec.js eval run two-green-phases --claude scripts/stub-claude.cjs --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(r.scenario==="two-green-phases"&&r.stops.avoidable===0?"scenario ok":"bad")'
  ```

  - Expect: prints `scenario ok`

## Manual steps

- [x] Run the three scenarios once on real claude and compare them with the
      baseline
  - Where: any terminal; the script moves into the spec's worktree itself
  - Why a person: it spends real tokens, so the operator chooses when to pay
    for it

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/run-evals && pnpm build && for s in two-green-phases manual-step open-decision; do node packages/skitterspec/bin/skitterspec.js eval run "$s"; done
  ```

  - 2026-12-15: first real run — two-green-phases PASS (empty: the run
    refused for want of isolation), manual-step and open-decision FAIL
    (needed: expected 1, got 0). Fixed in the Changelog entry of that date;
    run it again.
  - 2026-12-15: second real run — all three FAIL, phases done 0: each
    `/spec-start` refused because the review server's `.spec-env/` files
    were not ignored in the fixture. Fixtures now carry `.gitignore`; run it
    again.
  - 2026-12-15: third real run — hung in `review wait` after building both
    phases; `eval run` now ends an idle session.
  - 2026-12-15: fourth real run — two-green-phases PASS (2 phases built,
    1 needed run-end stop), manual-step PASS (1 phase, 1 needed step),
    open-decision FAIL (needed 2: the same question re-armed). Fixed; the
    real transcript re-scores to 1 needed, 0 avoidable.
  - Result: each scenario prints PASS, or a FAIL naming the count that
    missed. Paste the three scorecards back. A headless run may refuse tools
    it would have asked about; those show as permission stops.
