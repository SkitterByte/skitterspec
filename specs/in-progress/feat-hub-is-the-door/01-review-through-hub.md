---
github_issue_id: "#633"
---

# Phase 1 — The review stack hands out the hub ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `spec-env review` prints the hub's three tiers for the spec, starting
the hub when it is down, and a verdict pressed there is claimed as today.

## Tasks

- [ ] Add `packages/common/src/hub/link.js`: `hubLinks({ dir, config, project, spec })`
      returns the hub's tiers for `/?row=<project>/<spec>`, with the spec's
      grant code where the review link carries one, or `{ fallback, why }`
- [ ] Start the hub from the resolver when it is not running, with the same
      code `skitterspec up` uses (`upDeps().hub.start`); never restart a running one
- [ ] Print the hub tiers in `reviewStackText` and name them in `waitCovers`;
      on fallback print today's stack and a `hub: <why>` line
- [ ] Keep the review server's tiers in `--json` as `direct`
- [ ] Add `packages/common/test/hub-link.test.js`: hub stack, grant code,
      start-when-down, fallback with reason, a running hub left alone
      (stays silent), and a verdict POSTed through the hub's forward that
      `review --claim-since` claims
- [ ] Update `docs/reference.html` (the review stack) and stamp it
      (`node scripts/docs-freshness.js verify reference`)
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done

## Self-checks

- [ ] The review stack is the hub's

  ```sh
  node packages/common/bin/skitterspec.js spec-env review feat-hub-is-the-door --json | node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8"));const u=(j.tiers||[]).find(t=>t.tier==="local").url;console.log(/\/[0-9a-f]{32}\/\?row=/.test(u)?"hub link":"not hub: "+u)'
  ```

  - Expect: prints `hub link`
