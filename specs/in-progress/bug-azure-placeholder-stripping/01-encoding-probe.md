---
github_issue_id: "#448"
---

# Phase 1 — Measure what Boards stores and renders for each encoding ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** know which encoding of `<` survives Azure's sanitiser and renders as
`<` in prose, a code span and a fenced block, recorded in Decisions.

## Tasks

- [ ] Add `scripts/spikes/azure-placeholder-encoding.js` (a spike: not shipped,
      not tested), with `create`, `read` and `clean` against an Azure config path.
      It resolves credentials the way the provider does, never prints a token,
      and keeps only the item id in `SPIKE_STATE`.
- [ ] `create` writes one scratch work item holding each candidate (`&lt;name>`,
      `<` + U+200B + `name>`, `‹name›`, raw `<name>` as control) in prose, in a
      code span and in a fenced block.
- [ ] `read` prints the stored `System.Description` raw and entity-decoded, one
      line per candidate and context.
- [ ] Record the stored forms in this phase's Notes, and the chosen encoding per
      context in the overview's Decisions and Changelog.

## Manual steps

- [ ] From the ereqs checkout, create the probe item:

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/azure-placeholder-stripping/scripts/spikes/azure-placeholder-encoding.js create specs/.core/azure.config.json
  ```

- [ ] Open the item in the Boards UI and note, for each candidate in each
      context, whether it shows `<name>` exactly. For the zero-width-space
      candidate, also note whether copying it from a code span pastes a clean
      `<name>`.
- [ ] Delete the scratch item:

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/azure-placeholder-stripping/scripts/spikes/azure-placeholder-encoding.js clean specs/.core/azure.config.json
  ```

## Notes

Prefer `&lt;` everywhere if code spans render it as `<`. A zero-width space
looks right but breaks copy-paste of commands, so it is chosen only if nothing
else renders.
