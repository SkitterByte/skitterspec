---
github_issue_id: "#504"
---

# Phase 4 — Tailnet HTTPS with `hub tailnet` ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** A person runs `skitterspec hub tailnet on` and the hub answers at
`https://<machine>.<tailnet>.ts.net/<token>/` with no port and a real
certificate. `hub url` lists that link first, and `off` removes it.

## Tasks

- [ ] Rebase onto main first (`skitterspec spec-env integrate` or the
      landing route). Main has rewritten `hubTiers` (no `names`) and added
      device pairing and write routes to `hub/server.js`. Phase 4 builds on
      both, so resolve phases 1–3 against them before writing anything.
- [ ] Extend `hub/tailnet.js`, where `findCli()` and `runFile` already live
      (phase 1). `serveStatus(servePort)` reads `tailscale serve status --json`
      and says whether 443 proxies to the serve listener. `serveOn(servePort)`
      runs `serve --bg --https=443 http://127.0.0.1:<servePort>`, and
      `serveOff()` runs `serve --https=443 off`. Each takes an injected `run`.
- [ ] Add the serve listener (decision 10). The hub settings gain a serve
      port, and `hub start` opens a second server on `127.0.0.1` only, with
      the same routes. For that listener, `addressOf` returns a non-loopback
      marker, so `writeAllowed` asks for a paired device, and the pairing
      cookie is set with `Secure`. Drop phase 2's `X-Forwarded-Proto` read.
      Comment what could fool it: a local process on the serve port is
      treated as off-machine, which errs toward refusing.
- [ ] Add `hub tailnet <on|off|status>` to `hub/command.js` and the usage
      line. Without a CLI it prints how to install Tailscale and exits 0,
      changing nothing. When Tailscale refuses because HTTPS certificates are
      off, it relays Tailscale's own words and links the admin setting.
- [ ] Add a `tailnet-https` tier to `hubTiers`, placed first and only when
      `serveStatus` proves it is on. Cannot-tell leaves the tier out.
- [ ] Mark `hub tailnet` as person-only in the commands listing
      (`assets/commands/spec-commands.md`). Claude never runs it.
- [ ] Tests (`hub-tailnet.test.js`, with a fake CLI): no CLI means nothing
      runs; `on` runs the exact argv, aimed at the serve port; the
      certificate refusal is relayed; `status` with a serve aimed at another
      port does not count as on; a `serveStatus` that cannot tell leaves
      `hub url` unchanged. In `hub-pair.test.js`: a write on the serve
      listener without a paired device is refused, the same write on the
      main port from loopback still goes ahead, and a page on the serve
      listener sets a `Secure` cookie.
- [ ] Update `docs/hub.html` (and keep the hub's link cookie and `host pair`
      device pairing apart by name), then verify the page.
- [ ] Run `pnpm test`: green before the phase is done.

## Manual steps

- [ ] Run `skitterspec hub tailnet on`, then open the printed `https://` link
      on the phone over the tailnet. The hub opens with no port and no
      certificate warning.
  - Where: a terminal on this Mac, then the iPhone on cellular with Tailscale on
