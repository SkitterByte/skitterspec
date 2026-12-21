---
github_issue_id: "#655"
---

# Phase 2 — Is it stuck? triage, cross-links, freshness stamps ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** every "is this stuck?" signal the hub or CLI shows has one row saying
how to confirm it and what to do. Every command named runs, and the
docs-freshness stamps are current.

## Tasks

- [x] Add "Is it stuck?" to `docs/runbook.html`: a table of Signal (in the
      hub's or CLI's own words) · Confirm with (read-only command) · Then.
      Rows: Look / stopped early · not seen since · cannot tell · Answer not
      picked up · Pick up (verdict nobody listened for) · red context ring ·
      held spec (Stopped) · canary failed · hub says reading again or shows an
      old time · project has no host. Take each wording from the source that
      prints it (`hub/page.js`, `host/server.js`, `env/needs.js`).
- [x] Add the known false signal: a completed spec still listed by `host
      status` as stopped early (link the follow-up bug, idea [#657](https://github.com/SkitterByte/skitterspec/issues/657)).
- [x] Add "When in doubt", in order: read the transcript
      (`.spec-env/host/<spec>.jsonl`) or `~/.skitterspec/hub/hub.log`,
      `skitterspec restart`, then `/spec-resume <spec>` in a fresh tab.
- [x] Link the new sections from `docs/hub.html` (Hosted agents and Limits)
      and update `docs/README.md`'s runbook row.
- [x] Widen runbook.html's coverage `covers:` to the host and up sources it
      now describes (`packages/common/src/host/**`,
      `packages/common/src/up.js`), then run `node scripts/docs-freshness.js
      verify runbook hub`.
- [x] Run `pnpm build && pnpm test` — green, including
      `scripts/docs-freshness.test.js`.

## Self-checks

- [x] Every command the triage table names exists.

  ```sh
  u=0; for c in 'host status' 'host agents' 'host specs' 'hub status' 'canary status' 'status --board' 'spec-env review waiting' 'spec-env run status chore-daily-runbook' 'spec-env needs chore-daily-runbook'; do skitterspec $c 2>&1 | grep -qiE 'unknown (command|verb)|^Usage:' && { echo "bad: $c"; u=1; }; done; h=$(skitterspec --help 2>&1); for v in 'skitterspec up ' 'skitterspec restart ' 'skitterspec agent release '; do printf '%s' "$h" | grep -qF "$v" || { echo "not in help: $v"; u=1; }; done; skitterspec host x 2>&1 | grep -q 'start|stop' || { echo "no host start"; u=1; }; skitterspec canary x 2>&1 | grep -q '<run' || { echo "no canary run"; u=1; }; [ $u = 0 ] && echo "all commands known"
  ```

  - Expect: prints `all commands known`
