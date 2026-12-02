---
github_issue_id: "#412"
---

# Phase 2 — Ticket on named tabs and hand renames ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** `/spec-tab <name>` and a hand rename inside a linked spec read
`SKS #132 · <name>`, and no name is ever prefixed twice.

## Tasks

- [x] Give `namedTitle` a `ticket` parameter and build its prefix from phase
      1's helper (decision 3); `prefix: false` still returns the name alone
      (decision 4). Without a code: `#132 · <name> · <project>`
- [x] Teach `hasPrefix` the ticket (decision 9): a title starting with the
      helper's prefix, or with the bare code as today, is prefixed. Update its
      WHAT WOULD FOOL THIS comment
- [x] Pass `ticket` at both `namedTitle` call sites in `sessionTitle` (the
      `/spec-tab` prompt and the late prefix of a hand rename)
- [x] Make `sayTab`'s `named:` line state the prefix the name is given
- [x] Update `assets/commands/spec-tab.md` and the `/spec-tab` row in
      `docs/reference.html`; stamp it with
      `node scripts/docs-freshness.js verify reference`
- [x] Tests: `/spec-tab <name>` in a linked spec, with `#N`, with an id that
      replaces the code, and with `session.code: false`; `--no-prefix`; a hand
      rename prefixed a prompt late; a name held across a phase change
- [x] Stays-silent tests: a name carrying the old `SKS · ` prefix is left as
      typed, also when the spec is linked afterwards; a rename already
      starting with `SKS #132` or `SKS-29` is not prefixed again; a named tab
      outside a spec is unchanged
- [x] Run `pnpm build`, then `pnpm test`: green before the phase is done
