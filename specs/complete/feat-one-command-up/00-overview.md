---
github_identifier: "#575"
github_url: "https://github.com/SkitterByte/skitterspec/issues/575"
---

# One command to bring the hub, review servers and relay up

> **Type:** Feature
> **Name:** feat-one-command-up (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/575
> **Area:** packages/common/src/cli.js, packages/common/src/up.js (new), packages/common/src/env/serve.js, packages/common/src/hub/{server,command,relay-config,relay-client}.js, packages/common/src/relaycmd.js (new), packages/relay/, scripts/build-dist.js, docs/hub.html, docs/reference.html
> **Run:** auto
> **Docs:** hub, reference

## Summary

`skitterspec up`, `down` and `restart` bring the hub, the project's review
server and the relay connection up in one go and print every address you
need. A review server keeps its link across restarts, the relay's secret is
stored once instead of exported every time, and `skitterspec relay up --local`
runs a relay on this laptop with its public address set up for you.

## Problem

Getting the hub reachable today means remembering several commands, ports and
addresses, in the right order and the right shell. `hub stop`/`hub start` with
the relay secret exported, `spec-env review serve --host 0.0.0.0`, a Docker
build from the right folder, a Tailscale Funnel line, and the URLs each prints.
A review server restart mints a new token, so every open link dies, which is
why "never restart the review server" became a rule. The phone check on
feat-hosted-hub-relay-reach-the (2026-12-11) tripped on nearly all of it: the
wrong engine running the hub, the secret not exported, a URL nobody knew, and
a hub left running from a deleted worktree.

## Acceptance criteria

- `skitterspec up` starts whatever of the hub and this project's review server is not running, leaves what is running alone, and prints local, network, tailnet and relay addresses with a QR code for the phone (proven by `packages/common/test/up.test.js`)
- `skitterspec restart` restarts both, and every link printed before the restart still opens after it (proven by `up.test.js`, which restarts a review server and fetches the old URL)
- `skitterspec up --all` brings up the review server of every skitterspec project on this machine; `down` stops what `up` started (proven by `up.test.js` over two fixture projects)
- Each line says which engine is running it, version and path, and flags a server running code that no longer exists on disk (proven by `up.test.js` with a deleted engine path)
- `skitterspec relay secret set` asks for the secret in the terminal without echoing it and stores it; the hub then pushes with no variable exported, and an exported variable still wins (proven by `packages/common/test/relay-secret.test.js`)
- `skitterspec relay up --local` builds and runs the relay container from the installed skitterspec, opens Tailscale Funnel, sets `relay.url` and prints the phone address; `relay down` undoes all three (proven by `relay-local.test.js` with Docker and Tailscale stubbed, then phase 4's manual steps for real)

## Decisions

1. **One command now; merging the review server into the hub is later and separate.** This spec makes the two processes easy to run together and safe to restart. Folding review pages into the hub process touches the wait and claim path, so it gets its own spec.
2. **Top-level `skitterspec up | down | restart`.** These are the verbs people reach for. Rejected: `hub up` (hides that review servers and the relay come along), and a repo script (no help in other projects).
3. **A review server keeps its token across restarts.** It is stored in the project's `.spec-env/review-serve.json` and reused. `spec-env review serve --rotate` mints a new one deliberately, as `hub rotate` does. This retires the "never restart the review server" rule. Rejected: leave tokens per start (restarts keep breaking links).
4. **`up` covers this project by default; `--all` covers every project on the machine.** The project list is the one the hub already reads. Rejected: always every project (starts servers nobody is using).
5. **Every line names its engine.** Version and path for each running process, with a flag when that path is gone or differs from the engine running the command. The phone check lost an hour to a hub on the old installed engine and then one on a deleted worktree.
6. **The relay secret is stored once, by a person.** `skitterspec relay secret set` prompts in the terminal without echo and writes it to skitterspec's credentials store, which the secret guard already shields. The hub reads it from there, and an exported variable still wins. It is person-only: Claude never runs it.
7. **Claude may run `up`, `down` and `restart`.** With tokens kept they break no links and touch no secret, so Claude can bring things back after a rebase or an engine change.
8. **`relay up --local` ships with skitterspec.** `packages/relay` (no dependencies of its own) goes into the published distribution, and the image builds from the installed package, so it works in any project. It runs the container, opens Funnel on 8443 (the hub's tailnet door holds 443), sets `relay.url` to the local address and prints the public one. Rejected: checkout-only (useless elsewhere), and a published image (needs a registry and a release step).
9. **Runs auto.** Phase 4 ends on manual steps with real Docker and Tailscale.

## Solution overview

- **`up.js`**: a planner over three things: the hub (`hub/command.js`'s start/stop), each project's review server (`ensureReviewServer`), and the relay client (inside the hub). `up` starts the missing, `restart` stops then starts, `down` stops what `up` started. Each prints a line: name, state, engine (version · path · `gone` or `differs`), and its addresses. The block ends with the phone link and a QR code.
- **Kept tokens**: `review-serve.json` gains `token`; a start reuses it unless `--rotate`.
- **Relay secret**: `relay secret set|clear|status`. `startRelayClient` reads the env var first, then the store.
- **`relay up --local | down`**: Docker build from the installed package's `relay/` folder, `docker run` with the volume, `tailscale funnel --bg --https=8443`, `relay.url` set, and the public URL printed. Stubbed `docker` and `tailscale` runners in tests.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `skitterspec up`, `down`, `restart` (`--all`, `--json`) |
| CLI command | add | `skitterspec relay secret <set\|clear\|status>`, `relay up --local`, `relay down` |
| CLI command | update | `spec-env review serve --rotate`; a restart keeps the token |
| Config | update | `.spec-env/review-serve.json` (+token) |
| Credentials | add | the relay secret in skitterspec's credentials store |
| Package | update | `packages/relay` in the published distribution |
| Skill/rule | update | the rule against restarting the review server is retired |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Review server keeps its link; engines named | ✅ | [01-kept-tokens.md](01-kept-tokens.md) |
| 2 | `skitterspec up`, `down`, `restart` | ✅ | [02-up-down-restart.md](02-up-down-restart.md) |
| 3 | Relay secret stored once | ✅ | [03-relay-secret.md](03-relay-secret.md) |
| 4 | `relay up --local`, shipped, and the real run | ✅ | [04-relay-local.md](04-relay-local.md) |

## Open questions

- None

## Changelog

- 2026-12-11 — Spec created after the relay phone check. Grilled: one command now and the merge later, top-level up/down/restart, kept review-server tokens, this project or --all, engines named, secret stored by a person, Claude may run up/restart, relay up --local shipped in the package, runs auto.
- 2026-12-11 — Phase 1: the review server already kept its token across restarts (`.spec-env/review-token`, reused on every start including the engine-upgrade restart) and `--rotate-token` already existed, both with tests; Decision 3's flag is that existing `--rotate-token`, not a new `--rotate`. The phase added the engine line: `spec-env review serve --status` and `hub status` name version and package root, flagging `gone` or `differs`; the hub records its engine at start (`hub-engine.json`). The "never restart the review server" rule was the operator's memory, not a repo rule, and is retired there.
- 2026-12-11 — Phase 2: `up` reads a hub's engine from its own command line where it recorded none (a hub started before phase 1), so the hub left running from the deleted relay worktree was found and restarted. Running `up` from this worktree in a shell without the relay secret restarted the operator's hub without it, so its relay push stopped until a restart with the secret; phase 3's stored secret is what removes that trap. `--help` carries up, restart and down as three entries, which the docs-claims test requires.
- 2026-12-11 — Phase 3: the secret is kept in its own owner-only file in skitterspec's config folder, not in the provider credentials store Decision 6 named: that store's code (provider-kit) ships only with the tracker distributions, and the folder is already the one the secret guard shields. The guard gains one rule refusing the relay secret's storing and clearing verbs to Claude, and the repo's installed copy of the hook was synced. Tests that start the relay client inject an empty store, so they never read the person's real secret.
- 2026-12-11 — Phase 4: the relay ships under every distribution's `src/relay/` (already covered by each `files` list), with a Dockerfile for the installed layout; the image was built and run from the built distribution. `relay up --local` and `relay down` are person-only, since they change Tailscale. The container runs with `--restart unless-stopped`. The manual steps run after `/spec-land`, with the primary checkout's engine, so no daemon is left on this worktree's code. The auto run stops here for them.
- 2026-12-14 — Landed phases 1–4 onto main so phase 4's manual steps run on the primary checkout's engine; spec stays In Progress.
- 2026-12-14 — Completed; all phases done, tests green.
