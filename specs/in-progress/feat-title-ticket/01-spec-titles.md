---
github_issue_id: "#411"
---

# Phase 1 — Ticket in a spec's own title ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a session in a linked spec reads `SKS #132 🔄 1/4 <spec>`, proven by
`env-title.test.js` at the pure and the CLI level; unlinked reads as today.

## Tasks

- [ ] Add a pure prefix helper to `env/title.js` taking `{ code, ticket }`
      (decisions 1, 2): code alone, code and ticket, the ticket alone when it
      starts with `<code>-` or when there is no code
- [ ] Add a pure ticket normaliser (decision 7): collapse whitespace, answer
      null for an empty id or one over 16 characters
- [ ] Give `titleFor` a `ticket` parameter and build every spec shape from the
      helper: with state, finished, no phases, and `session.code: false`
      (ticket leads, `· project` stays last). A title in no spec ignores it
- [ ] Pass `ticket` through `sessionTitle` to `titleFor`
- [ ] In `specEnvTitle`, read the resolved spec's ticket with `readTicket`
      (decision 6) and pass its id; any failure to read is no ticket. The
      `/spec-complete <name>` path reads the named spec's
- [ ] Update the `titleFor` doc comment and the shapes in
      `assets/core/env.config.md`
- [ ] Update the `spec-env title` and `spec-env code` rows in
      `docs/reference.html`, and stamp it:
      `node scripts/docs-freshness.js verify reference`
- [ ] Tests: each row of the prefix table; each spec shape with a ticket; an
      old-shape title the hook set is replaced on the next prompt; a spec
      linked mid-session gains the ticket; the CLI test with a stamped
      `github_identifier`, and with a `linear_identifier` equal to the code's
      prefix
- [ ] Stays-silent tests (`.claude/rules/negative-checks.md` rule 3): an
      unlinked spec, an overview with no frontmatter, CRLF frontmatter, an
      over-long id, and a title in no spec all read exactly as before
- [ ] Run `pnpm build`, then `pnpm test`: green before the phase is done

## Notes

The spec's product code (`sessionCode`) is the code the prefix rule compares
against, not the project's.
