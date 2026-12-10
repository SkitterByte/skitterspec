---
github_issue_id: "#552"
---

# Phase 5 — Ideas on the hub, with Spec it ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

> **Note:** `feat-hub-agents-home` carries this Ideas list into each project's section on the new home.

**Goal:** a project's hub page lists its ideas, and Spec it on a paired device starts a hosted `/spec` whose grill comes to the new spec's page.

## Tasks

- [ ] Read each project's `idea list --json` into the hub model and render an Ideas list on the project view
- [ ] Add a Spec it button (paired only) that posts `verb=spec target=idea:<id>` to `_drive/<project>`
- [ ] Have the host's `spec` verb derive the spec name from the idea's title, run `spec-env up <name> --docs` in the primary checkout, start the session in that worktree with `/spec idea:<id>` and the name, and bridge its questions to that spec's page
- [ ] Have the hub link the new spec's item once it exists
- [ ] Add `hub-ideas.test.js` (list rendered, button only when paired, verb provisions before prompting); `pnpm build` and `pnpm test` green
- [ ] Update `docs/hub.html`, then `verify`

## Manual steps

- [ ] On the phone, open a project with an idea, press Spec it, and answer the first grill question
  - Where: phone, the hub link
  - Result: the question arrives on the new spec's page and the answer is taken
