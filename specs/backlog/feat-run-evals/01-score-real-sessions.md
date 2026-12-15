# Phase 1 — Read and class the stops in real sessions ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `skitterspec eval sessions` lists every stop in this project's real
sessions, with its class and reason. Proven by fixture-transcript tests.

## Tasks

- [ ] Add `eval/transcript.js`: parse a session `.jsonl` into turns. For each
      turn record how it ended (banner, question, steps wait, permission
      prompt, none), the links it printed, and the spec it was in. Read only
      this project's transcript folder.
- [ ] Add `eval/classify.js` with decision 2's rules, one named rule each. Use
      the engine's records (gate state, test result, a step's `Why a person:`)
      where the transcript alone cannot tell. If no rule fits, the stop is
      `unclassed`.
- [ ] Wire `skitterspec eval sessions [--since <date>] [--json]` in `cli.js`.
      For now it lists stops only.
- [ ] Add fixture transcripts with all message text replaced by placeholders:
      a supervised phase, an auto run, a question, and the 2026-12-15
      `/no-spec` fix.
- [ ] Add `eval-classify.test.js`, including a stays-silent case: an auto run
      that asked nothing scores zero stops, and a stop no rule matches comes
      out `unclassed`, not `avoidable`.
- [ ] Run `pnpm test`; green before the phase is done.

## Self-checks

- [ ] Real sessions in this project produce a listing

  ```sh
  skitterspec eval sessions --since 2026-12-01 --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(Array.isArray(r.stops)&&r.stops.length>0?"stops ok":"none")'
  ```

  - Expect: prints `stops ok`
