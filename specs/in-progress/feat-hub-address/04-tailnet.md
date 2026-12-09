---
github_issue_id: "#504"
---

# Phase 4 — Tailnet HTTPS with `hub tailnet` ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** A person runs `skitterspec hub tailnet on` and the hub answers at
`https://<machine>.<tailnet>.ts.net/<token>/` with no port and a real
certificate. `hub url` lists that link first, and `off` removes it.

## Tasks

- [ ] Add `hub/tailnet.js`. `findCli()` checks PATH, then
      `/Applications/Tailscale.app/Contents/MacOS/Tailscale`. `serveStatus()`
      reads `tailscale serve status --json` and says whether 443 proxies to
      the hub's port. `serveOn(port)` runs `serve --bg --https=443
      http://127.0.0.1:<port>`, and `serveOff(port)` runs `serve --https=443
      off`. Each takes an injected `run`.
- [ ] Add `hub tailnet <on|off|status>` to `hub/command.js` and the usage
      line. Without a CLI it prints how to install Tailscale and exits 0,
      changing nothing. When Tailscale refuses because HTTPS certificates are
      off, it relays Tailscale's own words and links the admin setting.
- [ ] Add a `tailnet-https` tier to `hubTiers`, placed first and only when
      `serveStatus` proves it is on. Cannot-tell leaves the tier out.
- [ ] Mark `hub tailnet` as person-only in the commands listing. Claude never
      runs it.
- [ ] Tests (`hub-tailnet.test.js`, with a fake CLI): no CLI means nothing
      runs; `on` runs the exact argv; the certificate refusal is relayed;
      `status` with a serve aimed at another port does not count as on; and a
      `serveStatus` that cannot tell leaves `hub url` unchanged.
- [ ] Update `docs/hub.html`, then verify the page.
- [ ] Run `pnpm test`: green before the phase is done.

## Manual steps

- [ ] Run `skitterspec hub tailnet on`, then open the printed `https://` link
      on the phone over the tailnet. The hub opens with no port and no
      certificate warning.
  - Where: a terminal on this Mac, then the iPhone on cellular with Tailscale on
