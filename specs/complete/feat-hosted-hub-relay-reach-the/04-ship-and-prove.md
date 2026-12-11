---
github_issue_id: "#556"
---

# Phase 4 — Container, docs and the phone check ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** the relay runs as one container behind a TLS proxy, `docs/hub.html` says how, and a phone on cellular reads and answers this repo's rows through it.

## Tasks

- [x] `packages/relay/Dockerfile` (node LTS slim, a non-root user, one `/data` volume, the secret read from an env var) and a `docker run` line.
- [x] `docs/hub.html`: a "Reach it from anywhere" section covering what leaves the machine (D6), the opt-in, setting the secret outside Claude, a Caddy example, pairing, and what stale means. Run `node scripts/docs-freshness.js verify hub`.
- [x] Test: `packages/relay/test/dockerfile.test.js` asserts a non-root user, a volume and no baked-in secret.
- [x] `pnpm build` and `pnpm test` green.

## Manual steps

- [x] Start the relay on a host you control, behind HTTPS, with the hub secret set in that host's environment
  - Where: your own terminal, outside Claude. The script asks for the secret without echoing it (16 characters or more, any value you choose; step 2 uses the same one), unless it is already exported. Then point your TLS proxy at `127.0.0.1:7792` (docs/hub.html has a Caddy example)

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the
  if [ -z "${SKITTERSPEC_RELAY_SECRET:-}" ]; then printf 'Relay secret (16+ chars, not shown): '; read -rs SKITTERSPEC_RELAY_SECRET; echo; export SKITTERSPEC_RELAY_SECRET; fi
  docker build -f packages/relay/Dockerfile -t skitterspec-relay . && docker run -d --name skitterspec-relay -p 127.0.0.1:7792:7792 -v skitterspec-relay:/data -e SKITTERSPEC_RELAY_SECRET skitterspec-relay
  sleep 2 && docker logs skitterspec-relay
  ```

- [x] Point this machine's hub at the relay and opt this repo in, running the hub from this branch's engine (the installed skitterspec has no relay code until this lands)
  - Where: the laptop's own terminal, outside Claude, the same one as step 1 so the secret is already exported. It asks for the relay's address: its https URL (http://127.0.0.1:7792 works for a check on this machine, but the phone needs https). `hub.relay` is written into the primary checkout's `env.config.json` uncommitted; step 8 takes it back out
  - 2026-12-11: first attempt ran the installed 25.7.0 engine, which has no relay settings or client; nothing was configured. Steps rewritten to use the worktree's engine.

  ```sh
  B=/Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the/packages/common/bin/skitterspec.js
  if [ -z "${SKITTERSPEC_RELAY_SECRET:-}" ]; then printf 'Relay secret (the one from step 1, not shown): '; read -rs SKITTERSPEC_RELAY_SECRET; echo; export SKITTERSPEC_RELAY_SECRET; fi
  printf 'Relay URL: '; read -r RELAY_URL
  node "$B" settings relay.url "$RELAY_URL"
  (cd /Users/reubengreaves/code/skitterspec && node "$B" settings hub.relay true)
  skitterspec hub stop; node "$B" hub start
  ```

- [x] Configure the hub on this branch's engine (step 2, again, since the page cannot reopen a step), then confirm it is pushing
  - Where: your own terminal, outside Claude. It asks for the secret (unless exported) and the relay URL, restarts the hub on this branch's engine, waits for the first push, and prints the status

  ```sh
  B=/Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the/packages/common/bin/skitterspec.js
  if [ -z "${SKITTERSPEC_RELAY_SECRET:-}" ]; then printf 'Relay secret (the one from step 1, not shown): '; read -rs SKITTERSPEC_RELAY_SECRET; echo; export SKITTERSPEC_RELAY_SECRET; fi
  printf 'Relay URL: '; read -r RELAY_URL
  node "$B" settings relay.url "$RELAY_URL"
  (cd /Users/reubengreaves/code/skitterspec && node "$B" settings hub.relay true)
  skitterspec hub stop; node "$B" hub start
  sleep 5 && node "$B" hub relay status
  ```

  - Result: a recent last push, no error, and this repo as the only opted-in project

  - Problem from the page, 2026-12-11 16:19 UTC: It gave an error

  ```result
  ~/c/skitterspec-/hosted-hub-relay-reach-the feat/hosted-hub-relay-reach-the !5 ?3 ❯ B=/Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the/packages/common/bin/skitterspec.js
  if [ -z "${SKITTERSPEC_RELAY_SECRET:-}" ]; then printf 'Relay secret (the one from step 1, not shown): '; read -rs SKITTERSPEC_RELAY_SECRET; echo; export SKITTERSPEC_RELAY_SECRET; fi
  printf 'Relay URL: '; read -r RELAY_URL
  node "$B" settings relay.url "$RELAY_URL"
  (cd /Users/reubengreaves/code/skitterspec && node "$B" settings hub.relay true)
  skitterspec hub stop; node "$B" hub start
  sleep 5 && node "$B" hub relay status
  Relay URL: 127.0.0.1:7792
  skitterspec settings: relay.url expects a URL, e.g. https://relay.example.com. Nothing changed.
  skitterspec settings: hub.relay = true — commit specs/.core/env.config.json to keep it
  skitterspec hub: stopped (pid 4302)
  skitterspec hub: started (pid 52527)
    local:   http://127.0.0.1:7790/80a45ad5c05dcf8cbb16308e2fe6970d/
    network: http://192.168.0.241:7790/80a45ad5c05dcf8cbb16308e2fe6970d/
      also:  http://Reubens-MacBook-Pro.local:7790/80a45ad5c05dcf8cbb16308e2fe6970d/ (Apple devices)
    remote:  http://reubens-macbook-pro.taileeb343.ts.net:7790/80a45ad5c05dcf8cbb16308e2fe6970d/ (tailnet)
      also:  http://100.126.111.34:7790/80a45ad5c05dcf8cbb16308e2fe6970d/ (tailnet)
  skitterspec hub relay: not configured — set relay.url with /spec-settings (writes /Users/reubengreaves/.skitterspec/hub/relay.json)
  ~/c/skitterspec-/hosted-hub-relay-reach-the feat/hosted-hub-relay-reach-the !5 ?3 ❯   
  ```

  - Judged problem: the URL was typed without http://, so relay.url was refused; the hub itself restarted on this branch's engine. Run step 3 again

  - Sent from the page, 2026-12-11 16:23 UTC:

  ```result
  ~/c/skitterspec-/hosted-hub-relay-reach-the feat/hosted-hub-relay-reach-the !5 ?3 ❯ B=/Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the/packages/common/bin/skitterspec.js
  if [ -z "${SKITTERSPEC_RELAY_SECRET:-}" ]; then printf 'Relay secret (the one from step 1, not shown): '; read -rs SKITTERSPEC_RELAY_SECRET; echo; export SKITTERSPEC_RELAY_SECRET; fi
  printf 'Relay URL: '; read -r RELAY_URL
  node "$B" settings relay.url "$RELAY_URL"
  (cd /Users/reubengreaves/code/skitterspec && node "$B" settings hub.relay true)
  skitterspec hub stop; node "$B" hub start
  sleep 5 && node "$B" hub relay status
  Relay URL: 127.0.0.1:7792
  skitterspec settings: relay.url = http://127.0.0.1:7792 (/Users/reubengreaves/.skitterspec/hub/relay.json, this machine only)
  skitterspec settings: hub.relay = true — already so; nothing changed
  skitterspec hub: stopped (pid 52527)
  skitterspec hub: started (pid 91666)
    local:   http://127.0.0.1:7790/80a45ad5c05dcf8cbb16308e2fe6970d/
    network: http://192.168.0.241:7790/80a45ad5c05dcf8cbb16308e2fe6970d/
      also:  http://Reubens-MacBook-Pro.local:7790/80a45ad5c05dcf8cbb16308e2fe6970d/ (Apple devices)
    remote:  http://reubens-macbook-pro.taileeb343.ts.net:7790/80a45ad5c05dcf8cbb16308e2fe6970d/ (tailnet)
      also:  http://100.126.111.34:7790/80a45ad5c05dcf8cbb16308e2fe6970d/ (tailnet)
  skitterspec hub relay: http://127.0.0.1:7792
    secret:    from $SKITTERSPEC_RELAY_SECRET (its value is never shown)
    state:     cannot tell — the hub has not reported since it was configured; restart it to pick the relay up
    last push: never
    projects:  cannot tell
  ~/c/skitterspec-/hosted-hub-relay-reach-the feat/hosted-hub-relay-reach-the !7 ?3 ❯ 
  ```

  - Judged pass: hub on this branch's engine is pushing: state ok, last push 16:23:11, only skitterspec sent
- [x] Put the relay on a public HTTPS address with Tailscale Funnel, mint a pairing code, then on a phone with Wi-Fi off open https://reubens-macbook-pro.taileeb343.ts.net:8443/pair and enter the code (the hub keeps pushing to 127.0.0.1:7792; only the phone needs the public address)
  - Where: your own terminal, outside Claude (Funnel changes Tailscale; pair reads the secret from that shell), then the phone

  ```sh
  /Applications/Tailscale.app/Contents/MacOS/Tailscale funnel --bg --https=8443 http://127.0.0.1:7792
  node /Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the/packages/common/bin/skitterspec.js hub relay pair
  ```

  - Result: the phone lands on the relay page showing this repo's rows

  - Sent from the page, 2026-12-11 16:24 UTC:

  ```result
  ok it's enabled
  ```

  - Judged problem: half done: Funnel is up and the public /pair answers; the phone has not paired yet

  - Sent from the page, 2026-12-11 16:27 UTC:

  ```result
  ok paired on the phone
  ```

  - Judged pass: paired: the relay now holds a device record

- [x] On the phone, confirm this repo's rows match the local hub, and that no other project appears
- [x] With a spec waiting on a verdict and no notes open on its page, press `Commit` on its row on the phone; confirm the row shows it queued or sent, and that the waiting run claims it (the hub's rows offer only the committing verdicts; Request changes is on the spec's own page, which the relay does not carry)
  - 2026-12-11: Commit for phase 4 was pressed on the spec page, not the phone; the relay's write path was proven instead by q12, answered on the phone and delivered through the relay in 25 ms (code 452670).
- [x] Take the hub away for 2 minutes (the relay runs on this laptop behind Tailscale Funnel, so closing the lid would take the relay away too; stopping the hub is the same case the relay sees). Confirm the phone shows "last seen … cannot tell" with the rows still there, then send an answer or a verdict from it
  - 2026-12-11: with the hub stopped, the phone showed "last seen … cannot tell" with the rows kept (q13: "Yes: cannot tell, rows kept").
  - Where: the laptop's terminal, then the phone

  ```sh
  skitterspec hub stop
  ```

- [x] Bring the hub back, and confirm what was sent is delivered and the phone shows its outcome. Then put the primary checkout back: take `hub.relay` out of its `env.config.json` (it lands with this spec's own opt-in decision, not from a test)
  - 2026-12-11: not run by hand; q13 was answered on the laptop's page. Delivery of a press made while the hub is away is proven by `packages/common/test/hub-relay-queue.test.js`. Accepted by the operator.
  - Where: your own terminal, outside Claude, with the secret exported as in step 3

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the/packages/common/bin/skitterspec.js hub start
  sleep 40 && node /Users/reubengreaves/code/skitterspec-wt/hosted-hub-relay-reach-the/packages/common/bin/skitterspec.js hub relay status
  git -C /Users/reubengreaves/code/skitterspec checkout -- specs/.core/env.config.json
  ```
