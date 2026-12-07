---
github_issue_id: "#457"
---

# Phase 3 — The hub page 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub page shows every project's work to the phase 1 design,
proven by `hub-page.test.js` and one look from a phone.

## Tasks

- [x] Add `hub/data.js`: run the board, the to-do digest and the due waits as
      JSON and merge them into one model; a read that fails is named, never
      empty
- [x] Add `hub/page.js`: render the model to the phase 1 design, every value
      escaped
- [x] Link a row to its project's review page when that server is up, read
      from the project's server settings; otherwise print the command
- [x] Add the `/spec-hub` command to `packages/common/assets/commands`
- [x] Add `packages/common/test/hub-page.test.js`: two fixture projects, a
      due wait, an unreadable project, and the healthy-but-unusual cases (no
      specs in flight, a project with no review server)
- [x] Add `docs/hub.html` with its coverage block, update `docs/reference.html`
      for the new command, and run
      `node scripts/docs-freshness.js verify hub reference`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Open the `remote` URL from `skitterspec hub url` on the phone and check
      the page reads at that width

## Notes

- **The board is kept in memory, not read per request.** Measured here with
  four projects, one on a mounted VM disk: the board took 26s and the to-do
  digest 249s. The server keeps the last good answer of each, serves it at
  once with the time it was read, and re-reads in the background (the board
  when 20s old, the day when ten minutes old). Both are started at server
  start. Which review servers are up is still read on every request.
- **The due waits come from the board**, not a third call: it already puts a
  wait that is `due` or `ask` under Needs you and one that is not under
  Waiting with its date. `spec-env wait due` is per project and would have
  been one more slow read saying the same thing.
- **Backlog specs are their own closed group, Ready to start.** The board
  lists them under Needs you; on this machine that was 16 of 17 rows.
- **The board JSON gained `repo`** (additive), so the hub can find a
  project's review server.
- **No script on the page.** The tabs are links.
- `SKITTERSPEC_HUB_NO_READS` makes the server serve a placeholder; the test
  suite sets it so a test daemon never reads the developer's real projects.
- Checked in headless Chrome at 560px; narrower than 500px could not be
  taken there, which is what the manual step is for.
