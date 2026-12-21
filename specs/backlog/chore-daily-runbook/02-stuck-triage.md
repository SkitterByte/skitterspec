---
github_issue_id: "#655"
---

# Phase 2 — Is it stuck? triage, cross-links, freshness stamps ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** every "is this stuck?" signal the hub or CLI shows has one row saying
how to confirm it and what to do. Every command named runs, and the
docs-freshness stamps are current.

## Tasks

- [ ] Add "Is it stuck?" to `docs/runbook.html`: a table of Signal (in the
      hub's or CLI's own words) · Confirm with (read-only command) · Then.
      Rows: Look / stopped early · not seen since · cannot tell · Answer not
      picked up · Pick up (verdict nobody listened for) · red context ring ·
      held spec (Stopped) · canary failed · hub says reading again or shows an
      old time · project has no host. Take each wording from the source that
      prints it (`hub/page.js`, `host/server.js`, `env/needs.js`).
- [ ] Add the known false signal: a completed spec still listed by `host
      status` as stopped early (link the follow-up bug).
- [ ] Add "When in doubt", in order: read the transcript
      (`.spec-env/host/<spec>.jsonl`) or `~/.skitterspec/hub/hub.log`,
      `skitterspec restart`, then `/spec-resume <spec>` in a fresh tab.
- [ ] Link the new sections from `docs/hub.html` (Hosted agents and Limits)
      and update `docs/README.md`'s runbook row.
- [ ] Widen runbook.html's coverage `covers:` to the host and up sources it
      now describes (`packages/common/src/host/**`,
      `packages/common/src/up.js`), then run `node scripts/docs-freshness.js
      verify runbook hub`.
- [ ] Run `pnpm build && pnpm test` — green, including
      `scripts/docs-freshness.test.js`.

## Self-checks

- [ ] Every command the triage table names exists.

  ```sh
  for c in 'host status' 'host agents' 'host specs' 'spec-env run status --help' 'spec-env needs --help' 'canary status' 'hub status' 'status --board'; do skitterspec $c >/dev/null 2>/tmp/err.$$ ; grep -qi 'unknown' /tmp/err.$$ && echo "unknown: $c"; done; rm -f /tmp/err.$$; echo done
  ```

  - Expect: prints `done` with no `unknown:` line
