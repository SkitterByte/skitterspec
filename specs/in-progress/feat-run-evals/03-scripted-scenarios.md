# Phase 3 — Scripted scenarios in the sandbox ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `skitterspec eval run <scenario>` builds a fixture spec end to end in
a sandbox and scores it like a real session. It runs on real claude when
asked, and on the stub in tests.

## Tasks

- [ ] Add three scenarios under `eval/scenarios/`:
  - `two-green-phases`: should need no stops under auto;
  - `manual-step`: one step with a real `Why a person:`;
  - `open-decision`: one question only a person can answer;
  - each scenario names the stops it expects.
- [ ] Add `skitterspec eval run <scenario> [--claude <path>] [--json]`. It
      starts a `spec-env sandbox` for the scenario, builds the spec there,
      scores the session the run left, and tears the sandbox down.
- [ ] Teach `scripts/stub-claude.cjs` to play a scenario's script, so the
      stub's session transcript can be scored like a real one.
- [ ] Add `eval-run.test.js` on the stub: each scenario scores its expected
      stops, and `two-green-phases` scores zero avoidable stops.
- [ ] Keep real-claude runs out of `pnpm test` (decision 7).
- [ ] Run `pnpm test`; green before the phase is done.

## Self-checks

- [ ] A scenario runs and scores on the stub

  ```sh
  node packages/common/bin/skitterspec.js eval run two-green-phases --claude scripts/stub-claude.cjs --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(r.scenario==="two-green-phases"&&r.stops.avoidable===0?"scenario ok":"bad")'
  ```

  - Expect: prints `scenario ok`

## Manual steps

- [ ] Run the three scenarios once on real claude and compare them with the
      baseline
  - Where: any terminal, in this spec's worktree
  - Why a person: it spends real tokens, so the operator chooses when to pay
    for it

  ```sh
  for s in two-green-phases manual-step open-decision; do skitterspec eval run "$s"; done
  ```

  - Result: each scenario's stops match the ones it expects. Paste the three
    scorecards back.
