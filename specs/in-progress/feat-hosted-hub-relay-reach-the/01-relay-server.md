---
github_issue_id: "#553"
---

# Phase 1 — Relay server: snapshot ingest, render, staleness ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a `packages/relay` server that accepts a hub's snapshot under the hub secret and renders it with `renderHubPage`, labelled stale after two missed heartbeats. Proven by in-process tests.

## Tasks

- [ ] Scaffold `packages/relay` (`private: true`, CommonJS, zero dependencies beyond the workspace's common package) with `src/server.js`, `src/store.js` and `bin/relay.js`, configured by env: port, data dir and secret variable.
- [ ] `store.js`: a JSON file store on the data dir (snapshots by machine id, written atomically with tmp + rename). An unreadable file is reported and kept, never overwritten (`negative-checks.md` rule 4).
- [ ] `PUT /api/machines/<id>/snapshot`: constant-time secret check; 401 with nothing stored on a wrong or missing secret; a size cap; store `{ model, machine, readAt, receivedAt }`.
- [ ] `GET /`: merge the snapshots, group rows by machine label (D8), and render with `renderHubPage` and the hub stylesheet. For now it is gated by the hub secret as a bearer; pairing replaces this in phase 3.
- [ ] Staleness: a machine silent for more than 2 heartbeat intervals renders "last seen <time> — cannot tell", with its rows greyed and kept. Reuse `feat-hub-live-updates`' stale label where it fits.
- [ ] Tests: `packages/relay/test/ingest.test.js` (a good secret stores; a wrong or missing one gets 401 and stores nothing; an oversize body is refused) and `render.test.js` (rows match a local `renderHubPage` of the same model; a forwarded clock shows the stale label with rows intact; an empty store says no machine has connected, not "nothing in flight").
- [ ] Wire the package into `pnpm test`; `pnpm build` and `pnpm test` green.

## Notes

The `GET /` bearer gate is a stopgap inside this phase only. Phase 3 puts
pairing in front of every page route before anything ships.
