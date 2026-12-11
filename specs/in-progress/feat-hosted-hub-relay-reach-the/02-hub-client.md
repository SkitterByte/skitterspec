---
github_issue_id: "#554"
---

# Phase 2 — Hub client: opt-in filter, push and heartbeat ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a configured hub pushes the rows of opted-in projects to the relay on every change and on a 30 s heartbeat, outbound only. Proven against an in-process relay.

## Tasks

- [x] Read `hub.relay` from each project's `env.config.json` (default off) and `relay.url` / `relay.secretEnv` from user settings. Never read or print the secret's value beyond sending it.
- [x] `hub/relay-client.js`: filter the model to opted-in projects. Others are dropped entirely: their rows, groups, counts and names.
- [x] Push on the hub's change signal (`feat-hub-live-updates`) and on a 30 s heartbeat; send `machine` from `machine.json`.
- [x] Back off on failure (capped exponential). Never block or slow the local hub, and log one line per state change, not per retry.
- [x] The hub server starts the client when the URL is set and the variable resolves. An unset variable is reported once and the client does not start.
- [x] `skitterspec hub relay status`: url, last push, last error, opted-in projects.
- [x] Tests: `packages/common/test/hub-relay-client.test.js` (a project not opted in is absent from the request body; a push follows a change; the heartbeat fires; a relay that is down backs off and the hub keeps serving; a missing secret variable starts nothing).
- [x] Update `docs/reference.html` (config keys, the `hub relay` verb) and run `node scripts/docs-freshness.js verify reference`; `pnpm build` and `pnpm test` green.
