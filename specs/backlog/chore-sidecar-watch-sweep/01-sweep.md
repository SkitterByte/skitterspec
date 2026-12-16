---
github_issue_id: "#626"
---

# Phase 1 — Sweep behind fs.watch, and a test that holds under load ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `watchSidecars` reports a sidecar change within one sweep even when
`fs.watch` stays silent, and the real-filesystem test passes on a loaded Mac.

## Tasks

- [ ] Add `sweepMs` (default 15000) to `watchSidecars` in
      `packages/common/src/env/serve.js`: record the newest `<spec>.*` mtime,
      re-read it on an unref'd interval, and call the debounced `onChange`
      when it has advanced; the stop clears the interval too
- [ ] Add a blind-spot comment beside the mtime comparison
      (`.claude/rules/negative-checks.md` rule 2): a write within the
      timestamp resolution of the last sweep goes unseen until the next one
- [ ] Test: an injected `watchImpl` that never fires, then a write to
      `feat-x.questions.json`, raises one change within `sweepMs`
- [ ] Test: stays silent across several sweeps with nothing written, and
      with only `feat-y.*` written
- [ ] Change `specpage-live.test.js:452` to pass a short `sweepMs` and wait up
      to a bound for the change, not a fixed 300 ms
- [ ] Run `pnpm test`; green before the phase is done

## Self-checks

- [ ] The real-filesystem test passes 20 times in a row with every core busy

  ```sh
  n=$(sysctl -n hw.ncpu 2>/dev/null || nproc); pids=""; for i in $(seq "$n"); do yes > /dev/null & pids="$pids $!"; done; ok=0; for i in $(seq 20); do node --test --test-name-pattern="sidecar of the spec" packages/common/test/specpage-live.test.js >/dev/null 2>&1 && ok=$((ok+1)); done; kill $pids; echo "passed $ok of 20"
  ```

  - Expect: prints passed 20 of 20
