---
github_identifier: "#531"
github_url: "https://github.com/SkitterByte/skitterspec/issues/531"
---

# Hub live updates: no reloads

> **Type:** Feature
> **Name:** feat-hub-live-updates (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/531
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/src/hub/server.js, packages/common/src/hub/page.js, packages/common/src/hub/data.js, packages/common/src/env/specpage.js, packages/common/src/env/serve.js, packages/common/src/host/server.js
> **Epic:** epic-hub-agents
> **Waits on:** feat-agent-liveness, feat-hub-followups
> **Docs:** hub, review

## Summary

Hub pages and spec pages update themselves within two seconds of anything
changing: an agent starting or stopping work, a question arriving, a review
being pressed. Nobody has to reload.

## Problem

The hub draws once per load, from a board read that is cached for 20s and
takes 26s to make. The spec page polls every 5s and reloads the whole page
when something new arrives, which throws away whatever you were typing.
What you see is often out of date, so you can't trust it.

## Acceptance criteria

- The hub serves `GET /events` as `text/event-stream` behind the read token,
  and emits `roster`, `specs` and `needs` events when the host's state
  changes (proven by `node --test packages/common/test/hub-events.test.js`).
- An open hub page shows an agent going from working to idle within 2s, with
  no reload (proven by `hub-events.test.js` with a fake host, and phase 2's
  manual step).
- The spec page swaps in a changed section in place. A half-typed answer
  survives a new question arriving (proven by `node --test
  packages/common/test/specpage-live.test.js`).
- If the stream drops, the page says "reconnecting" and falls back to a
  poll every 10s. It never shows old data as current (proven by
  `hub-events.test.js`).

## Decisions

1. **Server-sent events, not WebSockets.** It is one-way, plain HTTP, has no
   dependency, reconnects on its own, and works through Tailscale. Sending
   from the page stays a POST. Rejected: WebSockets, since the page sends
   rarely.
2. **The hub subscribes to each project's host** (`GET /events` on the
   host). It fans the events out to its browsers, so nothing polls the board
   in steady state.
3. **Events carry data, not "please reload".** The page re-renders only the
   section that changed, from server-rendered HTML fragments. Typed input is
   never replaced.
4. **A stale view is labelled.** A page whose stream has dropped shows when
   it last heard from the hub (`.claude/rules/negative-checks.md`).

## Solution overview

The host daemon emits an event when its roster, spec index or need stores
change. The hub holds one SSE connection per host and re-broadcasts to its
browsers, keyed by project. Pages carry a small client that subscribes and
swaps `data-live="<key>"` sections for the fragments the hub renders. The
spec page swaps its 5s reload loop for the same client.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Endpoint | add | hub `GET /events`, host `GET /events` (SSE) |
| Endpoint | add | hub `GET /fragment/<key>` (section HTML) |
| Route/UI | update | hub and spec pages: live sections, reconnect banner |
| Route/UI | remove | spec page 5s poll-and-reload |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Event streams: host and hub | ✅ | [01-event-streams.md](01-event-streams.md) |
| 2 | Live pages: hub and spec page | ✅ | [02-live-pages.md](02-live-pages.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created.
- 2026-12-10 — `feat-hub-followups` phase 2 (a 5s poll) was cancelled in favour of this spec. This one waits on follow-ups because both edit `hub/page.js` and `hub/server.js`.
- 2026-12-10 — Started. The branch was forked before both waits landed, so it
  was rebased onto main (unpushed, three spec commits) before phase 1.
- 2026-12-10 — Phase 1: the hub's routes are `/_events` and `/_fragment/<key>`,
  not `/events` and `/fragment/<key>`. A leading underscore can never be a
  spec or project name, as with `_day` and `_forward`. The host keeps `/events`.
  A fragment is cut from the full page by its `data-live` attribute, so it
  draws exactly as the page does. Phase 2 adds those attributes. The hub opens
  host streams only while a browser is listening. The host re-reads needs as
  soon as `.spec-env/reviews` changes, not when the 10s cache runs out.
- 2026-12-10 — Phase 2: the spec page gets its stream from its own review
  server (`<spec>/events`, which watches that spec's sidecars in
  `.spec-env/reviews`), not from the hub. The hub's proxy passes event
  streams through unbuffered, so a spec page open inside the hub stays live.
  On the hub, agent state comes from heartbeats read on every request, so it
  shows within 2s. A new need waits for the board, which is re-read in the
  background on a host's `needs`/`specs` event, and the page re-draws on the
  `board` event that follows. While a section holds the focus or typed input,
  it is not swapped. On the hub that section is the whole `main`.
- 2026-12-11 — Phase 2's phone check moved from the hub's Agents view to the spec page. Agent mode is off in this project (`session.title` is `true`), so no session writes a heartbeat and the Agents view has nothing to update. The spec page uses the same live client.
- 2026-12-11 — `spec-env review serve` always starts the repo's installed daemon (`node_modules/@skitterbyte/skitterspec`), not the code it was run from, so the phone check runs the branch's `serve.js` directly. It writes the server's pid to the usual pidfile, so `serve --stop` still stops it.
- 2026-12-11 — Completed; all phases done, tests green.
