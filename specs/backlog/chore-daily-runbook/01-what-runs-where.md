---
github_issue_id: "#654"
---

# Phase 1 — What runs where, and the day template ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a reader of `runbook.html` can name every process on their machine,
who starts it and where it writes, and can follow a template for a working day.

## Tasks

- [ ] Confirm the process facts against the code before writing:
      `src/up.js` (what `up`/`restart`/`down` touch), `src/host/command.js`
      and `host/drive.js` (host lifecycle, lazy start), `hub/data.js` and
      `hub/events.js` (board read, event relay), `hub/agents.js` and
      `host/roster.js` (heartbeats, liveness states). Note each fact's source
      in this file's Notes.
- [ ] Add "What runs where" to `docs/runbook.html`: an inline SVG (see the
      `artifact-diagramming` conventions for legibility in both themes),
      plus a per-process table with columns Process · Started by · Stopped by ·
      State and log.
- [ ] Add a paragraph on why `skitterspec up` starts no host and what does
      (a hub verb, `skitterspec host start`), linking the follow-up.
- [ ] Rework "The day" into "A day": start of day, check-ins and end of day,
      each a short list of action plus command or hub control. Keep the five
      board groups. Add a short note for a checkout that lives in a VM.
- [ ] Add the new sections to the page's nav anchors, and run
      `pnpm build && pnpm test` — green.

## Self-checks

- [ ] The page names every process.

  ```sh
  for t in 'skitterspec hub' 'review server' 'skitterspec host' 'heartbeat' 'skitterspec up' 'host.maxSessions' '~/.skitterspec/hub/' '.spec-env/host/'; do grep -qF "$t" docs/runbook.html || echo "missing: $t"; done; echo done
  ```

  - Expect: prints `done` with no `missing:` line

## Notes

<!-- fact → source file, filled in during the build -->
