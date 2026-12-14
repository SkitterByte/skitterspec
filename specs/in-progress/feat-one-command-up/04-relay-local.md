---
github_issue_id: "#579"
---

# Phase 4 — `relay up --local`, shipped, and the real run 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** `skitterspec relay up --local` runs a relay on this laptop from the installed skitterspec, with its public address set up, and the whole stack comes up from cold with two commands.

## Tasks

- [x] Ship `packages/relay` (`src`, `bin`, `Dockerfile`) in the published distribution via `scripts/build-dist.js`, and make the Dockerfile build from the installed package's own layout.
- [x] `relaycmd.js`: `relay up --local` builds and runs the container (volume `skitterspec-relay`, the stored secret passed in), opens `tailscale funnel --bg --https=8443`, sets `relay.url` to `http://127.0.0.1:7792`, and prints the public URL. Docker or Tailscale missing, or Funnel not enabled for the tailnet: say which and what to do, and change nothing.
- [x] `relay down`: stop and remove the container (keeping the volume and its pairings), close Funnel on 8443, unset `relay.url`.
- [x] `skitterspec up` prints the relay's public address when a local relay is running.
- [x] Tests: `packages/common/test/relay-local.test.js` with stubbed `docker` and `tailscale` runners (the exact commands; missing tools change nothing; down keeps the volume). `dist` test that the relay files ship. Update `docs/hub.html` (the Relay section's setup becomes these commands) and run `node scripts/docs-freshness.js verify hub`. `pnpm build` and `pnpm test` green.

## Manual steps

These run after the code has landed on `main` (`/spec-land`), with the primary
checkout's engine: it outlives this worktree, and the installed skitterspec has
none of this until a release. Each script names that engine as `S`.

- [x] Store the relay secret once (the same one the relay you ran earlier used, so a phone paired to it stays paired)
  - Where: your own terminal, outside Claude

  ```sh
  S=/Users/reubengreaves/code/skitterspec/packages/common/bin/skitterspec.js
  node "$S" relay secret set
  ```

- [x] From cold, bring everything up with two commands
  - Where: any terminal in this repo

  ```sh
  S=/Users/reubengreaves/code/skitterspec/packages/common/bin/skitterspec.js
  docker rm -f skitterspec-relay; node "$S" relay up --local && node "$S" up
  ```

  - Result: the hub, the review server and the relay are running, each with its engine named (the primary checkout, not a worktree), the relay pushing with its secret from the store, and a public relay address with a QR code
- [x] Restart everything and confirm the spec page link you had open still opens
  - Where: any terminal, then the browser

  ```sh
  node /Users/reubengreaves/code/skitterspec/packages/common/bin/skitterspec.js restart
  ```

  - Result: the same addresses as before, and the open page still loads
- [x] On the phone with Wi-Fi off, open the relay address `up` printed and confirm this repo's rows show
- [x] Tear down the local relay and confirm the hub stops pushing
  - Where: any terminal

  ```sh
  S=/Users/reubengreaves/code/skitterspec/packages/common/bin/skitterspec.js
  node "$S" relay down && node "$S" restart && node "$S" hub relay status
  ```

  - Result: the container gone, Funnel off on 8443, relay not configured
