---
github_issue_id: "#448"
---

# Phase 1 — Measure what Boards stores and renders for each encoding 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** know which encoding of `<` survives Azure's sanitiser and renders as
`<` in prose, a code span and a fenced block, recorded in Decisions.

## Tasks

- [x] Add `scripts/spikes/azure-placeholder-encoding.js` (a spike: not shipped,
      not tested), with `create`, `read` and `clean`, run from the root of a repo
      holding `specs/.core/azure-boards.config.json`.
      It resolves credentials the way the provider does, never prints a token,
      and keeps only the item id in `SPIKE_STATE`.
- [x] `create` writes one scratch Task holding each candidate (`&lt;name>`,
      `&lt;name&gt;`, `<` + U+200B + `name>`, `\<name>`, `‹name›`, and raw `<name>`
      as the control) in prose, in a code span and in a fenced block.
- [x] `read` prints the stored `System.Description` raw and entity-decoded, one
      line per candidate and context.
- [ ] Record the stored forms in this phase's Notes, and the chosen encoding per
      context in the overview's Decisions and Changelog.

## Manual steps

- [ ] From the ereqs checkout's root, create the probe item. It prints the
      item's number and a link to open it:

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/azure-placeholder-stripping/scripts/spikes/azure-placeholder-encoding.js create
  ```

- [ ] Open the item in the Boards UI and note, for each candidate in each
      context, whether it shows `<name>` exactly. For the zero-width-space
      candidate, also note whether copying it from a code span pastes a clean
      `<name>`.
- [ ] From the same root, print what Boards stored, and paste the output back
      here along with what the UI showed:

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/azure-placeholder-stripping/scripts/spikes/azure-placeholder-encoding.js read
  ```

- [ ] Delete the scratch item:

  ```sh
  node /Users/reubengreaves/code/skitterspec-wt/azure-placeholder-stripping/scripts/spikes/azure-placeholder-encoding.js clean
  ```

## Notes

Checked offline against a fake that strips tags as 5.4.2 saw live: the
three commands run, `read` lines each candidate up by label, and `clean`
removes the state file. Nothing has touched a real Boards org yet.

Prefer `&lt;` everywhere if code spans render it as `<`. A zero-width space
looks right but breaks copy-paste of commands, so it is chosen only if nothing
else renders.
