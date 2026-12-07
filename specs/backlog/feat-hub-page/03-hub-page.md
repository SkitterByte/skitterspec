---
github_issue_id: "#457"
---

# Phase 3 — The hub page ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub page shows every project's work to the phase 1 design,
proven by `hub-page.test.js` and one look from a phone.

## Tasks

- [ ] Add `hub/data.js`: run the board, the to-do digest and the due waits as
      JSON and merge them into one model; a read that fails is named, never
      empty
- [ ] Add `hub/page.js`: render the model to the phase 1 design, every value
      escaped
- [ ] Link a row to its project's review page when that server is up, read
      from the project's server settings; otherwise print the command
- [ ] Add the `/spec-hub` command to `packages/common/assets/commands`
- [ ] Add `packages/common/test/hub-page.test.js`: two fixture projects, a
      due wait, an unreadable project, and the healthy-but-unusual cases (no
      specs in flight, a project with no review server)
- [ ] Add `docs/hub.html` with its coverage block, update `docs/reference.html`
      for the new command, and run
      `node scripts/docs-freshness.js verify hub reference`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Open the `remote` URL from `skitterspec hub url` on the phone and check
      the page reads at that width
