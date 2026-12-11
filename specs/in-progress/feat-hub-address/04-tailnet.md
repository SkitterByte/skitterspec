---
github_issue_id: "#504"
---

# Phase 4 — Tailnet HTTPS with `hub tailnet` 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** A person runs `skitterspec hub tailnet on` and the hub answers at
`https://<machine>.<tailnet>.ts.net/<token>/` with no port and a real
certificate. `hub url` lists that link first, and `off` removes it.

## Tasks

- [x] Rebase onto main first (`skitterspec spec-env integrate` or the
      landing route). Main has rewritten `hubTiers` (no `names`) and added
      device pairing and write routes to `hub/server.js`. Phase 4 builds on
      both, so resolve phases 1–3 against them before writing anything.
- [x] Extend `hub/tailnet.js`, where `findCli()` and `runFile` already live
      (phase 1). `serveStatus(servePort)` reads `tailscale serve status --json`
      and says whether 443 proxies to the serve listener. `serveOn(servePort)`
      runs `serve --bg --https=443 http://127.0.0.1:<servePort>`, and
      `serveOff()` runs `serve --https=443 off`. Each takes an injected `run`.
- [x] Add the serve listener (decision 10). The hub settings gain a serve
      port, and `hub start` opens a second server on `127.0.0.1` only, with
      the same routes. For that listener, `addressOf` returns a non-loopback
      marker, so `writeAllowed` asks for a paired device, and the pairing
      cookie is set with `Secure`. Drop phase 2's `X-Forwarded-Proto` read.
      Comment what could fool it: a local process on the serve port is
      treated as off-machine, which errs toward refusing.
- [x] Add `hub tailnet <on|off|status>` to `hub/command.js` and the usage
      line. Without a CLI it prints how to install Tailscale and exits 0,
      changing nothing. When Tailscale refuses because HTTPS certificates are
      off, it relays Tailscale's own words and links the admin setting.
- [x] Add a `tailnet-https` tier to `hubTiers`, placed first and only when
      `serveStatus` proves it is on. Cannot-tell leaves the tier out.
- [x] Mark `hub tailnet` as person-only in the commands listing
      (`assets/commands/spec-commands.md`). Claude never runs it.
- [x] Tests (`hub-tailnet.test.js`, with a fake CLI): no CLI means nothing
      runs; `on` runs the exact argv, aimed at the serve port; the
      certificate refusal is relayed; `status` with a serve aimed at another
      port does not count as on; a `serveStatus` that cannot tell leaves
      `hub url` unchanged. In `hub-pair.test.js`: a write on the serve
      listener without a paired device is refused, the same write on the
      main port from loopback still goes ahead, and a page on the serve
      listener sets a `Secure` cookie.
- [x] Update `docs/hub.html` (and keep the hub's link cookie and `host pair`
      device pairing apart by name), then verify the page.
- [x] Run `pnpm test`: green before the phase is done.

## Manual steps

This Mac already serves `/` on 443 (a dev server), so the steps use
`--https-port 8443` (decision 11). They run this worktree's engine by path.

- [x] Restart the hub on this worktree's code, so it opens the tailnet door
  - Where: a terminal on this Mac

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/hub-address/packages/skitterspec/bin/skitterspec.js hub stop
  node /Users/reubengreaves/code/skitterspec-wt/hub-address/packages/skitterspec/bin/skitterspec.js hub start
  ```

  - Result: it prints `started` and the three doors
- [x] Turn tailnet HTTPS on beside the existing serve config
  - Where: a terminal on this Mac

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/hub-address/packages/skitterspec/bin/skitterspec.js hub tailnet on
  node /Users/reubengreaves/code/skitterspec-wt/hub-address/packages/skitterspec/bin/skitterspec.js hub tailnet on --https-port 8443
  ```

  - Result: the first changes nothing and names the 5173 handler on 443; the second prints `on` and an `https://…ts.net:8443/<token>/` link
- [x] Open that `https://` link on the phone over the tailnet. The hub opens with no certificate warning
  - Where: Android Chrome on cellular, with Tailscale on
- [x] On that page, without `host pair` on this phone, answer or press a verdict on any item. It is refused with the line saying how to pair
  - Where: Android Chrome, on the `https://` link
- [ ] Turn it off, and check your own serve config survived
  - Where: a terminal on this Mac

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/hub-address/packages/skitterspec/bin/skitterspec.js hub tailnet off
  /Applications/Tailscale.app/Contents/MacOS/Tailscale serve status
  ```

  - Result: `off`, and serve status still shows `/` → 127.0.0.1:5173 and `/apk` → 127.0.0.1:8765 on 443
