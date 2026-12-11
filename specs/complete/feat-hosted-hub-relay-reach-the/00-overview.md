---
github_identifier: "#487"
github_url: "https://github.com/SkitterByte/skitterspec/issues/487"
---

# Hosted hub relay: reach the hub from anywhere without moving it

> **Type:** Feature
> **Name:** feat-hosted-hub-relay-reach-the (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/487
> **Area:** packages/relay/ (new), packages/common/src/hub/{server,data,forward,command}.js, packages/common/src/hub/relay-client.js (new), packages/common/src/settings/, packages/common/src/cli.js, docs/hub.html, docs/reference.html
> **Run:** auto
> **Epic:** epic-hub-agents
> **Waits on:** feat-hub-live-updates, feat-hub-followups
> **Docs:** hub, reference

## Summary

The hub on your laptop opens an outbound connection to a small relay server you
host yourself. It sends the relay its rows and collects the verdicts and answers
queued there. The hub can then be read and answered from a phone anywhere, with
no tailnet or LAN, while all the work stays on the laptop.

## Problem

The issue as filed:

> The local hub opens an outbound connection, sends its model up and collects
> queued verdicts. data.js already builds one serialisable model, page.js is pure
> so a server can render from a snapshot, and the one forwarded write becomes a
> queue.
>
> Not a hosted hub: a server cannot read worktrees, unpushed work, gates or
> heartbeats.
>
> Open problems: rows go stale while a laptop sleeps (a cannot-tell, not
> empty); real auth and tenancy in place of the path token; per-project opt-in,
> because diffs and spec text leave the machine (D7, feat-tracker-owns-status
> phase 6); self-host first (D5).

Today the hub can be reached only on loopback, the LAN or a tailnet
(`hubTiers`, `hub/server.js`). A reader away from all three cannot see what is
waiting or answer it. `feat-hub-relay-ready` (#484) laid the groundwork: a
machine id on every heartbeat, and passes that carry `passId`, `phase` and
`head`, so a pass delivered twice is not minted twice and a late one is refused.

## Acceptance criteria

- A relay started with a hub secret accepts a snapshot only from a hub that holds that secret. It refuses a wrong or missing secret with 401 and stores nothing (proven by `packages/relay/test/ingest.test.js`)
- A paired browser on the relay sees the same rows as the local hub page, rendered by the same `renderHubPage`. An unpaired browser gets the pairing page and no row text (proven by `packages/relay/test/render.test.js`)
- A project without `hub.relay: true` in its `env.config.json` never appears in what the hub sends, not even as a name (proven by `packages/common/test/hub-relay-client.test.js`, which asserts the request body)
- After two missed heartbeats the relay page says when the machine was last seen and that its rows cannot tell. The rows stay, greyed, and are never emptied (proven by `render.test.js` with a clock moved forward)
- A verdict or answer sent on the relay while the hub is away is delivered once the hub reconnects. The relay shows the outcome the project server returned (`received`, `spent`, or refused as stale), never a silent drop. Delivering the same pass twice mints no second code (proven by `packages/common/test/hub-relay-queue.test.js`, an in-process relay plus a hub and a review server)
- From a phone on cellular, a paired browser reads this repo's rows on a self-hosted relay and sends a verdict that a waiting `/spec-next` claims (proven by phase 4's manual steps)

## Decisions

1. **A relay, not a hosted hub.** The relay holds snapshots and a queue, and
   nothing else. It never reads a repo, a worktree, a gate or a heartbeat.
   This carries `feat-hub-relay-ready` D1 forward.
2. **The server is a new package in this monorepo, `packages/relay`.** It is
   `private: true` and ships as a Dockerfile, run behind your own TLS proxy.
   It renders with the workspace's own `renderHubPage`, so the relay page cannot
   drift from the hub's. This follows `feat-tracker-owns-status` D5 (self-host
   first, one container) but rejects its separate repo: the server would have to
   track a model that three in-flight specs are still changing. It can move
   there once that repo exists. Publishing to npm waits for a hosted instance;
   it would add a tag series to `release.js` with no user yet.
