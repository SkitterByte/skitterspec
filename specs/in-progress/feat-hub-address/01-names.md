---
github_issue_id: "#501"
---

# Phase 1 — Names before IPs in `hub url` ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `hub url` leads with a name to type, `<LocalHostName>.local` and the
MagicDNS name, and keeps the IPs as fallbacks. A name is shown only once it
has been proven to resolve to this machine.

## Tasks

- [ ] Add `hub/names.js` with `machineNames({ lookup, reverse, tailscale })`.
      `.local` comes from `scutil --get LocalHostName` on macOS, else from
      `os.hostname()` with any domain dropped, and counts only if `dns.lookup`
      returns one of this machine's addresses. The tailnet name comes from
      `tailscale status --json` `Self.DNSName`, else from a reverse lookup of
      the tailnet IP against `100.100.100.100`, and counts only if it resolves
      back to that IP. Give each lookup a short timeout.
- [ ] Comment beside each check what could fool it (negative-checks rule 2).
      For example, a `.local` name answered by another machine with the same
      name.
- [ ] `hubTiers` takes `names`. A proven name becomes the tier's `url`, and
      the IP moves to `alternates`. `formatTiers` prints the alternates on the
      line below, as the review server already does.
- [ ] Wire it into `hub url`, `hub status`, `hub start`, and `--json`.
- [ ] Tests (`hub-names.test.js`): a name is proven and comes first; a name
      that does not resolve stays silent and the IP leads; a name that
      resolves to another machine is refused; a lookup that times out counts
      as cannot-tell; `--json` carries the alternates.
- [ ] Update `docs/hub.html`, then `node scripts/docs-freshness.js verify hub`.
- [ ] Run `pnpm test`: green before the phase is done.
