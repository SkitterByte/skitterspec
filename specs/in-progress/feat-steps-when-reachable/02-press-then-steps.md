---
github_issue_id: "#507"
---

# Phase 2 — A Commit press on the page lists the steps ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** A Commit pressed on a manual stop's page commits, then lists the
steps once under the steps banner. The reader goes from the action to the
steps without typing anything.

## Tasks

- [ ] `spec-diff/SKILL.md`, the Commit routing: on a page rendered with
      `--buttons manual`, after the commit run `spec-env manual <spec>`, print
      its output, post the turn with the steps items, start the steps wait,
      and end under the steps banner.
- [ ] `ask-wait.md` *Steps sent from the page*: note that this is where a
      needs-an-action stop picks up after the press.
- [ ] Tests in `assets-manual-steps.test.js`: the manual Commit routing lists
      the steps and starts the steps wait; a non-manual Commit doesn't.
- [ ] Run `pnpm build`, then `pnpm test`: green before the phase is done.

## Manual steps

- [ ] On a spec whose phase stops at manual steps that need a commit, press
      Commit on the page. The terminal shows the steps once, under the steps
      banner, and not before.
  - Where: any spec page, phone or desktop