3. **v1 relays the hub rows plus verdicts and answers, never spec diff pages.**
   This is the smallest slice that lets a phone reader act. Relaying rendered
   review pages (D7's "rendered diff page and verdict") is a later spec with
   its own opt-in.
4. **Outbound HTTPS: push plus long-poll.** The hub POSTs its model when it
   changes, plus a heartbeat every 30 s. It holds a long-poll GET open for
   queued writes. Built-in `fetch`, no dependency, and it passes proxies and
   NAT. A WebSocket was rejected because its server side needs a dependency.
   Riding `feat-hub-live-updates`' SSE was rejected because that is inbound to
   the laptop.
5. **Auth: one tenant per relay.** The hub authenticates with a shared secret
   read from an env var. The operator sets it on the container and in their
   own terminal, never through Claude. The hub's settings hold
   `relay.url` and `relay.secretEnv` (the variable's name, `tokenEnv`-style).
   A browser gets in by **pairing from the local hub**: a paired device there
   mints a one-time code, which the relay exchanges for a device cookie. This
   is `feat-hub-followups` D2's model carried over. Device flow and
   multi-tenancy (`feat-tracker-owns-status` D6) were rejected for v1 as a much
   bigger build. The path token was rejected because the issue asks for real
   auth.
6. **Opt-in per project, off by default.** `hub.relay: true` in that
   project's committed `env.config.json`, so a team decides together. A
   project that has not opted in is **absent** from the snapshot: not
   redacted, not counted. A per-machine switch was rejected because it would
   send every private project along with the one public one.
7. **Staleness is labelled, writes are queued, and stale passes are refused.**
   After two missed heartbeats the machine's rows show "last seen <time> —
   cannot tell". They stay greyed, never emptied (`negative-checks.md` rule 4).
   A write sent meanwhile queues with its `passId`. On reconnect the hub
   delivers it through the existing loopback senders (`createVerdictSender`,
   `createAnswerSender`). The project server's verdict, including
   relay-ready's stale refusal, goes back to the relay and is shown to the
   sender. Blocking writes while offline was rejected: leaving a verdict for
   later is the point.
8. **Several machines, one relay.** Each snapshot is keyed by the machine id
   from `~/.skitterspec/hub/machine.json`. The relay page groups rows by
   machine label, which answers `feat-hub-relay-ready` D3 ("the relay spec
   decides how to show it").
9. **Joins `epic-hub-agents` and waits on `feat-hub-live-updates` and
   `feat-hub-followups`.** It reuses their change stream (to know when to push),
   their stale-view labelling and their pairing store, and does not build
   second copies.
10. **Runs auto.** Every phase is built without stopping. Phase 4 ends on
    manual steps that only a person can do.

## Solution overview

- **Relay (`packages/relay`)**: a zero-dependency `node:http` server with a
  JSON file store on one volume (snapshots, queue, paired devices).
  - `PUT /api/machines/<id>/snapshot` (hub secret): stores the model and `readAt`.
  - `GET /api/machines/<id>/writes?wait=25` (hub secret): long-poll for queued writes.
  - `POST /api/writes/<writeId>/outcome` (hub secret): records what the project server answered.
  - `POST /pair` exchanges a one-time code for a device cookie.
  - `GET /` (paired) renders `renderHubPage` over the merged snapshots. Each
    row's verdict and answer controls post to `POST /w/...` (paired), which
    queues the write.
- **Hub client (`hub/relay-client.js`)**: started by the hub server when
  `relay.url` is set and the secret variable resolves. It filters the model
  to opted-in projects, pushes on change and on the heartbeat, long-polls for
  writes, hands each to the existing sender, and posts the outcome back. It
  backs off on failure and never blocks the local hub.
- **Pairing**: `skitterspec hub relay pair`, or a button on the local hub for a
  paired device, mints a one-time code (5 minutes, single use) and pushes its
  hash to the relay.
- **Ship**: a `Dockerfile` and a Caddy example in `docs/hub.html`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Package | add | `packages/relay` (private, Dockerfile) |
| Endpoint | add | relay: snapshot PUT, writes long-poll GET, outcome POST, `/pair`, page `/`, `/w/...` |
| Config | add | `env.config.json` `hub.relay` (per project, default off) |
| Config | add | user settings `relay.url`, `relay.secretEnv` |
| CLI | add | `skitterspec hub relay <status\|pair>` |
| Data leaving the machine | add | opted-in projects' hub rows: spec names, sentences, questions |
| Hub server | update | starts the relay client when configured |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Relay server: snapshot ingest, render, staleness | ✅ | [01-relay-server.md](01-relay-server.md) |
| 2 | Hub client: opt-in filter, push and heartbeat | ✅ | [02-hub-client.md](02-hub-client.md) |
| 3 | Pairing and queued verdicts and answers | ✅ | [03-queued-writes.md](03-queued-writes.md) |
| 4 | Container, docs and the phone check | ✅ | [04-ship-and-prove.md](04-ship-and-prove.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created from #487 (labelled `idea`). Grilled: package in this repo, rows plus verdicts and answers only, hub secret plus paired browsers, push plus long-poll, per-project opt-in, label-queue-refuse staleness, member of epic-hub-agents, runs auto, phone check last.
- 2026-12-11 — Phase 1: the branch was rebased onto main before building (it forked from a commit older than both waited-on specs' landings). `cardHtml` gains one additive `stale` class, styled in `hub.css`, so a relay's silent machine greys its rows; a local row never carries it. A silent machine is shown through the page's existing cannot-tell state (`model.cannotTell`), not a new one. The relay page drops the hub's live script (no event stream on the relay) and re-reads itself every 30 s; two follow-on tasks added to phase 3 (the refresh vs a half-typed answer, and the inherited `host pair` line).
- 2026-12-11 — Phase 2: `relay.url` / `relay.secretEnv` live in their own `~/.skitterspec/hub/relay.json`, not the hub's `settings.json`, which `hub rotate` rewrites whole. What is sent is a whitelist of the fields the page draws: no `repo`, `worktree`, start command, drive address (it carries the hub token), session id or plan limits. The hub's event fan-out only listened while a browser was open, so it gains `retain()` and an active relay client holds it, pushing on the same changes; each heartbeat reads the board as an open hub page would. `hub relay status` reports the daemon's own status file, never this shell's environment.
- 2026-12-11 — Phase 3: the relay takes the hub page's own form action, `POST /_forward/<project>/<spec>`, in place of the planned `/w/<machine>/...`, so the page is drawn unchanged; the row's machine and project come from the merged model. Board rows carry no commit, so staleness is by phase: a queued verdict carries the phase its reader saw (`reviewPhase`, new on the model) and the verdict sender refuses it before sending once the spec has moved on; the server's head check at claim still applies. The hub answers a question in place only where its page is served, so the client sends `localServed` and the page honours it on a relay row. Answers carry no passId on the project's route, so an answer re-delivered after a hub crash between delivery and report is refused as already answered, shown as refused, never a second answer. Pairing: `hub relay pair` reads the secret from the shell; the hub's `_relay-pair` page mints through the running hub for when it is not set there.
- 2026-12-11 — Phase 4: the image builds from the repo root (`-f packages/relay/Dockerfile`), since the relay draws with the common package's page; it copies that package in and installs nothing. The relay listens on 7792, not 7791, which is the hub's own tailnet door. Manual step 6 now presses Commit: a hub row offers only the committing verdicts, and Request changes lives on the spec page the relay does not carry. The auto run stops here for the manual steps.
- 2026-12-11 — Phase 4 phone check, run from the hub. The relay ran on this laptop in Docker behind Tailscale Funnel (port 8443); the hub ran this branch's engine, since the installed 25.7.0 has no relay code. Proven by hand: relay up, hub pushing only this repo, a phone on cellular paired, rows matching, an answer sent from the phone delivered through the relay (25 ms), and the stale label with the hub stopped. Queued-then-delivered was left to `hub-relay-queue.test.js`, by the operator's choice. Found and fixed on the way: `relay.url` accepts an address with no scheme; the relay serves Today, the manifest and icons, sends agent links to Agents and answers anything else with a page, not bare JSON; the relay page no longer reloads itself, which jumped a phone back to the top. Branch rebased onto main mid-phase for the hub's live-swap fixes. Ideas filed: #564 (since fixed on main by bug-live-swap-hides-copy), #565, #566.
- 2026-12-11 — Auto run ended (pause): phases 1–4 built, committed as eb23ec52, e98457c1, 2db79045, a5124578 and 3e1b5d76 (hashes after the mid-run rebase). It stopped once, at phase 4's manual steps.
- 2026-12-11 — Completed; all phases done, tests green. Deferred by choice: the hand-run check of a press queued while the hub is away (covered by hub-relay-queue.test.js).
