---
github_issue_id: "#615"
---

# Phase 1 — The hub honours the grant ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a browser holding a spec's grant cookie can send that spec's
verdict, answer, step and reply through the hub, and nothing else.

## Tasks

- [ ] Give the hub server a `grant` hook, `{ redeem(project, spec, code),
      allows(project, spec, cookie) }`, built where `repoOf` is: it resolves
      the project's primary checkout, reads that project's
      `review.pairByLink`, and calls `redeemGrant` and `grantAllows` on the
      spec's store. A project the board does not name, or a store that will
      not parse, grants nothing
- [ ] Proxy route: a `GET` on a spec's own page with `?pair=<code>` redeems
      it, sets the cookie on success, and redirects to the same address
      without the code either way. The code is never forwarded to the
      project's server
- [ ] Write gate: a POST refused as not paired is let through when the
      route is a proxy POST to a spec (its page, `answer`, `step`, `reply`)
      or a row's verdict (`_forward/<project>/<spec>`), and the cookie is a
      live grant for that spec. `drive`, `agent-message`, `agent-send`,
      `check`, `pair` and `relay-pair` are never let through
- [ ] Name the blind spot beside the check: the cookie is host-wide, so a
      grant bought on one port is honoured on the other by design
- [ ] Add `hub-grant.test.js` against a real `createHubServer` with a
      stubbed remote address, with stays-silent tests: a wrong code, a
      lapsed grant, a grant for another spec, a corrupt store, `pairByLink:
      false`, and a paired device that needs no grant. Run
      `pnpm build && pnpm test`, green
