---
github_issue_id: "#579"
---

# Phase 4 — `relay up --local`, shipped, and the real run ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** `skitterspec relay up --local` runs a relay on this laptop from the installed skitterspec, with its public address set up, and the whole stack comes up from cold with two commands.

## Tasks

- [ ] Ship `packages/relay` (`src`, `bin`, `Dockerfile`) in the published distribution via `scripts/build-dist.js`, and make the Dockerfile build from the installed package's own layout.
- [ ] `relaycmd.js`: `relay up --local` builds and runs the container (volume `skitterspec-relay`, the stored secret passed in), opens `tailscale funnel --bg --https=8443`, sets `relay.url` to `http://127.0.0.1:7792`, and prints the public URL. Docker or Tailscale missing, or Funnel not enabled for the tailnet: say which and what to do, and change nothing.
- [ ] `relay down`: stop and remove the container (keeping the volume and its pairings), close Funnel on 8443, unset `relay.url`.
- [ ] `skitterspec up` prints the relay's public address when a local relay is running.
- [ ] Tests: `packages/common/test/relay-local.test.js` with stubbed `docker` and `tailscale` runners (the exact commands; missing tools change nothing; down keeps the volume). `dist` test that the relay files ship. Update `docs/hub.html` (the Relay section's setup becomes these commands) and run `node scripts/docs-freshness.js verify hub`. `pnpm build` and `pnpm test` green.

## Manual steps

- [ ] Store the relay secret once
  - Where: your own terminal, outside Claude

  ```sh
  skitterspec relay secret set
  ```

- [ ] From cold, bring everything up with two commands
  - Where: any terminal in this repo

  ```sh
  skitterspec relay up --local && skitterspec up
  ```

  - Result: the hub, the review server and the relay are running, each with its engine named, and a public relay address with a QR code
- [ ] Restart everything and confirm the spec page link you had open still opens
  - Where: any terminal, then the browser

  ```sh
  skitterspec restart
  ```

- [ ] On the phone with Wi-Fi off, open the relay address `up` printed and confirm this repo's rows show
- [ ] Tear down the local relay and confirm the hub stops pushing
  - Where: any terminal

  ```sh
  skitterspec relay down && skitterspec hub relay status
  ```

  - Result: the container gone, Funnel off on 8443, relay not configured
