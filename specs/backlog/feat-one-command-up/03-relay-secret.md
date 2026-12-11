---
github_issue_id: "#578"
---

# Phase 3 — Relay secret stored once ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the relay's secret is set once, by a person, and the hub (started by anyone, Claude included) pushes with no variable exported.

## Tasks

- [ ] `skitterspec relay secret set`: prompt on the TTY without echo (refuse with no TTY, so it cannot be piped from a chat), write it to skitterspec's credentials store. `clear` removes it; `status` says set or not set, never the value.
- [ ] Register it as person-only: the secret guard refuses it for Claude, and `commandsref.js` lists it under person-only commands.
- [ ] `startRelayClient`: the variable `relay.secretEnv` names wins; else the stored secret; else not started, saying both places it looked.
- [ ] `hub relay status` and `skitterspec up` say where the secret came from (`env`, `store`, `none`), never its value.
- [ ] Tests: `packages/common/test/relay-secret.test.js` (no TTY refuses; set then the client starts with no env; env overrides store; clear stops it; status prints no value; the status file holds no value). `pnpm build` and `pnpm test` green.
