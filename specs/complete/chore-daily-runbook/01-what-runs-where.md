---
github_issue_id: "#654"
---

# Phase 1 — What runs where, and the day template ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a reader of `runbook.html` can name every process on their machine,
who starts it and where it writes, and can follow a template for a working day.

## Tasks

- [x] Confirm the process facts against the code before writing:
      `src/up.js` (what `up`/`restart`/`down` touch), `src/host/command.js`
      and `host/drive.js` (host lifecycle, lazy start), `hub/data.js` and
      `hub/events.js` (board read, event relay), `hub/agents.js` and
      `host/roster.js` (heartbeats, liveness states). Note each fact's source
      in this file's Notes.
- [x] Add "What runs where" to `docs/runbook.html`: an inline SVG (see the
      `artifact-diagramming` conventions for legibility in both themes),
      plus a per-process table with columns Process · Started by · Stopped by ·
      State and log.
- [x] Add a paragraph on why `skitterspec up` starts no host and what does
      (a hub verb, `skitterspec host start`), linking the follow-up (idea [#656](https://github.com/SkitterByte/skitterspec/issues/656)).
- [x] Rework "The day" into "A day": start of day, check-ins and end of day,
      each a short list of action plus command or hub control. Keep the five
      board groups. Add a short note for a checkout that lives in a VM.
- [x] Add the new sections to the page's nav anchors, and run
      `pnpm build && pnpm test` — green.

## Self-checks

- [x] The page names every process.

  ```sh
  m=0; for t in 'skitterspec hub' 'review server' 'skitterspec host' 'heartbeat' 'skitterspec up' 'host.maxSessions' '~/.skitterspec/hub/' '.spec-env/host/'; do grep -qF "$t" docs/runbook.html || { echo "missing: $t"; m=1; }; done; [ $m = 0 ] && echo "all present"
  ```

  - Expect: prints `all present`

## Notes

- `skitterspec up` starts the hub and review servers only. `runUp` in
  `packages/common/src/up.js` has no host dependency, and its JSON carries
  no host key. From this worktree on 2026-12-21:

  ```
  $ skitterspec up --json --no-qr | jq -c 'keys'
  ["hub","phone","problems","relay","reviews","verb"]
  ```
- A host starts on the first hub verb: `startHostFor` in
  `packages/common/src/host/drive.js`. Its state lives in
  `~/.skitterspec/host/<project>-<id>/` (`host/command.js`), and transcripts in
  `<project>/.spec-env/host/<spec>.jsonl` (`host/session.js`).
- `host.maxSessions` defaults to 3: `host/server.js`.
- The hub reads `status --board --all-projects` as a child process
  (`hub/data.js`) and relays host `/events` (`hub/events.js`).
- Review server ports are derived per project, not fixed: ereqs is on 7715,
  skitterspec on 7760 (`.spec-env/review-serve.json`). The diagram says
  "own port".
- Nothing registers with launchd or systemd (grep finds none), so nothing
  restarts itself after a reboot.
