# Phase 2 — Surface checks, scorecard and the committed baseline ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the scorecard counts `off-hub`, `double-verdict` and `stale-waiting`
alongside the stops. Today's numbers are committed as the baseline, and every
later `eval` shows its delta against them.

## Tasks

- [x] Add `eval/surfaces.js`:
  - `off-hub`: a link whose address is not the hub's (`hub/names.js`).
  - `double-verdict`: for each pass in the review stores, ask the engine's
    renders (thread, spec page, review page) which of them offer verdict
    buttons. More than one is a hit.
  - `stale-waiting`: a pass the decision log names as claimed, while its page
    state still says waiting.
- [x] Add `eval/score.js`: avoidable, needed and unclassed stops per phase and
      per spec, plus the three surface counts. Print text and `--json`.
- [x] Add `skitterspec eval baseline`: write `specs/.core/eval-baseline.json`
      with counts, reasons and spec names only. Make `eval sessions` print its
      delta against that file when it exists.
- [x] Add `eval-surfaces.test.js`:
  - the 2026-12-15 fixture gives 3 `off-hub`; a thread with an open review
    item beside a page with a verdict bar gives 1 `double-verdict`; a code
    both held and logged gives 1 `stale-waiting`;
  - stays silent: a hub link, a pass with one surface, and a claimed pass
    whose page says claimed all give zero.
- [x] Add `eval-score.test.js` and `eval-baseline.test.js`: the delta
      arithmetic, a missing baseline (no delta and no error), and a baseline
      file that contains no message text.
- [x] Record today's baseline from real sessions and commit it.
- [x] Extend the `eval` row in `docs/reference.html` with the surface
      counts and `eval baseline`, then run
      `node scripts/docs-freshness.js verify reference`.
- [x] Run `pnpm test`; green before the phase is done.

## Self-checks

- [x] The scorecard carries all three surface counts

  ```sh
  node packages/common/bin/skitterspec.js eval sessions --since 2026-12-01 --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));const s=r.surfaces||{};console.log(["offHub","doubleVerdict","staleWaiting"].every(k=>Number.isInteger(s[k]))?"surfaces ok":"missing")'
  ```

  - Expect: prints `surfaces ok`

- [x] The committed baseline holds no message text

  ```sh
  node -e 'const b=require("./specs/.core/eval-baseline.json");const bad=JSON.stringify(b).match(/"(text|message|content)"\s*:/);console.log(bad?"text found":"counts only")'
  ```

  - Expect: prints `counts only`
