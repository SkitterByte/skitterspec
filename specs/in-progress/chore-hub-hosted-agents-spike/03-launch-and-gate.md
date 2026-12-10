---
github_issue_id: "#514"
---

# Phase 3 — Start from a page, review gate, two at once ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a spec started from a loopback page, with no terminal open, reaches
its review page, the verdict pressed there carries it on, and two specs run at
once without crossing.

## Tasks

- [x] Write `scripts/spikes/hub-host/server.js`: bound to `127.0.0.1`,
      requiring the hub's token, listing the project's specs with `start`,
      `next` and `resume` buttons, plus the sessions running
- [x] Refuse anything but the three verbs and a spec name the project
      resolves; no free-text prompt reaches a session
- [x] Hand a session that ends waiting on a verdict back to `run.js` when the
      verdict lands, through the engine's `review wait` and `--claim-since`
- [x] Start two toy specs at once and check that each stays in its own
      worktree, keeps its own session id, and claims only its own verdict
- [x] Unit-test the route refusals (no token, unknown verb, unknown spec,
      free text); `pnpm test` green

## Manual steps

- [x] Start a spec from the page and finish its phase from the hub
  - Where: the spike page on loopback, then the hub on your phone

  ```sh
  node scripts/spikes/hub-host/server.js
  ```

  - Result: phase 1's review page appears in the hub and the verdict resumes
    the session; say which verdict and what happened next
  - Done 2026-12-10: both toys were started from the spike page (loopback,
    via curl). On the phone, Commit on `chore-spike-toy` woke its session,
    which committed `9ffb1a1f`; Request changes ("howdy") on
    `chore-spike-ask` woke its session, which made the change
